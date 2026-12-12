import {lazy,Suspense,useEffect,useId,useMemo,useRef,useState} from 'react';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ForemanAttendanceLink} from './ForemanAttendanceDialog';
import {factoryCall} from './factory-enrollment';
import {useMemberNames} from './MemberNames';
import type {FactoryHoursContext} from './factory-timecards';
import type {WorkspaceAccess} from './workspace-access';
import {rosterPage,visibleLeaderTeam,type LeaderTeamWorker} from './leader-team-view';
import {foremanReviewPath,foremanReviewQueue} from './foreman-review-queue';
import './leader-team.css';

const WorkerHours=lazy(()=>import('./FactoryTimecardsPage').then(m=>({default:m.FactoryTimecardsPanel})));
const labels={
 pl:{team:'Moja ekipa',waiting:'Pracownicy bez brygadzisty',claim:'Przyjmij do ekipy',folder:'Folder',newFolder:'Dodaj folder',unfiled:'Bez folderu',empty:'Nie ma pracowników w tej sekcji.',move:'Zapisz folder',remove:'Usuń z ekipy',removeConfirm:'Pracownik pozostanie na zakładzie. Czy odłączyć go od Twojej ekipy?',saved:'Zapisano.',conflict:'Ktoś zmienił ten wpis. Odświeżyliśmy listę.',unavailable:'Nie udało się wczytać lub zapisać ekipy.',pending:'Oczekuje na uruchomienie',expiry:'Ważne do',first:'Brygadzista rozpoczyna na stronie głównej: Logowanie brygadzisty → Pierwsze logowanie.',firstName:'Imię',lastName:'Nazwisko',leaderName:'Zmień imię i nazwisko',disable:'Wyłącz dostęp brygadzisty',disableHelp:'Pracownicy pozostaną na zakładzie, ale zostaną odłączeni od brygadzisty. Nie usuwa to ich godzin. Następca korzysta z własnego, zweryfikowanego konta.',moveTeam:'Przekaż ekipę',replacement:'Nowy brygadzista na tym zakładzie',transferConfirm:'Potwierdzam przekazanie ekipy.',transferHint:'Przekazanie przenosi pracowników i foldery oraz odbiera poprzedniemu brygadziście dostęp do tej lokalizacji. Historia zachowuje autorów.',peopleSearch:'Szukaj pracownika',moreRows:'Lista jest ograniczona do 1000 pozycji.'},
 en:{team:'My team',waiting:'Workers without a foreman',claim:'Accept into team',folder:'Folder',newFolder:'Add folder',unfiled:'No folder',empty:'There are no workers in this section.',move:'Save folder',remove:'Remove from team',removeConfirm:'This worker will remain at the factory. Remove them from your team?',saved:'Saved.',conflict:'Someone changed this item. We refreshed the list.',unavailable:'Could not load or save the team.',pending:'Awaiting activation',expiry:'Expires at',first:'On the homepage choose Foreman sign-in → First time here.',firstName:'First name',lastName:'Last name',leaderName:'Edit name',disable:'Disable foreman access',disableHelp:'Workers stay at the factory but leave this foreman’s team. Their hours are not deleted. A replacement must use their own verified account.',moveTeam:'Transfer team',replacement:'Replacement foreman at this site',transferConfirm:'I confirm the team transfer.',transferHint:'Transfer moves workers and folders and removes the previous foreman’s site access. Historical records keep their original authors.',peopleSearch:'Find a worker',moreRows:'This list shows up to 1,000 records.'},
 ru:{team:'Моя команда',waiting:'Работники без руководителя',claim:'Принять в команду',folder:'Папка',newFolder:'Создать папку',unfiled:'Без папки',empty:'В этом списке пока нет работников.',move:'Сохранить папку',remove:'Убрать из команды',removeConfirm:'Работник останется на производстве. Убрать его из твоей команды?',saved:'Сохранено.',conflict:'Запись уже изменилась. Список обновлён.',unavailable:'Не удалось загрузить или сохранить команду.',pending:'Ожидает активации',expiry:'Действует до',first:'На главной руководитель выбирает «Вход для руководителя» → «Первый вход».',firstName:'Имя',lastName:'Фамилия',leaderName:'Изменить имя и фамилию',disable:'Отключить доступ руководителя',disableHelp:'Работники останутся на производстве без привязки к руководителю. Их часы не удалятся. Новый руководитель входит со своего подтверждённого аккаунта.',moveTeam:'Передать команду',replacement:'Новый руководитель на этой площадке',transferConfirm:'Подтверждаю передачу команды.',transferHint:'Работники и папки перейдут новому руководителю. Прежний потеряет доступ к этой площадке, а у записей останутся прежние авторы.',peopleSearch:'Найти работника',moreRows:'В списке показано не более 1000 записей.'},
 uk:{team:'Моя команда',waiting:'Працівники без керівника',claim:'Прийняти в команду',folder:'Папка',newFolder:'Створити папку',unfiled:'Без папки',empty:'У цьому списку поки немає працівників.',move:'Зберегти папку',remove:'Прибрати з команди',removeConfirm:'Працівник залишиться на виробництві. Прибрати його з твоєї команди?',saved:'Збережено.',conflict:'Запис уже змінився. Список оновлено.',unavailable:'Не вдалося завантажити або зберегти команду.',pending:'Очікує активації',expiry:'Діє до',first:'На головній керівник обирає «Вхід для керівника» → «Перший вхід».',firstName:'Ім’я',lastName:'Прізвище',leaderName:'Змінити ім’я та прізвище',disable:'Вимкнути доступ керівника',disableHelp:'Працівники залишаться на виробництві без прив’язки до керівника. Їхні години не буде видалено. Новий керівник входить зі свого підтвердженого акаунта.',moveTeam:'Передати команду',replacement:'Новий керівник на цьому майданчику',transferConfirm:'Підтверджую передачу команди.',transferHint:'Працівники й папки перейдуть новому керівнику. Попередній втратить доступ до цього майданчика, а записи збережуть своїх авторів.',peopleSearch:'Знайти працівника',moreRows:'У списку показано не більше 1000 записів.'},
};
const flowCopy={
 pl:{site:'Lokalizacja',nameMissing:'Bez imienia i nazwiska',addName:'Wpisz imię i nazwisko',displayNameOnly:'Zmienia tylko nazwę wyświetlaną. Aby zmienić osobę, przekaż ekipę jej zweryfikowanemu kontu.',chooseReplacement:'Najpierw dodaj i aktywuj nowego brygadzistę w tej samej lokalizacji. Następnie wybierz „Przekaż ekipę” przy poprzednim brygadziście.',accessScope:'Ekipy widzą tylko swoich pracowników. Osoby bez brygadzisty można przyjąć do ekipy bez folderu lub od razu wybrać folder.',folderName:'Nazwa folderu',claimPlain:'Przyjmij bez folderu',claimFolder:'Przyjmij do folderu',moveFolder:'Przenieś do folderu',chooseFolder:'Folder dla',ownEmpty:'Przyjmij pierwszą osobę z listy poniżej. Folder nie jest obowiązkowy.',waitingEmpty:'W tej lokalizacji nie ma pracowników do przyjęcia.',searchEmpty:'Brak wyników dla tego wyszukiwania.',removeSite:'Odłącz od tej lokalizacji',adminHint:'Dostęp do zespołu jest widoczny po pierwszym logowaniu brygadzisty.',freshError:'Nie udało się odświeżyć listy. Spróbuj ponownie.',refreshing:'Odświeżanie…'},
 en:{site:'Worksite',nameMissing:'Name not set',addName:'Set first and last name',displayNameOnly:'This changes only the display name. To replace the foreman, transfer the team to the new person’s verified account.',chooseReplacement:'First add and activate the new foreman at the same worksite, then choose “Transfer team” next to the previous foreman.',accessScope:'Foremen manage only their own workers. Workers without a foreman can be accepted with or without a folder.',folderName:'Folder name',claimPlain:'Accept without a folder',claimFolder:'Accept into folder',moveFolder:'Move to folder',chooseFolder:'Folder for',ownEmpty:'Accept your first worker from the list below. A folder is optional.',waitingEmpty:'There are no workers to accept at this worksite.',searchEmpty:'No results match this search.',removeSite:'Remove from this worksite',adminHint:'The foreman appears in the team after their first sign-in.',freshError:'Could not refresh the list. Try again.',refreshing:'Refreshing…'},
 ru:{site:'Площадка',nameMissing:'Имя и фамилия не указаны',addName:'Указать имя и фамилию',displayNameOnly:'Меняется только имя на экране. Если меняется человек, передай команду его собственному подтверждённому аккаунту.',chooseReplacement:'Чтобы сменить руководителя, сначала активируйте доступ нового руководителя к этой площадке. Затем нажмите «Передать команду» у прежнего руководителя.',accessScope:'Руководитель ведёт только свою команду. Работника без руководителя можно принять просто в команду или сразу в папку.',folderName:'Название папки',claimPlain:'Принять без папки',claimFolder:'Принять в папку',moveFolder:'Переместить в папку',chooseFolder:'Папка для',ownEmpty:'Прими первого работника из списка ниже. Папка не обязательна.',waitingEmpty:'На этой площадке нет работников, которых нужно принять.',searchEmpty:'По этому запросу ничего не найдено.',removeSite:'Снять с этой площадки',adminHint:'Руководитель появится в списке после первого входа.',freshError:'Не удалось обновить список. Попробуй ещё раз.',refreshing:'Обновляем список…'},
 uk:{site:'Майданчик',nameMissing:'Ім’я та прізвище не вказані',addName:'Вказати ім’я та прізвище',displayNameOnly:'Змінюється лише ім’я на екрані. Якщо змінюється людина, передай команду її власному підтвердженому акаунту.',chooseReplacement:'Щоб змінити керівника, спочатку активуйте доступ нового керівника до цього майданчика. Потім натисніть «Передати команду» біля попереднього керівника.',accessScope:'Керівник веде лише свою команду. Працівника без керівника можна прийняти просто в команду або одразу в папку.',folderName:'Назва папки',claimPlain:'Прийняти без папки',claimFolder:'Прийняти в папку',moveFolder:'Перемістити до папки',chooseFolder:'Папка для',ownEmpty:'Прийми першого працівника зі списку нижче. Папка необов’язкова.',waitingEmpty:'На цьому майданчику немає працівників, яких потрібно прийняти.',searchEmpty:'За цим запитом нічого не знайдено.',removeSite:'Зняти з цього майданчика',adminHint:'Керівник з’явиться в списку після першого входу.',freshError:'Не вдалося оновити список. Спробуй ще раз.',refreshing:'Оновлюємо список…'},
};

