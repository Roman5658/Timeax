import {recordDiagnostic} from './assistant-diagnostics.ts';
export class TemporaryReadError extends Error {
 readonly status?:number;
 readonly reason:'temporary'|'timeout'|'invalid-response';
 constructor(status?:number,reason:'temporary'|'timeout'|'invalid-response'='temporary'){super('unavailable');this.status=status;this.reason=reason}
}
export const retryableStatus=(status:number)=>status>=500&&status<=599||status===429;
// Several callers collapse a transient 5xx, a cold-start HTML page or a
// schema-mismatched payload into a plain 'unavailable'/'uncertain'/'closed'
// error. Those are exactly the failures a waking server produces, so a read
// must retry them instead of leaving dashes on screen until a manual reload.
// Denials, login and validation errors stay final.
export const retryableReadError=(error:unknown)=>
 error instanceof TemporaryReadError||error instanceof TypeError||
 error instanceof Error&&['unavailable','uncertain','closed'].includes(error.message);
// Backoff between attempts of one read, and between whole auto-retry rounds
// a mounted section schedules after a failed load. Bounded, but long enough
// to ride out a cold start plus a queued workspace pool.
export const readRetryDelays=[400,1400,3000,6000,10000] as const;
export const autoRetryDelay=(round:number)=>[5000,10000,20000,30000][Math.min(round,3)];
function pauseRead(ms:number,signal:AbortSignal):Promise<void>{
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return}
  const finish=()=>{signal.removeEventListener('abort',abort);resolve()};
  const timer=setTimeout(finish,ms);
  const abort=()=>{clearTimeout(timer);reject(signal.reason)};
  signal.addEventListener('abort',abort,{once:true});
 });
}
export async function readWithRetry<T>(read:(signal:AbortSignal)=>Promise<T>,signal:AbortSignal,retries=2,timeoutMs=8500):Promise<T>{
 const startedAt=performance.now();
 for(let n=0;;n++){
  if(signal.aborted)throw signal.reason;
  const attempt=new AbortController();
  const abort=()=>attempt.abort(signal.reason);
  signal.addEventListener('abort',abort,{once:true});
  const deadline=setTimeout(()=>attempt.abort(new TemporaryReadError(undefined,'timeout')),timeoutMs);
  try{
   const value=await read(attempt.signal);
   if(attempt.signal.aborted)throw attempt.signal.reason;
   const elapsed=performance.now()-startedAt;
   if(elapsed>4000)recordDiagnostic('slow','read.slow',elapsed);
   return value;
  }catch(error){
   if(signal.aborted)throw signal.reason;
   if(n>=retries||!(attempt.signal.aborted||retryableReadError(error))){
    recordDiagnostic('error','read.failed.'+describeReadFailure(attempt.signal.aborted?attempt.signal.reason:error).kind,performance.now()-startedAt);
    throw attempt.signal.aborted?attempt.signal.reason:error;
   }
  }finally{clearTimeout(deadline);signal.removeEventListener('abort',abort)}
  await pauseRead(readRetryDelays[Math.min(n,readRetryDelays.length-1)],signal);
 }
}

// Worker hours can hit a burst of fast failures just after a cold start.
// Retry each missing read independently, without a synchronized retry storm.
const workerHoursDelays = [[1000,600],[4200,1000],[11000,1500]] as const;
export async function readWorkerHoursWithRecovery<T>(read:(signal:AbortSignal)=>Promise<T>,signal:AbortSignal):Promise<T>{
 const started=performance.now(),budget=30000;
 const remaining=()=>budget-(performance.now()-started);
 for(let n=0;;n++){
  signal.throwIfAborted();
  const attempt=new AbortController();
  const abort=()=>attempt.abort(signal.reason);
  signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>attempt.abort(new TemporaryReadError(undefined,'timeout')),Math.max(0,Math.min(8500,remaining())));
  let failure:unknown;
  try{
   const value=await read(attempt.signal);
   attempt.signal.throwIfAborted();
   return value;
  }catch(error){
   signal.throwIfAborted();
   failure=attempt.signal.aborted?attempt.signal.reason:error;
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort)}
  const window=workerHoursDelays[n];
  if(!window||!(failure instanceof TemporaryReadError||failure instanceof TypeError))throw failure;
  const delay=window[0]+Math.floor(Math.random()*window[1]);
  if(delay+250>=remaining())throw failure;
  await pauseRead(delay,signal);
  if(remaining()<250)throw failure;
 }
}

// The UI displays only a bounded diagnostic category, never an exception, URL,
// account identifier, raw response or server message.
export type ReadFailure={kind:'server'|'timeout'|'network'|'login'|'denied'|'invalid-response'|'unknown';status?:number};
export function describeReadFailure(error:unknown):ReadFailure{
 if(error instanceof TemporaryReadError){
  if(error.reason==='timeout')return {kind:'timeout'};
  if(error.reason==='invalid-response')return {kind:'invalid-response'};
  return {kind:'server',...(typeof error.status==='number'&&retryableStatus(error.status)?{status:error.status}:{})};
 }
 if(error instanceof TypeError)return {kind:'network'};
 if(error instanceof SyntaxError)return {kind:'invalid-response'};
 if(error instanceof Error){
  if(error.message==='login')return {kind:'login'};
  if(error.message==='denied')return {kind:'denied'};
  if(['Unavailable','unavailable','Invalid worker factory hours','closed'].includes(error.message))return {kind:'invalid-response'};
 }
 return {kind:'unknown'};
}
