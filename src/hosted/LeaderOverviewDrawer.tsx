import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {readLeaderAgencyHours,type AgencyHours} from './read-leader-agency-hours';
import {ownMonth,ownStaffRequest,parseOwnContext,type OwnContext} from './own-staff';
import {warsawTeamDay} from './team-communication';
import {minutesLabel} from './timecards';
import {leaderOverviewRows} from './leader-overview-rows';
import {factoryDirectoryCopy} from './FactoryWorkerDirectory';

const contactCopy={
 ru:{email:'Email для входа',loading:'Загружаем email…',empty:'Подтверждённый email не указан.',error:'Не удалось загрузить email.'},
 pl:{email:'E-mail do logowania',loading:'Wczytuję e-mail…',empty:'Brak potwierdzonego e-maila.',error:'Nie udało się wczytać e-maila.'},
 uk:{email:'Email для входу',loading:'Завантажуємо email…',empty:'Підтверджений email не вказано.',error:'Не вдалося завантажити email.'},
 en:{email:'Sign-in email',loading:'Loading email…',empty:'No verified email on file.',error:'Could not load email.'}
};
type LeaderContact={state:'ready';email:string|null}|{state:'pending'|'error'};
function LeaderContactDetails({org,site,leader}:{org:string;site:string;leader:string}){
 const {t,i18n}=useTranslation(),lang=i18n.language.split('-')[0];
 const c=contactCopy[lang as keyof typeof contactCopy]??contactCopy.en;
 const [info,setInfo]=useState<LeaderContact>({state:'pending'}),[attempt,retry]=useState(0);
 useEffect(()=>{
  const ac=new AbortController();setInfo({state:'pending'});
  const parts=[org,site,leader].map(encodeURIComponent).join('/');
  void fetch('/api/leader-contact/'+parts,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:ac.signal})
   .then(async r=>{
    if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');
    const v=await r.json();
    if(v?.organizationId!==org||v.siteId!==site||v.leaderId!==leader||
      (v.email!==null&&(typeof v.email!=='string'||v.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))))throw Error('unavailable');
    if(!ac.signal.aborted)setInfo({state:'ready',email:v.email});
   }).catch(()=>{if(!ac.signal.aborted)setInfo({state:'error'})});
  return()=>ac.abort();
 },[org,site,leader,attempt]);
 return <dl className="agency-profile-fields" aria-busy={info.state==='pending'}><div>
  <dt>{c.email}</dt><dd>{info.state==='ready'?(info.email??c.empty):info.state==='pending'?c.loading:<>{c.error}{' '}
   <button type="button" className="button button--outline button--small" onClick={()=>retry(n=>n+1)}>{t('timecards.refresh')}</button></>}</dd>
 </div></dl>;
}

