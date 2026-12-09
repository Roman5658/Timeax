import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {factoryCall} from './factory-enrollment';
import {useMemberNames} from './MemberNames';
import type {WorkspaceAccess} from './workspace-access';

const labels={
 pl:{team:'Moja ekipa',waiting:'Pracownicy bez brygadzisty',claim:'Przyjmij do ekipy',folder:'Folder',newFolder:'Dodaj folder',unfiled:'Bez folderu',empty:'Nie ma pracowników w tej sekcji.',move:'Zapisz folder',remove:'Usuń z ekipy',removeConfirm:'Pracownik pozostanie na zakładzie. Czy odłączyć go od Twojej ekipy?',saved:'Zapisano.',conflict:'Ktoś zmienił ten wpis. Odświeżyliśmy listę.',unavailable:'Nie udało się wczytać lub zapisać ekipy.',pending:'Oczekuje na uruchomienie',expiry:'Ważne do',first:'Brygadzista rozpoczyna na stronie głównej: Logowanie brygadzisty → Pierwsze logowanie.',firstName:'Imię',lastName:'Nazwisko',leaderName:'Zmień imię i nazwisko',disable:'Wyłącz dostęp brygadzisty',disableHelp:'Pracownicy pozostaną na zakładzie, ale zostaną odłączeni od brygadzisty. Nie usuwa to ich godzin. Następca korzysta z własnego, zweryfikowanego konta.',moveTeam:'Przekaż ekipę',replacement:'Nowy brygadzista na tym zakładzie',transferConfirm:'Potwierdzam przekazanie ekipy.',transferHint:'Przekazanie przenosi pracowników i foldery oraz odbiera poprzedniemu brygadziście dostęp do tej lokalizacji. Historia zachowuje autorów.',peopleSearch:'Szukaj pracownika',moreRows:'Lista jest ograniczona do 1000 pozycji.'},
 en:{team:'My team',waiting:'Workers without a foreman',claim:'Accept into team',folder:'Folder',newFolder:'Add folder',unfiled:'No folder',empty:'There are no workers in this section.',move:'Save folder',remove:'Remove from team',removeConfirm:'This worker will remain at the factory. Remove them from your team?',saved:'Saved.',conflict:'Someone changed this item. We refreshed the list.',unavailable:'Could not load or save the team.',pending:'Awaiting activation',expiry:'Expires at',first:'On the homepage choose Foreman sign-in → First time here.',firstName:'First name',lastName:'Last name',leaderName:'Edit name',disable:'Disable foreman access',disableHelp:'Workers stay at the factory but leave this foreman’s team. Their hours are not deleted. A replacement must use their own verified account.',moveTeam:'Transfer team',replacement:'Replacement foreman at this site',transferConfirm:'I confirm the team transfer.',transferHint:'Transfer moves workers and folders and removes the previous foreman’s site access. Historical records keep their original authors.',peopleSearch:'Find a worker',moreRows:'This list shows up to 1,000 records.'},
 ru:{team:'Моя команда',waiting:'Работники без бригадира',claim:'Принять в команду',folder:'Папка',newFolder:'Создать папку',unfiled:'Без папки',empty:'В этом списке пока нет работников.',move:'Сохранить папку',remove:'Убрать из команды',removeConfirm:'Работник останется на производстве. Убрать его из твоей команды?',saved:'Сохранено.',conflict:'Запись уже изменилась. Список обновлён.',unavailable:'Не удалось загрузить или сохранить команду.',pending:'Ожидает активации',expiry:'Действует до',first:'На главной бригадир выбирает «Вход для бригадира» → «Первый вход».',firstName:'Имя',lastName:'Фамилия',leaderName:'Изменить имя и фамилию',disable:'Отключить доступ бригадира',disableHelp:'Работники останутся на производстве без привязки к бригадиру. Их часы не удалятся. Новый бригадир входит со своего подтверждённого аккаунта.',moveTeam:'Передать команду',replacement:'Новый бригадир на этой площадке',transferConfirm:'Подтверждаю передачу команды.',transferHint:'Работники и папки перейдут новому бригадиру. Прежний потеряет доступ к этой площадке, а у записей останутся прежние авторы.',peopleSearch:'Найти работника',moreRows:'В списке показано не более 1000 записей.'},
 uk:{team:'Моя команда',waiting:'Працівники без бригадира',claim:'Прийняти в команду',folder:'Папка',newFolder:'Створити папку',unfiled:'Без папки',empty:'У цьому списку поки немає працівників.',move:'Зберегти папку',remove:'Прибрати з команди',removeConfirm:'Працівник залишиться на виробництві. Прибрати його з твоєї команди?',saved:'Збережено.',conflict:'Запис уже змінився. Список оновлено.',unavailable:'Не вдалося завантажити або зберегти команду.',pending:'Очікує активації',expiry:'Діє до',first:'На головній бригадир обирає «Вхід для бригадира» → «Перший вхід».',firstName:'Ім’я',lastName:'Прізвище',leaderName:'Змінити ім’я та прізвище',disable:'Вимкнути доступ бригадира',disableHelp:'Працівники залишаться на виробництві без прив’язки до бригадира. Їхні години не буде видалено. Новий бригадир входить зі свого підтвердженого акаунта.',moveTeam:'Передати команду',replacement:'Новий бригадир на цьому майданчику',transferConfirm:'Підтверджую передачу команди.',transferHint:'Працівники й папки перейдуть новому бригадиру. Попередній втратить доступ до цього майданчика, а записи збережуть своїх авторів.',peopleSearch:'Знайти працівника',moreRows:'У списку показано не більше 1000 записів.'},
};
export const leaderTeamCopy=(l:string)=>labels[l.split('-')[0] as keyof typeof labels]??labels.pl;
type LeaderName={membershipId:string;firstName:string;lastName:string};
type PendingLeader={id:string;worksiteId:string;expiresAt:string};
type LeaderRosterAdmin={organizationId:string;membershipId:string;names:LeaderName[];pending:PendingLeader[]};
type WorkerRow={membershipId:string;organizationName:string;accepted:boolean;folderId:string|null};
type LeaderRoster={organizationId:string;membershipId:string;worksiteId:string;name:string|null;folders:{id:string;name:string}[];workers:WorkerRow[]};
const id=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const str=(s:unknown,max:number):s is string=>typeof s==='string'&&s.length>0&&s.length<=max&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(s);
function parseAdmin(v:unknown,org:string,actor:string):LeaderRosterAdmin{
 const c=v as LeaderRosterAdmin;
 if(c?.organizationId!==org||c.membershipId!==actor||!Array.isArray(c.names)||!Array.isArray(c.pending)||
  c.names.some(n=>!id(n?.membershipId)||!str(n.firstName,60)||!str(n.lastName,60))||
  c.pending.some(p=>!id(p?.id)||!id(p.worksiteId)||typeof p.expiresAt!=='string'||!Number.isFinite(Date.parse(p.expiresAt))))throw Error('unavailable');
 return c;
}
function parseRoster(v:unknown,org:string,actor:string,site:string):LeaderRoster{
 const c=v as LeaderRoster;
 if(c?.organizationId!==org||c.membershipId!==actor||c.worksiteId!==site||c.name!==null&&!str(c.name,121)||
  !Array.isArray(c.folders)||c.folders.length>100||c.folders.some(f=>!id(f?.id)||!str(f.name,80))||
  !Array.isArray(c.workers)||c.workers.length>1001||c.workers.some(w=>!id(w?.membershipId)||typeof w.organizationName!=='string'||typeof w.accepted!=='boolean'||w.folderId!==null&&(!w.accepted||!c.folders.some(f=>f.id===w.folderId))))throw Error('unavailable');
 return c;
}
export function useLeaderTeamAdmin(organizationId:string,membershipId:string,enabled:boolean,revision:number){
 const [state,setState]=useState<{value?:LeaderRosterAdmin;error?:true}>({});
 useEffect(()=>{
  if(!enabled)return;
  const abort=new AbortController();
  void factoryCall('leader-team-admin',{organizationId},abort.signal).then(v=>parseAdmin(v,organizationId,membershipId))
   .then(value=>{if(!abort.signal.aborted)setState({value})})
   .catch(()=>{if(!abort.signal.aborted)setState({error:true})});
  return()=>abort.abort();
 },[organizationId,membershipId,enabled,revision]);
 return state.value?.membershipId===membershipId&&state.value.organizationId===organizationId?state:state.error?state:{};
}
export function LeaderNameForm({current,busy,onSave}:{current?:LeaderName;busy:boolean;onSave:(firstName:string,lastName:string)=>void}){
 const {t,i18n}=useTranslation(),c=leaderTeamCopy(i18n.language);
 const [first,F]=useState(current?.firstName??''),[last,L]=useState(current?.lastName??'');
 return <form className="auth-form" onSubmit={e=>{e.preventDefault();if(str(first.trim(),60)&&str(last.trim(),60))onSave(first.trim(),last.trim())}}>
  <label className="field-label">{c.firstName}<input autoComplete="off" maxLength={60} required disabled={busy} value={first} onChange={e=>F(e.target.value)}/></label>
  <label className="field-label">{c.lastName}<input autoComplete="off" maxLength={60} required disabled={busy} value={last} onChange={e=>L(e.target.value)}/></label>
  <button className="button button--primary" disabled={busy||!str(first.trim(),60)||!str(last.trim(),60)}>{t('common.save')}</button>
 </form>;
}
export function LeaderTransferForm({choices,busy,onSave}:{choices:{id:string;name:string}[];busy:boolean;onSave:(replacementId:string)=>void}){
 const {t,i18n}=useTranslation(),c=leaderTeamCopy(i18n.language);
 const [replacement,R]=useState(''),[confirmed,C]=useState(false),valid=choices.some(p=>p.id===replacement)&&confirmed;
 return <form className="auth-form" onSubmit={e=>{e.preventDefault();if(valid)onSave(replacement)}}>
  <p>{c.transferHint}</p>
  <label className="field-label">{c.replacement}<select value={replacement} required disabled={busy} onChange={e=>{R(e.target.value);C(false)}}><option value="">{t('factoryEnrollment.select')}</option>{choices.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  <label className="timecards-check"><input type="checkbox" checked={confirmed} disabled={busy||!replacement} required onChange={e=>C(e.target.checked)}/>{c.transferConfirm}</label>
  <button className="button button--primary" disabled={busy||!valid}>{c.moveTeam}</button>
 </form>;
}
export function LeaderTeamPanel({access}:{access:WorkspaceAccess}){
 const {t,i18n}=useTranslation(),c=leaderTeamCopy(i18n.language),org=access.organization.id,member=access.membership.id;
 const [requested,R]=useState(''),site=access.worksites.find(w=>w.id===requested)?.id??access.worksites[0]?.id??'';
 const [revision,Q]=useState(0),[result,V]=useState<{key:string;value?:LeaderRoster;error?:true}>({key:''}),[folderName,N]=useState(''),[search,S]=useState(''),[chosen,C]=useState<Record<string,string>>({});
 const [busy,B]=useState(false),[notice,E]=useState<{text:string;error?:true}>(),pending=useRef(false);
 const {label}=useMemberNames(org,revision);
 const key=member+':'+site+':'+revision,scoped=result.key===key?result:undefined,value=scoped?.value;
 useEffect(()=>{
  if(!site)return;
  const abort=new AbortController();
  void factoryCall('leader-team-roster',{organizationId:org,worksiteId:site},abort.signal).then(v=>parseRoster(v,org,member,site))
   .then(value=>{if(!abort.signal.aborted)V({key,value})}).catch(()=>{if(!abort.signal.aborted)V({key,error:true})});
  return()=>abort.abort();
 },[org,member,site,key]);
 useEffect(()=>{
  const refresh=()=>{if(!pending.current&&document.visibilityState==='visible')Q(n=>n+1)};
  window.addEventListener('focus',refresh);
  return()=>window.removeEventListener('focus',refresh);
 },[]);
 async function act(action:'leader-team-folder'|'leader-team-claim'|'leader-team-remove',input:object){
  if(!value||pending.current)return;
  pending.current=true;B(true);E(undefined);
  try{
   const r=await factoryCall(action,{organizationId:org,worksiteId:site,...input}) as {state?:string};
   if(r?.state!==({ 'leader-team-folder':'created','leader-team-claim':'accepted','leader-team-remove':'removed'} as const)[action])throw Error('unavailable');
   if(action==='leader-team-folder')N('');
   E({text:c.saved});C({});Q(n=>n+1);
  }catch(e){const conflict=e instanceof Error&&e.message==='conflict';E({text:conflict?c.conflict:c.unavailable,error:true});if(conflict){C({});Q(n=>n+1)}}
  finally{pending.current=false;B(false)}
 }
 if(!site)return <p role="status">{t('workspaceRead.empty')}</p>;
 const rows=(value?.workers??[]).slice(0,1000).filter(w=>!search.trim()||[label(w.membershipId),w.organizationName].some(s=>s.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())));
 const display=(w:WorkerRow)=>{
  const folder=chosen[w.membershipId]??w.folderId??'';
  return <article className="notice-box timecards-row" key={w.membershipId}>
   <div><strong>{label(w.membershipId)}</strong><p>{w.organizationName}</p></div>
   <div className="form-actions"><label className="field-label">{c.folder}
    <select value={folder} disabled={busy} onChange={e=>C({...chosen,[w.membershipId]:e.target.value})}>
     <option value="">{c.unfiled}</option>{value?.folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
    </select></label>
    <button type="button" className={'button '+(w.accepted?'button--outline':'button--primary')} disabled={busy||w.accepted&&folder===(w.folderId??'')}
     onClick={()=>void act('leader-team-claim',{workerId:w.membershipId,folderId:folder||null})}>{w.accepted?c.move:c.claim}</button>
    {w.accepted&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>{if(window.confirm(c.removeConfirm))void act('leader-team-remove',{workerId:w.membershipId})}}>{c.remove}</button>}
   </div>
  </article>;
 };
 const accepted=rows.filter(w=>w.accepted),unclaimed=rows.filter(w=>!w.accepted);
 return <section className="workflow-stack dashboard-panel" aria-busy={busy}>
  <header className="panel-heading"><h3>{c.team}{value?.name?' · '+value.name:''}</h3></header>
  {access.worksites.length>1&&<label className="field-label">{t('connectedFactory.factory')}<select value={site} disabled={busy} onChange={e=>{R(e.target.value);C({});S('');E(undefined)}}>{access.worksites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
  {!value?(scoped?.error?<p role="alert">{c.unavailable} <button type="button" className="button button--outline" onClick={()=>Q(n=>n+1)}>{t('timecards.refresh')}</button></p>:<p role="status">{t('timecards.checking')}</p>):<>
   <form className="form-actions" onSubmit={e=>{e.preventDefault();if(str(folderName.trim(),80))void act('leader-team-folder',{name:folderName.trim()})}}>
    <label className="field-label">{c.newFolder}<input value={folderName} required maxLength={80} onChange={e=>N(e.target.value)} disabled={busy}/></label>
    <button className="button button--outline" disabled={busy||!str(folderName.trim(),80)}>{c.newFolder}</button>
   </form>
   <label className="field-label">{c.peopleSearch}<input type="search" value={search} onChange={e=>S(e.target.value)}/></label>
   {accepted.filter(w=>!w.folderId).map(display)}
   {value.folders.map(f=><section key={f.id} className="workflow-stack"><h4>{f.name}</h4>{accepted.filter(w=>w.folderId===f.id).map(display)}</section>)}
   {!accepted.length&&<p>{c.empty}</p>}
   <h3>{c.waiting}</h3>{unclaimed.length?unclaimed.map(display):<p>{c.empty}</p>}
   {value.workers.length>1000&&<p role="status">{c.moreRows}</p>}
   <nav className="form-actions"><Link className="button button--outline" to={'/workspace/'+org+'/factory-timecards'}>{t('factoryHours.title')}</Link><Link className="button button--outline" to={'/workspace/'+org+'/schedule'}>{t('workflow.schedule.title')}</Link></nav>
  </>}
  {notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
 </section>;
}
