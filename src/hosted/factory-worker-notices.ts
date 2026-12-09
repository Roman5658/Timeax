import {useEffect,useState} from 'react';
import {factoryHoursCall} from './factory-timecards.ts';
import {pendingFactoryWorkerNotices} from './factory-worker-notice-domain.ts';
import type {BellPreview} from './notification-navigation.ts';
const empty:BellPreview[]=[];
export function useFactoryWorkerNotices(org:string|undefined,member:string|undefined,titles:{new:string;corrected:string}){
 const {new:first,corrected}=titles,[state,setState]=useState<{org:string;member:string;rows:BellPreview[]}>();
 useEffect(()=>{
  if(!org||!member)return;
  const controller=new AbortController();
  let active=false,again=false;
  async function load(){
   if(controller.signal.aborted||document.visibilityState==='hidden')return;
   if(active){again=true;return;}
   active=true;
   try{
    const raw=await factoryHoursCall(org!,'context',undefined,controller.signal);
    if(!controller.signal.aborted)setState({org:org!,member:member!,rows:pendingFactoryWorkerNotices(raw,org!,member!,{new:first,corrected})});
   }catch(error){
    if(!controller.signal.aborted&&error instanceof Error&&['login','denied'].includes(error.message))setState(undefined);
   }finally{active=false;if(again){again=false;void load()}}
  }
  const visible=()=>{void load()};
  visible();
  const timer=window.setInterval(visible,60000);
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('focus',visible);window.addEventListener('timeax-timecards-changed',visible);
  return()=>{controller.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',visible);
   window.removeEventListener('focus',visible);window.removeEventListener('timeax-timecards-changed',visible)};
 },[org,member,first,corrected]);
 return org&&member&&state?.org===org&&state.member===member?state.rows:empty;
}
