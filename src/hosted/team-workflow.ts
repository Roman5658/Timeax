import {validTeamBadge,type TeamBadge} from './team-badge.ts';
import {createContext,createElement,useCallback,useContext,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {readWithRetry,retryableStatus,TemporaryReadError,describeReadFailure,type ReadFailure} from './retry-read.ts';
import {createPrivateReadValidator} from './private-read-validator.ts';
import {createCabinetPoll} from './passive-wake.ts';
import {isWorkerLocal} from './worker-enrollment';
export type TeamEntry={id:string;kind:'message'|'absence'|'schedule'|'schedule-change';siteId:string|null;payload:Record<string,string|number>;state:string;revision:number;sender:string;outgoing:boolean;read:boolean;canManage?:boolean|null;createdAt:string;recipientCount:number|null;recipients:string[]};
export type AgencyPlan={id:string;planBatchId?:string;siteId:string;localDate:string;startTime:string;endTime:string;state:string;recipients:string[]};
export type ShiftTemplate={id:string;name:string;revision:number;data:{startTime:string;endTime:string;breakMinutes:number;breakTreatment:'paid'|'unpaid'}};
export type AbsenceRouting='leader'|'agency';
export type AbsenceRecipient={id:string;role:'team_leader'|'agency_admin'|'factory_admin';name:string|null;organizationName:string};
export type TeamContext={absenceRecipientChoice?:boolean;absenceRouting?:AbsenceRouting|null;absenceRecipients?:Record<string,AbsenceRecipient[]>|null;organizationId:string;membershipId:string;role:string;unread:number;messageThreads?:boolean;factoryChat?:boolean;absenceComments?:boolean;sites:{id:string;name:string;canPlan:boolean}[];recipients:{id:string;role:string;organizationName:string;organizationId:string;displayName?:string|null;worksiteIds:string[]}[];entries:TeamEntry[];entriesTruncated?:boolean;entriesTotal?:number;agencyScheduleWrite?:boolean;factoryScheduleWrite?:boolean;agencySchedule?:AgencyPlan[];templates:ShiftTemplate[];invitations:{id:string;email:string;state:string;expiresAt:string}[]};
const id=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const revision=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1;
const time=(v:unknown)=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function validTemplate(v:ShiftTemplate){
 return v&&id(v.id)&&typeof v.name==='string'&&v.name.trim().length>0&&revision(v.revision)&&v.data&&
  time(v.data.startTime)&&time(v.data.endTime)&&v.data.startTime!==v.data.endTime&&
  Number.isInteger(v.data.breakMinutes)&&v.data.breakMinutes>=0&&v.data.breakMinutes<=720&&['paid','unpaid'].includes(v.data.breakTreatment);
}
function validReceipt(action:string,v:Record<string,unknown>){
 switch(action){
  case 'context':case 'badge':case 'home':return true;
  case 'set-absence-routing':return v.mode==='leader'||v.mode==='agency';
  case 'read':return v.read===true;
  case 'message':case 'absence':case 'schedule':case 'update-plan':return id(v.id)&&revision(v.revision)&&v.state==='active';
  case 'schedule-range':return Array.isArray(v.shifts)&&v.shifts.length>=1&&v.shifts.length<=31&&v.shifts.every(x=>id(x?.id)&&revision(x?.revision)&&x?.state==='active');
  case 'cancel':return id(v.id)&&revision(v.revision)&&v.state==='cancelled';
  case 'save-template':return id(v.id)&&revision(v.revision);
  case 'delete-template':return v.deleted===true;
  case 'invite-accountant':return id(v.id)&&v.state==='pending'&&typeof v.code==='string'&&/^[a-f0-9]{64}$/.test(v.code);
  case 'revoke-accountant':return v.state==='revoked';
  case 'accept-accountant':return v.state==='accepted'&&id(v.organizationId);
  default:return false;
 }
}
export async function teamCall(org:string|undefined,action:string,body?:unknown,signal?:AbortSignal,conditional?:{reader:ReturnType<typeof createPrivateReadValidator>;scope:string},month?:string){
 if(location.protocol!=='https:'&&!isWorkerLocal())throw Error('closed');
 const send=(tag?:string)=>fetch('/api/team/'+(org?org+'/':'')+action+(action==='home'?'?month='+encodeURIComponent(month??''):''),{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:body===undefined?{Accept:'application/json',...(tag?{'If-None-Match':tag}:{})}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const parse=async(r:Response)=>{
 if(['context','badge','home'].includes(action)&&retryableStatus(r.status))throw new TemporaryReadError(r.status);
 if(!r.ok)throw Error(r.status===401?'login':r.status===403?'denied':r.status===409?'conflict':r.status===400?'invalid':'closed');
 if(r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('closed');
 const data=await r.json();
 if(!data||typeof data!=='object'||Array.isArray(data)||!validReceipt(action,data))throw Error('closed');
 return data;
 };
 return ['context','badge','home'].includes(action)&&body===undefined&&conditional?conditional.reader.read(conditional.scope,send,parse,signal):parse(await send());
}
export function changed(){window.dispatchEvent(new Event('timeax-team-changed'))}
type TeamHome=TeamContext&{scopeMonth:string;badge:TeamBadge};
type TeamSnapshot={value?:TeamContext;home?:TeamHome;badge?:TeamBadge;error:string;failure?:ReadFailure};
const loading={error:'loading'};
type TeamReadValue={org:string;value?:TeamContext;home?:TeamHome;badge?:TeamBadge;full:boolean;error:string;failure?:ReadFailure;refresh:()=>void;acquireFull:()=>()=>void;acquireHome:(month:string)=>()=>void};
const TeamRead=createContext<TeamReadValue|undefined>(undefined);
export function TeamContextProvider({org,membershipId,enabled=true,children}:{org:string;membershipId?:string;enabled?:boolean;children:ReactNode}){
 const [snapshot,save]=useState<TeamSnapshot>(loading);
 const [demand,setDemand]=useState(0);
 const acquireFull=useCallback(()=>{setDemand(n=>n+1);return ()=>setDemand(n=>Math.max(0,n-1));},[]);
 const [months,setMonths]=useState<ReadonlyMap<string,number>>(()=>new Map());
 const acquireHome=useCallback((month:string)=>{
  setMonths(current=>new Map(current).set(month,(current.get(month)??0)+1));
  return ()=>setMonths(current=>{const next=new Map(current),count=(next.get(month)??1)-1;if(count>0)next.set(month,count);else next.delete(month);return next;});
 },[]);
 // Different months displayed by multiple mounted consumers cannot share a
 // compact month snapshot; preserve both by using the existing full read.
 const full=demand>0||months.size>1;
 const homeMonth=!full&&months.size===1?[...months.keys()][0]:undefined;
 const active=useRef<AbortController|null>(null),dirty=useRef(false),validator=useRef(createPrivateReadValidator()),finalRef=useRef(false);
 const refresh=useCallback((afterWrite=false)=>{
  if(!enabled)return;
  if(active.current){if(afterWrite)dirty.current=true;return}
  const c=new AbortController();active.current=c;
  save(current=>full&&current.value||homeMonth&&current.home?.scopeMonth===homeMonth||!full&&!homeMonth&&current.badge?current:{...current,error:'loading',failure:undefined});
  void readWithRetry(async signal=>{
   const action=full?'context':homeMonth?'home':'badge';
   const v=await teamCall(org,action,undefined,signal,{reader:validator.current,scope:org+'/'+(membershipId??'')+'/'+action+'/'+(homeMonth??'')},homeMonth);
   if(action==='badge'){if(!validTeamBadge(v,org,membershipId))throw Error('denied');return {badge:v};}
   if(v.organizationId!==org||!id(v.membershipId)||membershipId&&v.membershipId!==membershipId)throw Error('denied');
   if(v.factoryScheduleWrite!==undefined&&typeof v.factoryScheduleWrite!=='boolean'||v.absenceComments!==undefined&&typeof v.absenceComments!=='boolean'||v.messageThreads!==undefined&&typeof v.messageThreads!=='boolean'||v.factoryChat!==undefined&&typeof v.factoryChat!=='boolean'
    ||!['worker','agency_admin','team_leader','accountant','factory_admin'].includes(v.role)||v.role==='factory_admin'&&v.factoryChat!==true
    ||!Array.isArray(v.entries)||v.entriesTruncated!==undefined&&typeof v.entriesTruncated!=='boolean'
    ||v.entriesTotal!==undefined&&(!Number.isSafeInteger(v.entriesTotal)||v.entriesTotal<v.entries.length)
    ||!Array.isArray(v.templates)||!v.templates.every(validTemplate)||!Array.isArray(v.recipients)
    ||!Array.isArray(v.sites)||!Array.isArray(v.invitations)||!Number.isSafeInteger(v.unread)||v.unread<0)throw Error('closed');
   if(action==='home'){
    if(v.scopeMonth!==homeMonth||!['worker','agency_admin'].includes(v.role)||!validTeamBadge(v.badge,org,membershipId)||v.badge.role!==v.role||v.badge.membershipId!==v.membershipId||v.badge.unread!==v.unread)throw Error('closed');
    return {home:v as TeamHome,badge:v.badge};
   }
   return {value:v as TeamContext};
  },c.signal,1).then(result=>{finalRef.current=false;if(!c.signal.aborted)save({...result,error:''})},e=>{
   if(c.signal.aborted)return;
   const error=['login','denied'].includes(e?.message)?e.message:'unavailable';
   // A final denial stops timer/focus/online polling; a manual refresh or a
   // write (timeax-team-changed) still retries and can clear this.
   finalRef.current=error!=='unavailable';
   const failure=describeReadFailure(e);
   save(current=>error==='unavailable'?{...current,error,failure}:{error,failure});
  }).finally(()=>{
   if(active.current!==c)return;
   active.current=null;
   if(dirty.current){dirty.current=false;refresh()}
  });
 },[enabled,org,membershipId,full,homeMonth]);
 useEffect(()=>{
  if(!enabled){save(loading);return}
  // A new scope (month/full) is a fresh read, not an automatic retry.
  finalRef.current=false;
  const poll=createCabinetPoll(()=>refresh(),()=>!finalRef.current&&!document.hidden&&!active.current&&navigator.onLine!==false),visible=poll.wake;
  const changed=()=>refresh(true);
  // Let all mounted consumers register their demand before the initial poll.
  const initial=window.setTimeout(()=>{if(document.hidden||navigator.onLine===false)refresh();else visible();},0);
  window.addEventListener('timeax-team-changed',changed);window.addEventListener('focus',visible);
  window.addEventListener('online',visible);document.addEventListener('visibilitychange',visible);
  window.addEventListener('pointerdown',poll.interact);window.addEventListener('keydown',poll.interact);
  const interval=window.setInterval(poll.tick,30000);
  return()=>{window.removeEventListener('timeax-team-changed',changed);window.removeEventListener('focus',visible);
   window.removeEventListener('online',visible);document.removeEventListener('visibilitychange',visible);
   window.removeEventListener('pointerdown',poll.interact);window.removeEventListener('keydown',poll.interact);
   window.clearTimeout(initial);window.clearInterval(interval);active.current?.abort();active.current=null;dirty.current=false;validator.current.clear();};
 },[enabled,refresh]);
 const same=(v:{organizationId:string;membershipId:string}|undefined)=>enabled&&v?.organizationId===org&&(!membershipId||v.membershipId===membershipId);
 const value=full&&same(snapshot.value)?snapshot.value:undefined;
 const home=same(snapshot.home)?snapshot.home:undefined;
 const prior=same(snapshot.value)?snapshot.value:undefined;
 const fromFull=prior?{organizationId:prior.organizationId,membershipId:prior.membershipId,role:prior.role,unread:prior.unread,
  keys:prior.entries.filter(e=>!e.outgoing&&!e.read).map(e=>(e.kind==='message'?'team-message-':'team-notice-')+e.id)}:undefined;
 const badge=same(snapshot.badge)?snapshot.badge:fromFull;
 // A mode change cannot turn stale data into a false empty state.
 const error=((full?value:homeMonth?home?.scopeMonth===homeMonth&&home:badge)||snapshot.error==='unavailable'||snapshot.error==='denied'||snapshot.error==='login')?snapshot.error:'loading';
 return createElement(TeamRead.Provider,{value:{org,value,home,badge,full,error,failure:snapshot.failure,refresh:()=>refresh(),acquireFull,acquireHome}},children);
}
const noop=()=>{};
export function useTeam(org:string,needFull=true){
 const state=useContext(TeamRead),acquire=state?.org===org?state.acquireFull:undefined;
 useEffect(()=>{if(needFull&&acquire)return acquire();},[needFull,acquire]);
 return state?.org===org?state:{...loading,value:undefined,badge:undefined,full:false,refresh:noop};
}

/** Only calendar/home views may consume the reduced month snapshot. Drawers,
 * message lists and any other full-context consumer keep using useTeam. */
export function useTeamHome(org:string,month:string,enabled=true){
 const state=useContext(TeamRead),acquire=state?.org===org?state.acquireHome:undefined;
 useLayoutEffect(()=>{if(enabled&&acquire)return acquire(month)},[enabled,acquire,month]);
 if(!enabled||state?.org!==org)return {...loading,value:undefined,failure:undefined,refresh:noop};
 const value=state.value??(state.home?.scopeMonth===month?state.home:undefined);
 return {value,error:value?state.error:state.error==='unavailable'||state.error==='denied'||state.error==='login'?state.error:'loading',failure:state.failure,refresh:state.refresh};
}
