import {useEffect} from 'react';
type OfflineClient={synchronize():Promise<unknown>;stop():void};
// Only a previously prepared browser or browser with a retained queue asks
// the server to sync. No global worker/account data is cached by this hook.
export function useOfflineNfcSync(pathname:string,canonical:boolean){
 useEffect(()=>{
  if(!canonical||!(pathname==='/app'||pathname.startsWith('/workspace/')||pathname==='/account'))return;
  let stopped=false,client:OfflineClient|undefined,loading:Promise<void>|undefined;
  function eligible(){try{return !!(localStorage.getItem('timeax-nfc-offline-lease-v1')||localStorage.getItem('timeax-nfc-offline-has-queue-v1'))}catch{return false}}
  function sync(){if(stopped||!eligible()||navigator.onLine===false)return;if(client){void client.synchronize();return;}if(loading)return;
   const path='/nfc/stationary-clock/offline-client.mjs';
   loading=import(/* @vite-ignore */path).then(m=>{if(stopped)return;client=m.createOfflineNfcClient({storage:localStorage,indexedDB,navigator,fetch:globalThis.fetch.bind(globalThis),onSynced:(r:{delivered?:number;resolved?:number})=>{if(r?.delivered||r?.resolved)window.dispatchEvent(new Event('timeax-timecards-changed'))}}) as OfflineClient;void client.synchronize()}).catch(()=>{}).finally(()=>{loading=undefined});
  }
  const visible=()=>{if(!document.hidden)sync()};
  sync();window.addEventListener('online',sync);window.addEventListener('focus',visible);window.addEventListener('pageshow',visible);document.addEventListener('visibilitychange',visible);
  return ()=>{stopped=true;window.removeEventListener('online',sync);window.removeEventListener('focus',visible);window.removeEventListener('pageshow',visible);document.removeEventListener('visibilitychange',visible);client?.stop()};
 },[pathname,canonical]);
}
