import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {InvalidWorkerFactoryHours} from './worker-factory-hours-read';
import {useWorkerFactoryHoursReader} from './WorkerFactoryHoursProvider';
import {factoryHoursCall} from './factory-timecards.ts';
import {useForemanHoursReader} from './ForemanHoursProvider';
import {createPassiveWake} from './passive-wake';
import {readForemanHoursContext} from './foreman-hours-context.ts';
import {pendingFactoryWorkerNotices,pendingForemanShiftNotices} from './factory-worker-notice-domain.ts';
import type {BellPreview} from './notification-navigation.ts';
const empty:BellPreview[]=[];
export function useFactoryWorkerNotices(org:string|undefined,member:string|undefined,titles:{new:string;corrected:string}){

 return useFactoryShiftNotices(org,member,'worker',titles.new,titles.corrected);
}
export function useForemanShiftNotices(org:string|undefined,member:string|undefined,title:string){
 return useFactoryShiftNotices(org,member,'team_leader',title,'');
}
function useFactoryShiftNotices(org:string|undefined,member:string|undefined,role:'worker'|'team_leader',first:string,corrected:string){
 const {i18n}=useTranslation(),language=i18n.resolvedLanguage??i18n.language;
 const sharedFactory=useWorkerFactoryHoursReader(role==='worker'?org:undefined,member);
 const sharedForeman=useForemanHoursReader(role==='team_leader'?org:undefined,member);
 const [state,setState]=useState<{org:string;member:string;rows:BellPreview[]}>();
 useEffect(()=>{
  if(!org||!member)return;
  const controller=new AbortController();
  let active:AbortController|undefined,again=false;
  async function load(){
   if(controller.signal.aborted||document.visibilityState==='hidden')return;
   if(active){again=true;return;}
   const request=new AbortController();active=request;const signal=AbortSignal.any([controller.signal,request.signal]);
   try{
    const raw=role==='team_leader'?(sharedForeman?await sharedForeman.read(signal,'bell'):await readForemanHoursContext(org!,member!,undefined,signal))
      :sharedFactory?await sharedFactory.read(signal,'bell'):await factoryHoursCall(org!,'context',undefined,signal);
    if(!signal.aborted)setState({org:org!,member:member!,rows:role==='team_leader'?pendingForemanShiftNotices(raw,org!,member!,first):pendingFactoryWorkerNotices(raw,org!,member!,{new:first,corrected,language})});
   }catch(error){
    if(!signal.aborted&&(error instanceof InvalidWorkerFactoryHours||error instanceof Error&&['login','denied'].includes(error.message)))setState(undefined);
   }finally{if(active===request){active=undefined;if(again){again=false;void load()}}}
  }
  const visible=createPassiveWake(()=>{void load()},()=>!active&&document.visibilityState!=='hidden');
  const changed=(event:Event)=>{const reader=sharedFactory??sharedForeman;
   if(reader){reader.invalidate(event);active?.abort();active=undefined;again=false}
   void load();
  };
  visible();
  const timer=window.setInterval(visible,60000);
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('focus',visible);window.addEventListener('timeax-timecards-changed',changed);
  return()=>{controller.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',visible);
   window.removeEventListener('focus',visible);window.removeEventListener('timeax-timecards-changed',changed)};
 },[org,member,role,first,corrected,language,sharedFactory,sharedForeman]);
 return org&&member&&state?.org===org&&state.member===member?state.rows:empty;
}
