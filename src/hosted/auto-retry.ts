import {useEffect,useRef} from 'react';
import {autoRetryDelay} from './retry-read.ts';

// A section whose load failed retries itself while it stays mounted: on a
// backoff timer, when the tab regains focus and when the network returns.
// The user never has to reload the page to make data appear. `round` is the
// section's own reload counter, so each failed round waits a little longer.
export function useAutoRetryWake(failed:boolean,round:number,wake:()=>void){
 const wakeRef=useRef(wake);wakeRef.current=wake;
 useEffect(()=>{
  if(!failed)return;
  const go=()=>{if(document.visibilityState!=='hidden')wakeRef.current()};
  const timer=window.setTimeout(go,autoRetryDelay(round));
  window.addEventListener('focus',go);window.addEventListener('online',go);
  document.addEventListener('visibilitychange',go);
  return()=>{
   window.clearTimeout(timer);
   window.removeEventListener('focus',go);window.removeEventListener('online',go);
   document.removeEventListener('visibilitychange',go);
  };
 },[failed,round]);
}
