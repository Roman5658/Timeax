import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {changed,teamCall,useTeam,type AbsenceRouting} from './team-workflow';
import {absenceRoutingCopy} from './absence-routing-copy';

export function AbsenceRoutingSettings({organizationId}:{organizationId:string}){
 const {t,i18n}=useTranslation(),c=absenceRoutingCopy(i18n.resolvedLanguage);
 const {value}=useTeam(organizationId),[draft,setDraft]=useState<AbsenceRouting>(),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const current=value?.absenceRouting;
 if(value?.role!=='agency_admin'||!current)return null;
 const mode=draft??current;
 return <section className="dashboard-panel">
  <h2>{c.title}</h2>
  <form className="auth-form" onSubmit={async e=>{
   e.preventDefault();if(busy||mode===current)return;setBusy(true);setNotice('');
   try{await teamCall(organizationId,'set-absence-routing',{mode});setNotice(c.saved);changed()}
   catch{setNotice(c.failed)}finally{setBusy(false)}
  }}>
   <label className="field-label">{c.settings}<select value={mode} disabled={busy} onChange={e=>{setDraft(e.target.value as AbsenceRouting);setNotice('')}}>
     <option value="leader">{c.leader}</option><option value="agency">{c.agency}</option>
   </select></label>
   {mode==='leader'&&<small>{c.fallback}</small>}
   <div><button className="button button--primary" disabled={busy||mode===current}>{t('team.save')}</button></div>
   {notice&&<p role="status">{notice}</p>}
  </form>
 </section>;
}
