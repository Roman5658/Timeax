import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {factoryHoursCall,parseFactoryHours,type FactoryHoursContext} from './factory-timecards';
import {ownMonth,ownStaffRequest,parseOwnContext,type OwnContext} from './own-staff';
import {warsawTeamDay} from './team-communication';
import {minutesLabel} from './timecards';
import {leaderOverviewRows} from './leader-overview-rows';
import {factoryDirectoryCopy} from './FactoryWorkerDirectory';

export function LeaderOverviewDrawer({org,member,leader,site,siteName,leaderName,direct,agencyNeeded,workerName,onClose}:{org:string;member:string;leader:string;site:string;siteName:string;leaderName:string;direct:{workerId:string;leaderId:string;worksiteId:string}[];agencyNeeded:boolean;workerName:(id:string)=>string;onClose:()=>void}){
 const {t,i18n}=useTranslation(),l=factoryDirectoryCopy(i18n.language);
 const copy=({ru:['Часы за месяц','В команде пока нет работников.','Не удалось загрузить часть данных.'],pl:['Godziny w miesiącu','W zespole nie ma jeszcze pracowników.','Nie udało się wczytać części danych.'],uk:['Години за місяць','У команді ще немає працівників.','Не вдалося завантажити частину даних.'],en:['Hours this month','There are no workers on this team yet.','Some data could not be loaded.']} as Record<string,string[]>)[i18n.language.split('-')[0]]??['Hours this month','There are no workers on this team yet.','Some data could not be loaded.'];
 const [month,M]=useState(()=>warsawTeamDay().slice(0,7)),[page,P]=useState(0),[tryAgain,R]=useState(0);
 const [loaded,D]=useState<{key:string;agency?:FactoryHoursContext;own?:OwnContext;error:boolean}>();
 const ownNeeded=direct.some(a=>a.leaderId===leader&&a.worksiteId===site),key=JSON.stringify([org,member,site,leader,ownNeeded,agencyNeeded,month,tryAgain]);
 useEffect(()=>{
  const a=new AbortController();
  const agency=agencyNeeded?factoryHoursCall(org,'context',undefined,a.signal,{month}).then(v=>{
   const c=parseFactoryHours(v,org);if(c.role!=='factory_admin'||c.membershipId!==member||c.scopeMonth!==month||c.factoryAdminRead!==true)throw Error();return c;
  }):Promise.resolve(undefined);
  const own=ownNeeded?ownStaffRequest(org,'context',{month},a.signal).then(v=>{
   const c=parseOwnContext(v,org,member,'factory_admin',month);if(!c)throw Error();return c;
  }):Promise.resolve(undefined);
  void Promise.allSettled([agency,own]).then(([a1,a2])=>{
   if(!a.signal.aborted)D({key,agency:a1.status==='fulfilled'?a1.value:undefined,own:a2.status==='fulfilled'?a2.value:undefined,error:a1.status==='rejected'||a2.status==='rejected'});
  });
  return()=>a.abort();
 },[key,org,member,month,agencyNeeded,ownNeeded]);
 const ready=loaded?.key===key,rows=ready?leaderOverviewRows({factoryId:org,leaderId:leader,siteId:site,month,now:Date.now()},loaded.agency,loaded.own,direct,workerName).sort((a,b)=>a.name.localeCompare(b.name,i18n.language)):[];
 const last=Math.max(0,Math.ceil(rows.length/10)-1),current=Math.min(last,page);
 return <AgencyBookDrawer centered title={leaderName} closeLabel={t('common.close')} onClose={onClose}>
  <p>{siteName}</p>
  <label className="field-label">{copy[0]}<input type="month" value={month} onChange={e=>{if(ownMonth(e.target.value)){M(e.target.value);P(0);}}}/></label>
  {!ready?<p role="status">{t('timecards.checking')}</p>:<>
   {loaded.error&&<p role="alert">{copy[2]} <button type="button" className="button button--outline" onClick={()=>R(n=>n+1)}>{t('timecards.refresh')}</button></p>}
   {rows.length>0?<div className="monthly-worker-table-wrap">
    <table className="monthly-worker-table"><thead><tr><th scope="col">{l.people}</th><th scope="col">{l.agency}</th><th scope="col">{copy[0]}</th></tr></thead><tbody>
     {rows.slice(current*10,current*10+10).map(row=><tr key={row.source+':'+row.id}><th scope="row">{row.name}</th><td>{row.source==='own'?l.own:row.company}</td><td>{minutesLabel(row.minutes)}</td></tr>)}
    </tbody></table>
   </div>:!loaded.error&&<p>{copy[1]}</p>}
   {last>0&&<div className="form-actions"><button type="button" className="button button--outline" disabled={!current} onClick={()=>P(current-1)}>{l.previous}</button><span aria-live="polite">{current+1} / {last+1}</span><button type="button" className="button button--outline" disabled={current===last} onClick={()=>P(current+1)}>{l.next}</button></div>}
  </>}
 </AgencyBookDrawer>;
}
