import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {independenceCall} from './factory-independence';
import {warsawTeamDay} from './team-communication';
import {leaderTeamCopy} from './LeaderTeamPanel';
import {agencyTimecardsCopy} from './agency-timecards-copy';

const wording={
 pl:{title:'Zarejestruj pracownika',queued:'Zaproszeni pracownicy',how:'Przekaż pracownikowi link poniżej. Powinien zalogować się na wskazany adres i przyjąć zaproszenie.',copy:'Kopiuj link',done:'Skopiowano',confirm:'Wycofać to zaproszenie?',err:'Nie udało się zapisać. Sprawdź dane i spróbuj ponownie.',saved:'Zaproszenie gotowe.'},
 ru:{title:'Зарегистрировать работника',queued:'Приглашённые работники',how:'Передай работнику ссылку ниже. Он должен войти с указанной почтой и принять приглашение.',copy:'Копировать ссылку',done:'Скопировано',confirm:'Отозвать это приглашение?',err:'Не удалось сохранить. Проверь данные и попробуй ещё раз.',saved:'Приглашение готово.'},
 uk:{title:'Зареєструвати працівника',queued:'Запрошені працівники',how:'Передай працівнику посилання нижче. Він має увійти з указаною поштою і прийняти запрошення.',copy:'Копіювати посилання',done:'Скопійовано',confirm:'Відкликати це запрошення?',err:'Не вдалося зберегти. Перевір дані і спробуй ще раз.',saved:'Запрошення готове.'},
 en:{title:'Register a worker',queued:'Invited workers',how:'Share the link below. The worker signs in with the invited email address and accepts the invitation.',copy:'Copy link',done:'Copied',confirm:'Withdraw this invitation?',err:'Could not save. Check the details and try again.',saved:'Invitation ready.'}
};
type Site={id:string;name:string};
type Cursor={createdAt:string;id:string};
type Row=Cursor&{organizationId:string;worksiteId:string;worksiteName:string;firstName:string;lastName:string;emailMasked:string;startsAt:string;expiresAt:string;state:'pending'};
type Page={organizationId:string;items:Row[];next:Cursor|null};
const id=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const time=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
function pageOf(v:unknown,org:string){
 const p=v as Page;
 if(p?.organizationId!==org||!Array.isArray(p.items)||p.items.length>10||p.items.some(r=>!id(r?.id)||r.organizationId!==org||!id(r.worksiteId)||r.state!=='pending'||![r.worksiteName,r.firstName,r.lastName,r.emailMasked].every(v=>typeof v==='string')||![r.createdAt,r.startsAt,r.expiresAt].every(time)))throw Error();
 if(p.next!==null&&(!id(p.next?.id)||!time(p.next.createdAt)||p.items.length!==10||p.next.id!==p.items.at(-1)?.id||p.next.createdAt!==p.items.at(-1)?.createdAt))throw Error();
 return p;
}
export function FactoryNamedWorkerInvites({organizationId:org,sites,revision}:{organizationId:string;sites:Site[];revision:number}){
 const {t,i18n}=useTranslation(),lang=i18n.resolvedLanguage??'pl',c=wording[lang.split('-')[0] as keyof typeof wording]??wording.en,names=leaderTeamCopy(lang);
 const [data,P]=useState<Page>(),[history,H]=useState<Cursor[]>([]),[reload,R]=useState(0),[saving,B]=useState(false),[error,E]=useState(false),[done,D]=useState(false),[copy,C]=useState(false),[form,F]=useState<{worksiteId:string;day:string;firstName:string;lastName:string;email:string}>(),[revoke,V]=useState<Row>();
 const pending=useRef(false),verified=useRef(false);
 useEffect(()=>{
  const abort=new AbortController(),before=history.at(-1);
  void independenceCall('list-named-worker-invites',{organizationId:org,...(before?{before}:{})},abort.signal).then(result=>{
   const page=pageOf(result,org);if(!abort.signal.aborted){verified.current=true;P(page);}
  }).catch(()=>{if(!abort.signal.aborted){P(undefined);if(verified.current)E(true);}});
  return ()=>abort.abort();
 },[org,history,reload,revision]);
 if(!data&&!verified.current)return null; // Existing link invitations are still available.
 const run=async (action:()=>Promise<void>)=>{
  if(pending.current)return;pending.current=true;B(true);E(false);
  try{await action();H([]);R(x=>x+1);}catch{E(true);}
  finally{pending.current=false;B(false);}
 };
 const invite=(e:FormEvent)=>{
  e.preventDefault();if(!form||!sites.some(s=>s.id===form.worksiteId))return;
  void run(async()=>{
   const value=await independenceCall('invite-named-worker',{organizationId:org,worksiteId:form.worksiteId,startsAt:form.day+'T00:00:00.000Z',firstName:form.firstName.trim(),lastName:form.lastName.trim(),email:form.email.trim()}) as {id?:string;organizationId?:string;worksiteId?:string;expiresAt?:string;state?:string};
   if(!id(value.id)||value.organizationId!==org||value.worksiteId!==form.worksiteId||!time(value.expiresAt)||value.state!=='pending')throw Error();
   F(undefined);D(true);C(false);
  });
 };
 const url=location.origin+'/factory/team/join';
 return <section className="dashboard-panel" aria-label={c.title}>
  <h3>{c.queued}</h3>
  <button type="button" className="button button--primary" disabled={!data||!sites.length||saving} onClick={()=>{D(false);C(false);E(false);F({worksiteId:sites[0].id,day:warsawTeamDay(),firstName:'',lastName:'',email:''});}}>{c.title}</button>
  {!form&&!revoke&&error&&<p role="alert">{c.err} <button type="button" className="button button--outline" onClick={()=>{E(false);R(x=>x+1);}}>{t('timecards.refresh')}</button></p>}
  {done&&<div className="notice-box" role="status"><strong>{c.saved}</strong><p>{c.how}</p><input aria-label={c.copy} readOnly value={url} onFocus={e=>e.currentTarget.select()}/>
   <button type="button" className="button button--outline" onClick={()=>void navigator.clipboard?.writeText(url).then(()=>C(true),()=>C(false))}>{copy?c.done:c.copy}</button></div>}
  {data?.items.map(r=><div className="notice-box timecards-row" key={r.id}><div><strong>{r.firstName} {r.lastName}</strong><p>{r.worksiteName} · {r.emailMasked}</p></div><button type="button" className="button button--outline" disabled={saving} onClick={()=>{E(false);V(r);}}>{t('factoryIndependent.revokeWorker')}</button></div>)}
  <div className="form-actions">{history.length>0&&<button type="button" className="button button--outline" disabled={saving} onClick={()=>H(h=>h.slice(0,-1))}>{t('common.back')}</button>}{data?.next&&<button type="button" className="button button--outline" disabled={saving} onClick={()=>H(h=>data.next?[...h,data.next]:h)}>{agencyTimecardsCopy(lang).next}</button>}</div>
  {form&&<AgencyBookDrawer title={c.title} closeLabel={t('common.close')} busy={saving} onClose={()=>F(undefined)}><form className="auth-form" onSubmit={invite}>
   <label className="field-label">{names.site}<select required value={form.worksiteId} onChange={e=>F({...form,worksiteId:e.target.value})}>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <label className="field-label">{names.firstName}<input required maxLength={60} value={form.firstName} onChange={e=>F({...form,firstName:e.target.value})}/></label>
   <label className="field-label">{names.lastName}<input required maxLength={60} value={form.lastName} onChange={e=>F({...form,lastName:e.target.value})}/></label>
   <label className="field-label">E-mail<input required type="email" autoComplete="off" maxLength={254} value={form.email} onChange={e=>F({...form,email:e.target.value})}/></label>
   <label className="field-label">{t('factoryEnrollment.starts')}<input type="date" required value={form.day} onChange={e=>F({...form,day:e.target.value})}/></label>
   <button className="button button--primary" disabled={saving}>{c.title}</button>{error&&<p role="alert">{c.err}</p>}
  </form></AgencyBookDrawer>}
  {revoke&&<AgencyBookDrawer title={c.confirm} closeLabel={t('common.close')} busy={saving} onClose={()=>V(undefined)}><p>{revoke.firstName} {revoke.lastName}</p>
   <button type="button" className="button button--primary" disabled={saving} onClick={()=>void run(async()=>{
    const result=await independenceCall('revoke-named-worker-invite',{organizationId:org,invitationId:revoke.id}) as {organizationId?:string;id?:string;state?:string};
    if(result.organizationId!==org||result.id!==revoke.id||result.state!=='revoked')throw Error();V(undefined);
   })}>{t('factoryIndependent.revokeWorker')}</button>{error&&<p role="alert">{c.err}</p>}</AgencyBookDrawer>}
 </section>;
}
