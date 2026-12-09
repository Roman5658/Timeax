import {useEffect,useState} from 'react';
import {factoryCall} from './factory-enrollment.ts';

import {incomingCompanyConnectionNotices,type CompanyBellOffer} from './company-connection-notice-domain.ts';
export {companyConnectionAnchor,companyConnectionNoticeText} from './company-connection-notice-domain.ts';
const changedEvent='timeax:company-connection-changed';
const empty:CompanyBellOffer[]=[];
export function announceCompanyConnectionChange(organizationId:string){
 window.dispatchEvent(new CustomEvent(changedEvent,{detail:organizationId}));
}
export function useCompanyConnectionNotices(organizationId:string|undefined){
 const [state,setState]=useState<{organizationId:string;rows:CompanyBellOffer[]}>();
 useEffect(()=>{
  if(!organizationId)return;
  const controller=new AbortController();
  let active=false,repeat=false;
  async function load(){
   if(controller.signal.aborted||document.visibilityState==='hidden')return;
   if(active){repeat=true;return;}
   active=true;
   try{
    const rows=incomingCompanyConnectionNotices(await factoryCall('company-connection-list',{organizationId},controller.signal));
    if(!controller.signal.aborted)setState({organizationId:organizationId!,rows});
   }catch{/* Keep the last successful count on a transient error. */}
   finally{active=false;if(repeat){repeat=false;void load()}}
  }
  const visible=()=>{if(document.visibilityState!=='hidden')void load()};
  const changed=(e:Event)=>{if((e as CustomEvent<unknown>).detail===organizationId)void load()};
  const timer=window.setInterval(visible,30000);
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('focus',visible);window.addEventListener(changedEvent,changed);
  visible();
  return()=>{controller.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',visible);
   window.removeEventListener('focus',visible);window.removeEventListener(changedEvent,changed)};
 },[organizationId]);
 return state&&state.organizationId===organizationId?state.rows:empty;
}