const nameReadCopy={
 ru:{checking:'Загружаем имена работников…',unavailable:'Не удалось загрузить имена. Часы доступны.'},
 pl:{checking:'Wczytuję imiona i nazwiska…',unavailable:'Nie udało się wczytać nazwisk. Godziny są dostępne.'},
 uk:{checking:'Завантажуємо імена працівників…',unavailable:'Не вдалося завантажити імена. Години доступні.'},
 en:{checking:'Loading worker names…',unavailable:'Could not load worker names. Hours are available.'}
};
export function LeaderOverviewDrawer({org,member,leader,site,siteName,leaderName,direct,agencyNeeded,workerName,namesState,knownNames,onNamesRetry,onClose}:{org:string;member:string;leader:string;site:string;siteName:string;leaderName:string;direct:{workerId:string;leaderId:string;worksiteId:string}[];agencyNeeded:boolean;workerName:(id:string)=>string;namesState:string;knownNames:ReadonlySet<string>;onNamesRetry:()=>void;onClose:()=>void}){
 const {t,i18n}=useTranslation(),l=factoryDirectoryCopy(i18n.language);
 const lang=i18n.language.split('-')[0];
 const names=nameReadCopy[lang as keyof typeof nameReadCopy]??nameReadCopy.en;
 const displayName=(id:string)=>namesState==='ready'||knownNames.has(id)?workerName(id):'—';
 const copy=({ru:['Часы за месяц','В команде пока нет работников.','Не удалось загрузить часть данных.'],pl:['Godziny w miesiącu','W zespole nie ma jeszcze pracowników.','Nie udało się wczytać części danych.'],uk:['Години за місяць','У команді ще немає працівників.','Не вдалося завантажити частину даних.'],en:['Hours this month','There are no workers on this team yet.','Some data could not be loaded.']} as Record<string,string[]>)[i18n.language.split('-')[0]]??['Hours this month','There are no workers on this team yet.','Some data could not be loaded.'];
 const [month,M]=useState(()=>warsawTeamDay().slice(0,7)),[page,P]=useState(0),[tryAgain,R]=useState(0);
 const [loaded,D]=useState<{key:string;agency?:AgencyHours[];own?:OwnContext;error:boolean}>();
 const ownNeeded=direct.some(a=>a.leaderId===leader&&a.worksiteId===site),key=JSON.stringify([org,member,site,leader,ownNeeded,agencyNeeded,month,tryAgain]);
 useEffect(()=>{
  const a=new AbortController();
  const agency=agencyNeeded?readLeaderAgencyHours(org,member,site,leader,month,a.signal):Promise.resolve(undefined);
  const own=ownNeeded?ownStaffRequest(org,'context',{month},a.signal).then(v=>{
   const c=parseOwnContext(v,org,member,'factory_admin',month);if(!c)throw Error();return c;
  }):Promise.resolve(undefined);
  void Promise.allSettled([agency,own]).then(([a1,a2])=>{
   if(!a.signal.aborted)D({key,agency:a1.status==='fulfilled'?a1.value:undefined,own:a2.status==='fulfilled'?a2.value:undefined,error:a1.status==='rejected'||a2.status==='rejected'});
  });
  return()=>a.abort();
 },[key,org,member,site,leader,month,agencyNeeded,ownNeeded]);
 const ready=loaded?.key===key,rows=ready?leaderOverviewRows({factoryId:org,leaderId:leader,siteId:site,month,now:Date.now()},undefined,loaded.own,direct,displayName).concat((loaded.agency??[]).map(w=>({id:w.id,name:displayName(w.id),source:'agency' as const,company:w.agencyName,minutes:w.minutes}))).sort((a,b)=>a.name.localeCompare(b.name,i18n.language)):[];
 const last=Math.max(0,Math.ceil(rows.length/10)-1),current=Math.min(last,page);
 return <AgencyBookDrawer centered title={leaderName} closeLabel={t('common.close')} onClose={onClose}>
  <p>{siteName}</p>
  <LeaderContactDetails key={org+':'+site+':'+leader} org={org} site={site} leader={leader}/>
  <label className="field-label">{copy[0]}<input type="month" value={month} onChange={e=>{if(ownMonth(e.target.value)){M(e.target.value);P(0);}}}/></label>
  {!ready?<p role="status">{t('timecards.checking')}</p>:<>
   {loaded.error&&<p role="alert">{copy[2]} <button type="button" className="button button--outline" onClick={()=>R(n=>n+1)}>{t('timecards.refresh')}</button></p>}
   {rows.length>0&&rows.some(r=>!knownNames.has(r.id))&&namesState!=='ready'&&
    <p role="status">{namesState==='checking'?names.checking:names.unavailable}{' '}
     {namesState!=='checking'&&<button type="button" className="button button--outline" onClick={onNamesRetry}>{t('timecards.refresh')}</button>}</p>}
   {rows.length>0?<div className="monthly-worker-table-wrap">
    <table className="monthly-worker-table"><thead><tr><th scope="col">{l.people}</th><th scope="col">{l.agency}</th><th scope="col">{copy[0]}</th></tr></thead><tbody>
     {rows.slice(current*10,current*10+10).map(row=><tr key={row.source+':'+row.id}><th scope="row">{row.name}</th><td>{row.source==='own'?l.own:row.company}</td><td>{minutesLabel(row.minutes)}</td></tr>)}
    </tbody></table>
   </div>:!loaded.error&&<p>{copy[1]}</p>}
   {last>0&&<div className="form-actions"><button type="button" className="button button--outline" disabled={!current} onClick={()=>P(current-1)}>{l.previous}</button><span aria-live="polite">{current+1} / {last+1}</span><button type="button" className="button button--outline" disabled={current===last} onClick={()=>P(current+1)}>{l.next}</button></div>}
  </>}
 </AgencyBookDrawer>;
}
