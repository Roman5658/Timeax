import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {factoryHoursCall} from './factory-timecards.ts';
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
 const [state,setState]=useState<{org:string;member:string;rows:BellPreview[]}>();
 useEffect(()=>{
  if(!org||!member)return;
  const controller=new AbortController();
  let active=false,again=false;
  async function load(){
   if(controller.signal.aborted||document.visibilityState==='hidden')return;
   if(active){again=true;return;}
   active=true;
   try{
    const raw=role==='team_leader'?await readForemanHoursContext(org!,member!,undefined,controller.signal):await factoryHoursCall(org!,'context',undefined,controller.signal);
    if(!controller.signal.aborted)setState({org:org!,member:member!,rows:role==='team_leader'?pendingForemanShiftNotices(raw,org!,member!,first):pendingFactoryWorkerNotices(raw,org!,member!,{new:first,corrected,language})});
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
 },[org,member,role,first,corrected,language]);
 return org&&member&&state?.org===org&&state.member===member?state.rows:empty;
}
