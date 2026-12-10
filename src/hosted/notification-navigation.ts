import {useEffect} from 'react';
import {useLocation} from 'react-router-dom';
import {factoryShiftDay} from './factory-worker-notice-domain.ts';
export type BellPreview={anchor:string;title:string;summary:string;at:string;unread:boolean;day?:string;factoryReview?:{siteId:string;workerId:string}};
const known=/^(nfc-missing-end|team-message|team-notice|agency-join|agency-application|earlier-shift|payslip|backdated-internal|backdated-factory|company-connection|factory-placement|factory-shift|factory-review|factory-presence|factory-receipt)-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isActionNotice=(anchor:string)=>anchor.startsWith('earlier-shift-')||anchor.startsWith('agency-application-')||anchor.startsWith('company-connection-')||anchor.startsWith('factory-placement-')||anchor.startsWith('factory-shift-')||anchor.startsWith('factory-review-')||anchor.startsWith('factory-receipt-');
const writableKinds=new Set(['team-message','team-notice','agency-join','backdated-internal','backdated-factory']);
export function canSetInboxDisposition(anchor:string,hasPresenceActions=false){
 if(!bellTarget('#'+anchor))return false;
 const kind=anchor.slice(0,-37);
 return writableKinds.has(kind)||kind==='factory-presence'&&hasPresenceActions;
}
export function bellTarget(hash:string){
 const id=hash.slice(1);return hash.startsWith('#')&&known.test(id)?id:undefined;
}
export function useBellAnchor(enabled:boolean){
 const {hash,key}=useLocation(),target=bellTarget(hash);
 useEffect(()=>{
  if(!enabled||!target)return;
  let frame=0,highlighted:HTMLElement|null=null;
  const clear=()=>{highlighted?.removeAttribute('data-bell-target');highlighted=null};
  const focus=()=>{
   const element=document.getElementById(target);
   const visible=element&&element.getClientRects().length>0?element:null;
   if(visible===highlighted)return;
   clear();
   cancelAnimationFrame(frame);
   if(!visible)return;
   highlighted=visible;
   visible.setAttribute('data-bell-target','true');
   frame=requestAnimationFrame(()=>{
    if(!visible.isConnected||highlighted!==visible)return;
    visible.focus({preventScroll:true});
    visible.scrollIntoView({block:'center',behavior:'instant'});
   });
  };
  let check=0;
  const observer=new MutationObserver(()=>{
   if(check)return;
   check=requestAnimationFrame(()=>{check=0;focus()});
  });
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','open']});
  focus();
  return()=>{observer.disconnect();cancelAnimationFrame(check);cancelAnimationFrame(frame);clear()};
 },[enabled,target,key]);
}
export const noticeDestination=(anchor:string,day?:string)=>anchor.startsWith('factory-receipt-')?'factory-timecards':anchor.startsWith('factory-shift-')?(factoryShiftDay(day)?'timecards?month='+day.slice(0,7)+'&date='+day:'timecards'):anchor.startsWith('company-connection-')?'setup':anchor.startsWith('factory-placement-')?'workers':anchor.startsWith('agency-application-')?'workers?tab=applications':anchor.startsWith('earlier-shift-')?'timecards':anchor.startsWith('payslip-')?'payslips':anchor.startsWith('team-message-')?'messages':'notifications';
export function bellPreviewDestination(p:Pick<BellPreview,'anchor'|'day'|'factoryReview'>){
 const review=p.factoryReview,uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
 if(p.anchor.startsWith('factory-review-')&&bellTarget('#'+p.anchor)&&review&&uuid.test(review.siteId)&&uuid.test(review.workerId))
  return 'factory-timecards?view=review&site='+review.siteId+'&worker='+review.workerId+(factoryShiftDay(p.day)?'&month='+p.day.slice(0,7):'')+'#'+p.anchor;
 return noticeDestination(p.anchor,p.day)+'#'+p.anchor;
}
// Work notices previously lived on /messages. Keep old typed links usable.
export function communicationAnchorSection(section:'messages'|'notifications',hash:string){
 const anchor=bellTarget(hash);
 if(!anchor)return section;
 return anchor.startsWith('team-message-')?'messages':'notifications';
}
export function previewText(v:unknown){
 return typeof v==='string'?v.replace(/\s+/gu,' ').trim().slice(0,130):'';
}
export function latestBellPreviews(entries:BellPreview[],limit=Infinity){
 return entries.filter(e=>bellTarget('#'+e.anchor)&&Number.isFinite(Date.parse(e.at)))
  .sort((a,b)=>Number(b.unread)-Number(a.unread)||Date.parse(b.at)-Date.parse(a.at)).slice(0,limit);
}
