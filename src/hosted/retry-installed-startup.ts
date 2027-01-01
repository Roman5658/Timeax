/** Keep the existing loading screen active while a transient startup read recovers. */
const startupWindows=[8_000,12_000,18_000] as const;
const startupBackoff=[450,1_200] as const;
// A sleeping host can return an error immediately until it starts serving requests.
// Keep the installed app on its loader across that window, without blocking ordinary web visits.
const installedStartupTiming={windows:startupWindows,backoff:startupBackoff,retryForMs:90_000};
// Ordinary browser entry keeps the fast first check, then retries across a
// sleeping host's wake-up instead of dropping the visitor on the landing page.
// Bounded well below the installed app: sign-in stays reachable after ~40 s.
export const browserStartupTiming={windows:[3_500,8_000,12_000],backoff:startupBackoff,retryForMs:40_000};
const recoveryWindow=12_000,recoveryBackoff=7_000;

function waitForRetry(ms:number,signal:AbortSignal){
 return new Promise<void>(resolve=>{
  if(signal.aborted){resolve();return;}
  const finish=()=>{clearTimeout(timer);signal.removeEventListener("abort",finish);resolve();};
  const timer=setTimeout(finish,ms);
  signal.addEventListener("abort",finish,{once:true});
 });
}

export async function retryInstalledStartup<T extends {state:string}>(
 check:(signal:AbortSignal)=>Promise<T>,signal:AbortSignal,
 timing:{windows:readonly number[];backoff:readonly number[];retryForMs?:number}=installedStartupTiming,
):Promise<T|{state:"unavailable"}>{
 const unavailable={state:"unavailable"} as const;
 const deadline=timing.retryForMs===undefined?undefined:performance.now()+timing.retryForMs;
 for(let index=0;index<timing.windows.length||deadline!==undefined;index++){
  const remaining=deadline===undefined?Infinity:deadline-performance.now();
  if(signal.aborted||remaining<=0)return unavailable;
  const timeout=Math.min(timing.windows[index]??recoveryWindow,remaining);
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  signal.addEventListener("abort",cancel,{once:true});
  const timer=setTimeout(cancel,timeout);
  try{
   const result=await check(controller.signal);
   if(signal.aborted)return unavailable;
   if(!controller.signal.aborted&&result.state!=="unavailable")return result;
  }catch{
   if(signal.aborted)return unavailable;
  }finally{
   clearTimeout(timer);
   signal.removeEventListener("abort",cancel);
  }
  if(index+1<timing.windows.length){
   await waitForRetry(timing.backoff[index]??0,signal);
  }else if(deadline!==undefined){
   const remaining=deadline-performance.now();
   if(remaining<=0)return unavailable;
   await waitForRetry(Math.min(recoveryBackoff,remaining),signal);
  }
 }
 return unavailable;
}