const pageCopy=(language:string)=>(({pl:['Wstecz','Strona','Dalej'],en:['Previous','Page','Next'],ru:['Назад','Страница','Дальше'],uk:['Назад','Сторінка','Далі']} as Record<string,string[]>)[language.split('-')[0]]??['Wstecz','Strona','Dalej']);
export const leaderTeamCopy=(l:string)=>{const k=l.split('-')[0] as keyof typeof labels;return {...(labels[k]??labels.pl),...(flowCopy[k]??flowCopy.pl)};};
type LeaderName={membershipId:string;firstName:string;lastName:string};
type PendingLeader={id:string;worksiteId:string;expiresAt:string;workerScope?:'own'|'agency'};
type LeaderRosterAdmin={organizationId:string;membershipId:string;names:LeaderName[];pending:PendingLeader[];leaderScopes?:Record<string,'own'|'agency'>;canAssignOwnStaff?:boolean;canAssignOwnTimesheets?:boolean;ownStaffTeamAssignments?:{workerId:string;leaderId:string;worksiteId:string;folderId:string|null}[]};
type LeaderRoster={organizationId:string;membershipId:string;worksiteId:string;name:string|null;folders:{id:string;name:string}[];workers:LeaderTeamWorker[];pageAfter?:string|null;next?:string|null};
const id=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const str=(s:unknown,max:number):s is string=>typeof s==='string'&&s.length>0&&s.length<=max&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(s);
function parseAdmin(v:unknown,org:string,actor:string):LeaderRosterAdmin{
 const c=v as LeaderRosterAdmin;
 if(c?.organizationId!==org||c.membershipId!==actor||!Array.isArray(c.names)||!Array.isArray(c.pending)||
  c.leaderScopes!==undefined&&(!c.leaderScopes||typeof c.leaderScopes!=='object'||Array.isArray(c.leaderScopes)||Object.entries(c.leaderScopes).some(([key,scope])=>!id(key)||!['own','agency'].includes(scope)))||
  c.canAssignOwnTimesheets!==undefined&&typeof c.canAssignOwnTimesheets!=='boolean'||
  c.ownStaffTeamAssignments!==undefined&&(!Array.isArray(c.ownStaffTeamAssignments)||c.ownStaffTeamAssignments.some(a=>!id(a?.workerId)||!id(a.leaderId)||!id(a.worksiteId)||a.folderId!==null&&!id(a.folderId)))||
  c.names.some(n=>!id(n?.membershipId)||!str(n.firstName,60)||!str(n.lastName,60))||
  c.pending.some(p=>!id(p?.id)||!id(p.worksiteId)||typeof p.expiresAt!=='string'||!Number.isFinite(Date.parse(p.expiresAt))))throw Error('unavailable');
 return c;
}
function parseRoster(v:unknown,org:string,actor:string,site:string,after:string|null):LeaderRoster{
 const c=v as LeaderRoster;
 if(c?.organizationId!==org||c.membershipId!==actor||c.worksiteId!==site||c.name!==null&&!str(c.name,121)||
  !Array.isArray(c.folders)||c.folders.length>100||c.folders.some(f=>!id(f?.id)||!str(f.name,80))||
  !Array.isArray(c.workers)||c.workers.length>1001||c.workers.some(w=>!id(w?.membershipId)||typeof w.organizationName!=='string'||typeof w.accepted!=='boolean'||w.folderId!==null&&(!w.accepted||!c.folders.some(f=>f.id===w.folderId))))throw Error('unavailable');
 const next=c.next;
 if(c.pageAfter!==undefined&&(c.pageAfter!==after||!(next===null||id(next)&&!!next&&(!after||next>after))
   ||c.workers.length>100||c.workers.some((w,i)=>((i?c.workers[i-1].membershipId:after)??'')>=w.membershipId||!!next&&w.membershipId>next)))throw Error('unavailable');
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
  <p className="muted-copy">{c.displayNameOnly}</p>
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
export function LeaderTeamPanel({access,hours,initialSiteId,dashboard=false}:{access:WorkspaceAccess;hours?:FactoryHoursContext;initialSiteId?:string;dashboard?:boolean}){
 const {t,i18n}=useTranslation(),c=leaderTeamCopy(i18n.language),org=access.organization.id,member=access.membership.id;
 const [requested,R]=useState(initialSiteId??''),site=access.worksites.find(w=>w.id===requested)?.id??access.worksites[0]?.id??'';
 const [revision,Q]=useState(0),[result,V]=useState<{scope:string;revision:number;value?:LeaderRoster;error?:true}>({scope:'',revision:-1});
 const [folderName,N]=useState(''),[folderEditor,F]=useState(false),[search,S]=useState(''),[chosen,C]=useState<Record<string,string>>({});
 const [removeId,D]=useState<string>(),[folderState,setFolderState]=useState<Record<string,boolean>>({}),sectionId=useId();
 const [openedWorker,setOpenedWorker]=useState<{siteId:string;memberId:string}>();
 const [busy,B]=useState(false),[notice,E]=useState<{text:string;error?:true}>(),pending=useRef(false);
 const {label,context:names}=useMemberNames(org,revision);
 const [term,T]=useState(''),[pages,P]=useState<(string|null)[]>([null]);
 const after=pages[pages.length-1];
 const rosterScope=org+':'+member+':'+site;
 const scope=JSON.stringify([rosterScope,term,after]),scoped=result.scope===scope?result:undefined,value=scoped?.value,fresh=scoped?.revision===revision;
 const matching=useMemo(()=>{
  const q=term.toLocaleLowerCase();
  return q?(names?.workers??[]).filter(w=>[w.name,w.reference].some(v=>v?.toLocaleLowerCase().includes(q))).map(w=>w.membershipId):[];
 },[term,names]);
 const request=useMemo(()=>rosterPage(term,after,matching),[term,after,matching]);
 useEffect(()=>{const timer=setTimeout(()=>{T(search.trim().slice(0,80));P([null]);},280);return()=>clearTimeout(timer)},[search]);
 const controlsBusy=busy||!fresh;
 useEffect(()=>{
  if(!site)return;
  const abort=new AbortController();
  void factoryCall('leader-team-roster',{organizationId:org,worksiteId:site,rosterPage:request},abort.signal).then(v=>parseRoster(v,org,member,site,after))
   .then(value=>{if(!abort.signal.aborted)V({scope,revision,value})}).catch(()=>{if(!abort.signal.aborted)V({scope,revision,error:true})});
  return()=>abort.abort();
 },[org,member,site,scope,revision,request,after]);
 useEffect(()=>{
  const refresh=()=>{if(!pending.current&&document.visibilityState==='visible')Q(n=>n+1)};
  window.addEventListener('focus',refresh);
  return()=>window.removeEventListener('focus',refresh);
 },[]);
 async function act(action:'leader-team-folder'|'leader-team-claim'|'leader-team-remove',input:object){
  if(!value||!fresh||pending.current)return;
  pending.current=true;B(true);E(undefined);
  try{
   const r=await factoryCall(action,{organizationId:org,worksiteId:site,...input}) as {state?:string};
   if(r?.state!==({ 'leader-team-folder':'created','leader-team-claim':'accepted','leader-team-remove':'removed'} as const)[action])throw Error('unavailable');
   if(action==='leader-team-folder'){N('');F(false)}
   E({text:c.saved});C({});D(undefined);Q(n=>n+1);
  }catch(e){const conflict=e instanceof Error&&e.message==='conflict';E({text:conflict?c.conflict:c.unavailable,error:true});if(conflict){C({});D(undefined);Q(n=>n+1)}}
  finally{pending.current=false;B(false)}
 }
 if(!site)return <p role="status">{t('workspaceRead.empty')}</p>;
 const team=visibleLeaderTeam(value?.folders??[],value?.pageAfter!==undefined?value.workers:(value?.workers??[]).slice(0,1000),value?.pageAfter!==undefined?'':term,label);
 const scopedHours=hours?.organizationId===org&&hours.membershipId===member&&hours.role==='team_leader'?hours:undefined;
 const pendingByWorker=new Map<string,string[]>();
 for(const row of foremanReviewQueue(scopedHours,org,member)){
  if(row.shift.worksite_id!==site)continue;
  const key=row.shift.membership_id,list=pendingByWorker.get(key);
  if(list)list.push(row.shift.id);else pendingByWorker.set(key,[row.shift.id]);
 }
 const workerCard=openedWorker?.siteId===site&&value?.workers.find(w=>w.accepted&&w.membershipId===openedWorker?.memberId);
 const siteLabel=access.worksites.find(w=>w.id===site)?.name;
 const sheet='/workspace/'+org+'/timesheets?'+new URLSearchParams({site});
 const selectedSite=scopedHours?.sites.find(w=>w.id===site),siteWorkers=scopedHours?.assignments.filter(a=>a.worksiteId===site)??[];
 const manual=selectedSite?.mode==='attendance'&&siteWorkers.some(a=>a.nfc!==true);
 const canConfigure=!!selectedSite&&(!siteWorkers.length||siteWorkers.some(a=>a.nfc!==true));
 const entry='/workspace/'+org+'/factory-timecards?'+new URLSearchParams({site});
 const attendance=entry+'&view=attendance#factory-attendance';
 const siteSettings=({pl:'Ustawienia ewidencji',en:'Timekeeping settings',ru:'Настройки учёта',uk:'Налаштування обліку'} as Record<string,string>)[i18n.language.split('-')[0]]??'Ustawienia ewidencji';
 const manage=({pl:'Zarządzaj',en:'Manage',ru:'Действия',uk:'Дії'} as Record<string,string>)[i18n.language.split('-')[0]]??'Zarządzaj';
 const display=(w:LeaderTeamWorker)=>{
  const folder=chosen[w.membershipId]??w.folderId??'',person=label(w.membershipId),hasFolders=!!value?.folders.length;
  const changed=folder!==(w.folderId??''),review=pendingByWorker.get(w.membershipId)??[],count=review.length;
  const open=()=>setOpenedWorker({siteId:site,memberId:w.membershipId});
  const actions=<div className="form-actions leader-team__worker-actions">
    {hasFolders&&<label className="field-label">{w.accepted?c.moveFolder:c.folder}
     <select aria-label={c.chooseFolder+' '+person} value={folder} disabled={controlsBusy} onChange={e=>C({...chosen,[w.membershipId]:e.target.value})}>
      <option value="">{c.unfiled}</option>{value?.folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
     </select>
    </label>}
    {(!w.accepted||changed)&&<button type="button" className={'button '+(w.accepted?'button--outline':'button--primary')} disabled={controlsBusy}
     aria-label={(w.accepted?c.move:folder?c.claimFolder:c.claimPlain)+' · '+person}
     onClick={()=>void act('leader-team-claim',{workerId:w.membershipId,folderId:folder||null})}>{w.accepted?c.move:folder?c.claimFolder:c.claimPlain}</button>}
    {w.accepted&&<button type="button" className="button button--outline" disabled={controlsBusy} aria-label={c.remove+' · '+person} onClick={()=>D(w.membershipId)}>{c.remove}</button>}
   </div>;
  return <article className="notice-box timecards-row leader-team__worker" key={w.membershipId}>
   <div>{w.accepted?<button type="button" className="leader-team__worker-link" aria-haspopup="dialog" disabled={controlsBusy} onClick={open}>{person}</button>:<strong>{person}</strong>}<p>{w.organizationName}</p>{w.accepted&&count>0&&<Link className="button button--outline button--small" to={foremanReviewPath(org)+'#factory-review-'+review[0]}>{t('nav.foremanReview')} · {count}</Link>}</div>
   {removeId===w.membershipId?<div className="leader-team__confirm">
    <p>{c.removeConfirm}</p><div className="form-actions"><button type="button" className="button button--outline" onClick={()=>D(undefined)} disabled={busy}>{t('common.cancel')}</button>
    <button type="button" className="button button--primary" disabled={controlsBusy} onClick={()=>void act('leader-team-remove',{workerId:w.membershipId})}>{c.remove}</button></div>
   </div>:w.accepted?<details className="leader-team__person-actions"><summary>{manage}</summary>{actions}</details>:actions}
  </article>;
 };
 return <section id="leader-team" className="workflow-stack dashboard-panel leader-team" aria-busy={controlsBusy&&!!value}>
  <header className="panel-heading leader-team__header">
   <div><h3>{dashboard?t('nav.teamFolders'):c.team}{value?' · '+team.ownCount:''}</h3>{access.worksites.length===1&&siteLabel&&<p className="muted-copy">{siteLabel}</p>}</div>
   <div className="form-actions">{!dashboard&&<Link className="button button--primary" to={sheet}>{t('monthlyTimesheets.title')}</Link>}
   {!dashboard&&manual&&<ForemanAttendanceLink className="button button--outline" to={attendance}>{t('nav.attendanceSheet')}</ForemanAttendanceLink>}
   {value&&<button className="button button--outline" type="button" disabled={busy} aria-expanded={folderEditor}
     aria-controls={folderEditor?sectionId+'-new-folder':undefined} onClick={()=>{F(!folderEditor);N('');E(undefined)}}>{folderEditor?t('common.cancel'):c.newFolder}</button>}</div>
  </header>
  {access.worksites.length>1&&<label className="field-label">{c.site}<select value={site} disabled={busy} onChange={e=>{R(e.target.value);P([null]);T('');setOpenedWorker(undefined);C({});S('');E(undefined);D(undefined);N('');F(false)}}>{access.worksites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
  {!value?(scoped?.error?<p role="alert">{c.freshError} <button type="button" className="button button--outline" onClick={()=>Q(n=>n+1)}>{t('timecards.refresh')}</button></p>:<p role="status">{t('timecards.checking')}</p>):<>
   {folderEditor&&<form id={sectionId+'-new-folder'} className="form-actions notice-box leader-team__folder-form" onSubmit={e=>{e.preventDefault();if(str(folderName.trim(),80))void act('leader-team-folder',{name:folderName.trim()})}}>
    <label className="field-label">{c.folderName}<input autoFocus value={folderName} required maxLength={80} onChange={e=>N(e.target.value)} disabled={controlsBusy}/></label>
    <button className="button button--outline" disabled={controlsBusy||!str(folderName.trim(),80)}>{t('common.save')}</button>
   </form>}
   <div className="leader-team__toolbar">
    <label className="field-label">{c.peopleSearch}<input type="search" maxLength={80} value={search} onChange={e=>S(e.target.value)}/></label>
    <button type="button" className="button button--outline" disabled={controlsBusy} onClick={()=>Q(n=>n+1)}>{!fresh?c.refreshing:t('timecards.refresh')}</button>
   </div>
   {notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
   <section className="leader-team__group workflow-stack" aria-label={c.team}>
    {team.withoutFolder.length>0&&<section className="leader-team__group workflow-stack"><h4>{c.unfiled} · {team.withoutFolder.length}</h4>{team.withoutFolder.map(display)}</section>}
    {team.groups.map(f=>{const open=!!search.trim()||(folderState[f.id]??team.groups.length===1);return <section className="leader-team__folder" key={f.id}>
     <button type="button" className="leader-team__folder-button" aria-expanded={open} aria-controls={sectionId+'-folder-'+f.id} onClick={()=>setFolderState(v=>({...v,[f.id]:!open}))}>
      <span>{open?'▾':'▸'} <strong>{f.name}</strong></span><span>{f.workers.length}</span></button>
     <div id={sectionId+'-folder-'+f.id} hidden={!open}>{open&&<div className="workflow-stack">{f.workers.length?f.workers.map(display):<p>{c.empty}</p>}</div>}</div>
    </section>})}
    {!team.matchesOwned&&<p>{search.trim()?c.searchEmpty:c.ownEmpty}</p>}
   </section>
   <details className="leader-team__folder leader-team__waiting" open={!team.ownCount&&team.availableCount>0||!!search.trim()}>
    <summary>{c.waiting} · {team.availableCount}</summary>
    <div className="workflow-stack">{team.available.length?team.available.map(display):<p>{search.trim()?c.searchEmpty:c.waitingEmpty}</p>}</div>
   </details>
   {value.pageAfter===undefined&&value.workers.length>1000&&<p role="status">{c.moreRows}</p>}
   {value.pageAfter!==undefined&&(pages.length>1||value.next)&&<nav className="form-actions" aria-label={c.peopleSearch}>
    <button className="button button--outline" type="button" disabled={controlsBusy||pages.length<=1} onClick={()=>{P(p=>p.slice(0,-1));C({});setOpenedWorker(undefined)}}>{pageCopy(i18n.language)[0]}</button>
    <span aria-live="polite">{pageCopy(i18n.language)[1]} {pages.length}</span>
    <button className="button button--outline" type="button" disabled={controlsBusy||!value.next} onClick={()=>{if(value.next){P(p=>[...p,value.next!]);C({});setOpenedWorker(undefined)}}}>{pageCopy(i18n.language)[2]}</button>
   </nav>}
   {workerCard&&<AgencyBookDrawer centered className="foreman-worker-drawer" title={label(workerCard.membershipId,false)} closeLabel={t('common.close')} onClose={()=>setOpenedWorker(undefined)}>
    <Suspense fallback={<p role="status">{t('timecards.checking')}</p>}><WorkerHours key={site+':'+workerCard.membershipId} organizationId={org} initialSiteId={site} focusWorkerId={workerCard.membershipId} expectedRole="team_leader" expectedMembershipId={member} leaderSection="hours" embeddedWorker onWorkerClose={()=>{setOpenedWorker(undefined);Q(n=>n+1)}}/></Suspense>
   </AgencyBookDrawer>}
   {canConfigure&&!manual&&<details className="leader-team__person-actions"><summary>{manage}</summary><Link to={entry}>{siteSettings}</Link></details>}
  </>}
 </section>;
}
