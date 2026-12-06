/** Keep the existing loading screen active while a transient startup read recovers. */
const startupWindows=[8_000,12_000,18_000] as const;
const startupBackoff=[450,1_200] as const;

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
 timing:{windows:readonly number[];backoff:readonly number[]}={windows:startupWindows,backoff:startupBackoff},
):Promise<T|{state:"unavailable"}>{
 const unavailable={state:"unavailable"} as const;
 for(const [index,timeout] of timing.windows.entries()){
  if(signal.aborted)return unavailable;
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
  if(index+1<timing.windows.length)await waitForRetry(timing.backoff[index]??0,signal);
 }
 return unavailable;
}
