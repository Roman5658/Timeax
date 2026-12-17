import {useWorkspaceBootPending} from "./HostedLoading";
import {FactoryNamedWorkerInvites} from './FactoryNamedWorkerInvites';
import {FactoryWorkerApplications} from './FactoryWorkerApplications';
import {CompanyConnections} from './CompanyConnections';
import {useEffect,useRef,useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {bellTarget,useBellAnchor} from './notification-navigation';
import {announceCompanyConnectionChange,placementRequestAnchor} from './company-connection-notices';
import {useTranslation} from 'react-i18next';
import {FactoryBusinessProfile} from './FactoryBusinessProfile';
import {AlertCircle,Building2,ClipboardCheck,Clock3,Link2,UsersRound} from 'lucide-react';
import {foremanHomeLinks} from './foreman-home-navigation';
import {ForemanAttendanceLink} from './ForemanAttendanceDialog';
import {ForemanReviewPanel} from './ForemanReviewPanel';
import {foremanReviewPath,foremanReviewQueue} from './foreman-review-queue';
import {useForemanHoursReader} from './ForemanHoursProvider';
import {readForemanHoursContext} from './foreman-hours-context';
import {SubscriptionSummary} from './SubscriptionPreview';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {LeaderAccessPrepared,leaderAccessCall,leaderAccessStatus,initialPasswordOK,useLeaderAccessCopy} from './LeaderAccessProvision';
import {FactoryTimecardsPanel} from './FactoryTimecardsPage';
import {LeaderNameForm,LeaderTeamPanel,LeaderTransferForm,leaderTeamCopy,useLeaderTeamAdmin} from './LeaderTeamPanel';
import {factoryCall,parseSetupContext,type SetupContext} from './factory-enrollment';
import {independenceCall,parseIndependence,type FactoryIndependenceContext} from './factory-independence';
import {factoryHoursCall,parseFactoryHours,type FactoryHoursContext} from './factory-timecards';
import {factoryRoleCopy} from './factory-role-copy';
import {useMemberNames} from './MemberNames';
import type {WorkspaceAccess} from './workspace-access';

import {ownStaffCopy} from './own-staff-copy';
import {FactoryWorkerDirectory,factoryDirectoryCopy} from './FactoryWorkerDirectory';
import {groupFactoryAgencyWorkers} from './factory-worker-directory';
import {LeaderOverviewDrawer} from './LeaderOverviewDrawer';

export type FactoryRoleSection='home'|'setup'|'workers'|'own-workers'|'teams'|'factory-timecards'|'timesheets'|'settings'|'schedule';
type Action='create'|'connect'|'claim'|'leader'|'provision'|'worker';
type Result<T>={value?:T;error?:boolean};
const uuid=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const inviteCode=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const overviewCopy={
 pl:{linked:'Aktywne połączenia',pending:'Oczekują na decyzję agencji',past:'Zakończone połączenia',entriesToday:'Osoby z wpisem za dziś',hours:'Zatwierdzony czas pracy',sent:'Przekazane ewidencje',waiting:'Zmiany do sprawdzenia lub potwierdzenia'},
 en:{linked:'Active connections',pending:'Awaiting the agency’s decision',past:'Closed connections',entriesToday:'People with an entry today',hours:'Confirmed work time',sent:'Sent timesheets',waiting:'Shifts awaiting review or confirmation'},
 ru:{linked:'Активные связи',pending:'Ожидают решения агентства',past:'Завершённые связи',entriesToday:'Работники с записью за сегодня',hours:'Подтверждённое время работы',sent:'Переданные табели',waiting:'Смены на проверке или подтверждении'},
 uk:{linked:'Активні зв’язки',pending:'Очікують на рішення агентства',past:'Завершені зв’язки',entriesToday:'Працівники із записом за сьогодні',hours:'Підтверджений час роботи',sent:'Передані табелі',waiting:'Зміни на перевірці або підтвердженні'},
};
const disconnectCopy={
 pl:{action:'Odłącz agencję',confirm:'Agencja straci dostęp do tej lokalizacji. Zapisane dokumenty i zmiany pozostaną w historii. Aby ponownie się połączyć, wyślij nowy wniosek. Stare przydziały i karty NFC nie zostaną przywrócone.',openNfc:'Na tej lokalizacji są otwarte zmiany NFC pracowników tej agencji. Poczekaj na ich zakończenie i spróbuj ponownie.'},
 en:{action:'Disconnect agency',confirm:'The agency will lose access to this worksite. Recorded shifts and documents will stay in history. A new request is needed to reconnect. Old assignments and NFC cards will not be restored.',openNfc:'This agency has an open NFC shift at this worksite. Wait for it to end, then try again.'},
 ru:{action:'Отключить агентство',confirm:'Агентство потеряет доступ к этой площадке. Записанные смены и документы останутся в истории. Для повторного подключения понадобится новая заявка. Старые назначения и NFC-метки автоматически не вернутся.',openNfc:'На этой площадке у работника агентства ещё открыта NFC-смена. Дождись её завершения и повтори отключение.'},
 uk:{action:'Відключити агенцію',confirm:'Агенція втратить доступ до цього майданчика. Записані зміни й документи залишаться в історії. Для повторного підключення потрібна нова заявка. Старі призначення та NFC-мітки не відновляться автоматично.',openNfc:'На цьому майданчику ще відкрита NFC-зміна працівника агенції. Дочекайся її завершення і спробуй ще раз.'},
} as const;
const warsawDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function FactoryRolePanel({access,section,ownForeman=false,locations=false}:{access:WorkspaceAccess;section:FactoryRoleSection;ownForeman?:boolean;locations?:boolean}){
 const {search}=useLocation();
 const query=new URLSearchParams(search),siteParam=query.get('site'),workerParam=query.get('worker'),monthParam=query.get('month');
 const initialMonth=monthParam&&/^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)?monthParam:undefined;
 const initialSiteId=siteParam&&uuid(siteParam)&&access.worksites.some(s=>s.id===siteParam)?siteParam:undefined;
 const focusWorkerId=initialSiteId&&workerParam&&uuid(workerParam)?workerParam:undefined;
 const leader=access.membership.role==='team_leader';
 const admin=access.membership.role==='factory_admin';
 const {i18n}=useTranslation(),copy=factoryRoleCopy(i18n.language);
 if(access.organization.kind!=='factory'||!(leader||admin))return null;
 if(section==='schedule')return null;
 if(leader&&section==='factory-timecards'&&query.get('view')==='review')return <ForemanReviewPanel key={access.membership.id+':'+access.organization.id} access={access}/>;
 if(leader&&['factory-timecards','timesheets'].includes(section))return <FactoryTimecardsPanel key={access.membership.id+':'+section+':'+search} organizationId={access.organization.id} initialSiteId={initialSiteId??(section==='timesheets'&&access.worksites.length===1?access.worksites[0].id:undefined)} initialMonth={initialMonth} reviewOnly={query.get('review')==='1'} focusWorkerId={section==='factory-timecards'?focusWorkerId:undefined} leaderSection={section==='timesheets'?'timesheets':'hours'} expectedRole="team_leader" expectedMembershipId={access.membership.id}/>;
 if(leader&&['setup','settings'].includes(section)||admin&&['factory-timecards','timesheets'].includes(section))return <p role="status">{copy.closed}</p>;
 return <FactoryManagement key={access.organization.id+':'+access.membership.id+':'+section} access={access} section={section} ownForeman={ownForeman} locations={locations}/>;
}

function FactoryManagement({access,section,ownForeman,locations}:{access:WorkspaceAccess;section:FactoryRoleSection;ownForeman:boolean;locations:boolean}){
 const {t,i18n}=useTranslation(),c=factoryRoleCopy(i18n.language),v=overviewCopy[i18n.language.split('-')[0] as keyof typeof overviewCopy]??overviewCopy.pl,f=(name:string)=>t('factoryEnrollment.'+name),ind=(name:string)=>t('factoryIndependent.'+name),h=(name:string)=>t('factoryHours.'+name);
 const lc=useLeaderAccessCopy(),tc=leaderTeamCopy(i18n.language),ownCopy=ownStaffCopy(i18n.language);
 const directoryCopy=factoryDirectoryCopy(i18n.language),[workerOverview,setWorkerOverview]=useState(false);
 const [workerScope,setWorkerScope]=useState<'own'|'agency'|'default'>('default');
 const [leaderEnabled,setLeaderEnabled]=useState(false),[initial,setInitial]=useState(''),[prepared,setPrepared]=useState(false);
 const org=access.organization.id,admin=access.membership.role==='factory_admin',base='/workspace/'+org;
 const [setup,setSetup]=useState<Result<SetupContext>>({}),[independent,setIndependent]=useState<Result<FactoryIndependenceContext>>({}),[hours,setHours]=useState<Result<FactoryHoursContext>>({});
 const [refresh,reload]=useState(0),[selected,setSelected]=useState(''),[modal,setModal]=useState<Action>(),[formSite,setFormSite]=useState('');
 const [leaderOverview,setLeaderOverview]=useState<{leaderId:string;siteId:string}>();
 const [renameLeader,setRenameLeader]=useState<string>(),[transferLeader,setTransferLeader]=useState<{leaderId:string;worksiteId:string}>();
 const [assignOwn,setAssignOwn]=useState<{workerId:string;worksiteId:string;leaderId:string}>();
 const leaderAdmin=useLeaderTeamAdmin(org,access.membership.id,admin&&(section==='teams'||section==='own-workers'||section==='workers'||workerOverview),refresh);
 useEffect(()=>{
  if(!admin||section!=='teams')return;
  const refreshOnFocus=()=>{if(document.visibilityState==='visible')reload(n=>n+1)};
  window.addEventListener('focus',refreshOnFocus);return()=>window.removeEventListener('focus',refreshOnFocus);
 },[admin,section]);
 const {hash,key,search}=useLocation();
 const requestedLeaderSite=new URLSearchParams(search).get('site')??undefined;
 useBellAnchor(admin&&section==='workers');
 useEffect(()=>{if(admin&&section==='workers'&&bellTarget(hash)?.startsWith('factory-placement-'))setSelected('')},[admin,section,hash,key]);
 const [value,setValue]=useState(''),[date,setDate]=useState(()=>new Date().toISOString().slice(0,10)),[notice,setNotice]=useState({text:'',error:false}),[busy,setBusy]=useState(false);
 const [initialAgencyInvite,setInitialAgencyInvite]=useState(()=>section==='setup'?new URLSearchParams(window.location.hash.slice(1)).get('agencyInvite')??'':'');
 const [invite,setInvite]=useState<{url:string;expiresAt:string}>(),[confirm,setConfirm]=useState<{label:string;detail?:string;run:()=>Promise<unknown>}>(),pending=useRef(false),operation=useRef(crypto.randomUUID());
 const listPeople=section==='workers'||section==='teams';
 const needSetup=admin,needHours=admin?(section==='workers'||section==='home'):(!ownForeman&&(listPeople||section==='home')),needInvites=admin&&section==='own-workers';
 const {label,state:namesState,context:namesContext,refresh:refreshNames}=useMemberNames(org,refresh);
 const sharedHours=useForemanHoursReader(admin?undefined:org,access.membership.id);
 useEffect(()=>{
  if(admin||!needHours)return;
  const updated=(event:Event)=>{sharedHours?.invalidate(event);reload(r=>r+1)};
  window.addEventListener('timeax-foreman-attendance-updated',updated);
  window.addEventListener('timeax-foreman-review-changed',updated);
  if(sharedHours)window.addEventListener('timeax-timecards-changed',updated);
  return()=>{window.removeEventListener('timeax-foreman-attendance-updated',updated);window.removeEventListener('timeax-foreman-review-changed',updated);
   window.removeEventListener('timeax-timecards-changed',updated)};

 },[admin,needHours,sharedHours]);
 useEffect(()=>{
  const a=new AbortController();
  function load<T>(p:Promise<T>,apply:(state:Result<T>)=>void){void p.then(value=>{if(!a.signal.aborted)apply({value})}).catch(()=>{if(!a.signal.aborted)apply({error:true})})}
  if(needSetup)load(factoryCall('context',undefined,a.signal).then(parseSetupContext).then(v=>{if(!v.memberships.some(m=>m.organizationId===org&&m.id===access.membership.id&&m.kind==='factory'&&m.role==='factory_admin'))throw Error();return v}),setSetup);
  if(needHours)load((admin?factoryHoursCall(org,'context',undefined,a.signal,{month:warsawDay().slice(0,7)}).then(v=>parseFactoryHours(v,org)):sharedHours?sharedHours.read(a.signal,'calendar'):readForemanHoursContext(org,access.membership.id,undefined,a.signal)).then(v=>{if(v.role!==access.membership.role||v.membershipId!==access.membership.id)throw Error();return v}),setHours);
  if(admin&&section==='teams')void leaderAccessStatus(a.signal).then(result=>{if(!a.signal.aborted)setLeaderEnabled(result?.enabled===true)});
  if(needInvites)load(independenceCall('context',undefined,a.signal).then(parseIndependence),setIndependent);
  return()=>a.abort();
 },[needSetup,needHours,needInvites,org,access.membership.id,access.membership.role,refresh,admin,section,sharedHours]);
 useWorkspaceBootPending(section==='home'&&(needSetup&&!setup.value&&!setup.error||needHours&&!hours.value&&!hours.error));
 const sites=admin&&setup.value?setup.value.worksites.filter(s=>s.ownerKind==='factory'&&s.ownerId===org&&s.organizationId===org&&s.role==='factory_admin'):access.worksites;
 const siteIds=new Set(sites.map(s=>s.id)),filterSite=siteIds.has(selected)?selected:'';
 const scoped=(site:string)=>siteIds.has(site)&&(!filterSite||filterSite===site),siteLabel=(id:string)=>sites.find(s=>s.id===id)?.name??'';
 const links=(setup.value?.connections??[]).filter(s=>s.factoryId===org&&scoped(s.worksiteId));
 const leaders=(setup.value?.assignments??[]).filter(s=>s.organizationId===org&&s.role==='team_leader'&&s.state==='active'&&scoped(s.worksiteId));
 const ownWorkers=(setup.value?.assignments??[]).filter(s=>s.organizationId===org&&s.role==='worker'&&s.state==='active'&&siteIds.has(s.worksiteId)&&(!s.endsAt||Date.parse(s.endsAt)>Date.now()));
 const direct=ownWorkers.filter(s=>scoped(s.worksiteId));
 const placements=(hours.value?.placements??[]).filter(p=>uuid(p.id)&&scoped(p.worksiteId));
 const assigned=(hours.value?.assignments??[]).filter(p=>uuid(p.membershipId)&&uuid(p.agencyId)&&scoped(p.worksiteId));
 const directory=groupFactoryAgencyWorkers(assigned,org,siteIds,i18n.language);
 const activeLinks=links.filter(link=>link.state==='active'),pendingLinks=links.filter(link=>link.state==='pending'),endedLinks=links.filter(link=>link.state==='rejected'||link.state==='revoked');
 const workerInvites=(independent.value?.workerInvitations??[]).filter(x=>x.factoryId===org&&scoped(x.worksiteId));
 const leaderInvites=(setup.value?.invitations??[]).filter(x=>x.factoryId===org&&x.state==='pending'&&scoped(x.worksiteId));
 const actionLabel=(a:Action)=>a==='create'?f('createSite'):a==='connect'?f('requestTitle'):a==='claim'?ind('agencyInvite'):a==='leader'?f('leaderInvite'):a==='provision'?lc.title:ind('inviteWorker');
 const issue=(message:string)=>setNotice({text:message,error:true});
 useEffect(()=>{
  if(section==='setup'&&new URLSearchParams(window.location.hash.slice(1)).has('agencyInvite'))history.replaceState(history.state,'',window.location.pathname+window.location.search);
 },[section]);
 useEffect(()=>{
  if(admin&&setup.value&&!setup.error&&sites.length&&inviteCode(initialAgencyInvite)){
   setModal('claim');setValue(initialAgencyInvite);setFormSite(sites[0].id);setInitialAgencyInvite('');
  }
 },[admin,initialAgencyInvite,setup,sites]);
 function open(a:Action){setModal(a);setValue('');setInitial('');setPrepared(false);setNotice({text:'',error:false});setInvite(undefined);setFormSite(selected||sites[0]?.id||'');operation.current=crypto.randomUUID()}
 async function change(run:()=>Promise<unknown>,kind?:Action){
  if(!admin||!setup.value||setup.error||pending.current)return;
  setBusy(true);pending.current=true;setNotice({text:'',error:false});
  try{
   const response=await run();
   if(kind==='worker'||kind==='leader'){
    const out=response as {code:unknown;expiresAt:string};
    if(!inviteCode(out?.code)||!Number.isFinite(Date.parse(out?.expiresAt)))throw Error('unavailable');
    setInvite({url:window.location.origin+(kind==='worker'?'/factory/team/join#factoryWorker=':'/leader/access#invite=')+out.code,expiresAt:out.expiresAt});
   }else{setModal(undefined);setConfirm(undefined)}
   if(kind==='provision'){setPrepared(true);setInitial('');setValue('');}
   else setNotice({text:c.created,error:false});
   reload(r=>r+1);
  }catch(error){issue(error instanceof Error&&error.message==='open-nfc-shift'?disconnect.openNfc:kind==='provision'?(error instanceof Error&&error.message==='conflict'?lc.duplicate:lc.createError):error instanceof Error&&['login','denied','invalid','conflict'].includes(error.message)?t('timecards.'+error.message):c.resourceError)}
  finally{pending.current=false;setBusy(false)}
 }
 const firstDate=(d:string)=>d+'T00:00:00.000Z';
 const dateOK=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(firstDate(date)));
 const linkReady=setup.value?.connections.some(s=>s.factoryId===org&&s.worksiteId===formSite&&s.state==='active');
 const ownProvision=modal==='provision'&&(workerScope==='own'||workerScope==='default'&&!linkReady);
 const allowed=modal==='create'?Boolean(value.trim())&&value.trim().length<=120:siteIds.has(formSite)&&(modal==='connect'?/^\d{10}$/.test(value):modal==='claim'?inviteCode(value.trim()):dateOK&&(!(modal==='leader'||modal==='provision')||linkReady||ownProvision)&&(modal!=='provision'||/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim())&&initialPasswordOK(initial)));
 function send(){if(!allowed||invite)return;
  if(modal==='create')return change(()=>factoryCall('create-site',{organizationId:org,name:value.trim(),operationId:operation.current}),modal);
  if(modal==='connect')return change(()=>factoryCall('request-connection',{worksiteId:formSite,agencyNip:value}),modal);
  if(modal==='claim')return change(()=>independenceCall('claim-agency-invitation',{worksiteId:formSite,code:value.trim()}),modal);
  if(modal==='provision')return change(()=>leaderAccessCall('prepare',{organizationId:org,worksiteId:formSite,startsOn:date,email:value.trim(),initialPassword:initial,...(ownProvision?{workerScope:'own'}:{})}),modal);
  if(modal==='leader')return change(()=>factoryCall('invite-leader',{worksiteId:formSite,startsAt:firstDate(date)}),modal);
  if(modal==='worker')return change(()=>independenceCall('invite-worker',{worksiteId:formSite,startsAt:firstDate(date)}),modal);
 }
 function body<T>(result:Result<T>,render:(v:T)=>React.ReactNode){return result.error?<p role="alert">{c.resourceError}</p>:result.value?render(result.value):<p role="status">{t('timecards.checking')}</p>}
 const button=(label:string,onClick:()=>void,disabled=false)=><button type="button" className="button button--outline" onClick={onClick} disabled={busy||disabled}>{label}</button>;
 const row=(name:string,details:string,key:string,action?:React.ReactNode,anchor?:string,open?:()=>void)=><article className="notice-box timecards-row" key={key} id={anchor} tabIndex={anchor?-1:undefined}><div>{open?<button type="button" className="button button--outline" aria-haspopup="dialog" onClick={open}>{name}</button>:<strong>{name}</strong>}{details&&<p>{details}</p>}</div>{action}</article>;
 const dateText=(d:string)=>Number.isFinite(Date.parse(d))?new Intl.DateTimeFormat(i18n.language,{dateStyle:'medium',timeZone:'UTC'}).format(Date.parse(d)):'';
 const revoke=(label:string,run:()=>Promise<unknown>)=>button(label,()=>{setNotice({text:'',error:false});setConfirm({label,run})});
 const sectionTitle=section==='home'?(admin?c.home:c.leader):section==='setup'?c.setup:section==='workers'?c.workers:section==='own-workers'?ownCopy.title:section==='teams'?t('workflow.factory.leaders'):c.settings;
 const actionReady=!!setup.value&&!setup.error;
 const locationSelect=!!sites.length&&<label className="field-label">{c.locations}<select value={filterSite} disabled={busy} onChange={e=>setSelected(e.target.value)}><option value="">{c.allSites}</option>{sites.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label>;
 const orgName=setup.value?.memberships.find(m=>m.id===access.membership.id)?.name;
 const stat=(Icon:typeof UsersRound,color:string,title:string,value:string|number|null,section:string,href=base+'/'+section,attendance=false)=>{
  const Target=attendance?ForemanAttendanceLink:Link;
  return <Target className="workflow-stat-card workflow-stat-link" to={href}>
  <span className={'stat-icon stat-icon--'+color}><Icon size={18} aria-hidden="true"/></span><span>{title}</span><strong>{value??'—'}</strong></Target>;
 };
 const assignmentCopy=({
  pl:{assign:'Przypisz brygadzistę',already:'Brygadzista',choose:'Wybierz brygadzistę'},
  ru:{assign:'Назначить руководителя',already:'Руководитель',choose:'Выберите руководителя'},
  uk:{assign:'Призначити керівника',already:'Керівник',choose:'Оберіть керівника'},
  en:{assign:'Assign a foreman',already:'Foreman',choose:'Choose a foreman'}
 } as const)[i18n.language.split('-')[0] as 'pl'|'ru'|'uk'|'en']??{assign:'Assign a foreman',already:'Foreman',choose:'Choose a foreman'};
 const ownLeaders=(site:string)=>leaders.filter(l=>l.worksiteId===site&&(leaderAdmin.value?.canAssignOwnTimesheets===true||leaderAdmin.value?.leaderScopes?.[l.membershipId]==='own'));
 const foremanName=(member:string)=>{const a=leaderAdmin.value?.names.find(n=>n.membershipId===member);return a?a.firstName+' '+a.lastName:tc.nameMissing};
 const readyHours=!!hours.value&&!hours.error;
 const agencyWorkerCount=directory.reduce((sum,g)=>sum+g.people,0);
 const leaderAt=(id:string|undefined|null,site:string)=>id===null?directoryCopy.unassigned:id===undefined||!leaders.some(l=>l.worksiteId===site&&l.membershipId===id)?directoryCopy.unknown:leaderAdmin.value?foremanName(id):leaderAdmin.error?directoryCopy.unknown:t('timecards.checking');
 const shownShifts=hours.value?.shifts.filter(s=>scoped(s.worksite_id))??[];
 const countPeople=(rows:{membershipId:string}[])=>new Set(rows.map(m=>m.membershipId)).size;
 const foreman=foremanHomeLinks(access,filterSite),today=section==='home'&&!admin?warsawDay():'';
 const disconnect=disconnectCopy[i18n.language.split('-')[0] as keyof typeof disconnectCopy]??disconnectCopy.en;
 const connectionRows=(rows:typeof links)=>rows.map(link=>row(link.agencyName,siteLabel(link.worksiteId)+' · '+f(link.state),link.id,
   link.state==='active'&&setup.value?.factoryConnectionDisconnect===true?button(disconnect.action,()=>{
    setNotice({text:'',error:false});
    setConfirm({label:disconnect.action,detail:link.agencyName+' · '+siteLabel(link.worksiteId)+'. '+disconnect.confirm,run:async()=>{
     const result=await factoryCall('factory-revoke-connection',{organizationId:org,worksiteId:link.worksiteId,id:link.id,confirmed:true}) as {id?:string;state?:string};
     if(result.id!==link.id||result.state!=='revoked')throw Error('unavailable');
     announceCompanyConnectionChange(org);return result;
    }});
   }):undefined));
 return <section className="timecards workflow-stack" aria-busy={busy}>
  {section!=='home'&&<header><h2>{sectionTitle}</h2>{orgName&&<p>{orgName}</p>}</header>}
  {section!=='home'&&section!=='settings'&&(admin||!listPeople)&&locationSelect}
  {section==='home'&&admin&&<>
   <SubscriptionSummary kind="factory" used={actionReady?countPeople(ownWorkers):null} organizationId={org} settingsHref={base+'/settings'}/>
   <section className="dashboard-panel leader-context-panel">
    <div><span className="eyebrow">{orgName||sectionTitle}</span><h2>{t('nav.factoryHome')}</h2>
    <p className="muted-copy">{filterSite?siteLabel(filterSite):sites.length>1?c.allSites:sites[0]?.name??c.noSites}</p></div>
    {locationSelect}
   </section>
   <nav className="workflow-stat-grid" aria-label={sectionTitle}>
     {stat(UsersRound,'mint',directoryCopy.own,actionReady?countPeople(direct):null,'own-workers')}
     {stat(Clock3,'mint',t('nav.timekeeping')+' · '+directoryCopy.own,actionReady?countPeople(direct):null,'own-workers',base+'/own-workers?view=hours')}
     <button type="button" className="workflow-stat-card workflow-stat-link" aria-haspopup="dialog" onClick={()=>setWorkerOverview(true)}>
      <span className="stat-icon stat-icon--blue"><UsersRound size={18} aria-hidden="true"/></span><span>{c.agencyWorkers}</span><strong>{readyHours?agencyWorkerCount:'—'}</strong>
     </button>
     {stat(UsersRound,'blue',t('workflow.factory.leaders'),actionReady?countPeople(leaders):null,'teams')}
     {stat(Link2,'blue',v.linked,actionReady?activeLinks.length:null,'setup')}
     {stat(Building2,'peach',v.pending,actionReady?pendingLinks.length:null,'setup')}
   </nav>
   {setup.error&&<p className="muted-copy" role="status">{c.resourceError}</p>}
   {workerOverview&&<AgencyBookDrawer title={c.workers} closeLabel={c.close} centered className="factory-worker-directory__dialog" onClose={()=>setWorkerOverview(false)}>
    <div className="form-actions"><Link className="button button--outline" to={base+'/own-workers'}>{directoryCopy.manageOwn}</Link><Link className="button button--outline" to={base+'/workers'}>{directoryCopy.manage}</Link></div>
    <h3>{c.agencyWorkers}</h3>{body(hours,()=> <FactoryWorkerDirectory key={filterSite} groups={directory} workerName={label} siteName={siteLabel} leaderName={leaderAt}/>)}
   </AgencyBookDrawer>}
  </>}
  {section==='home'&&!admin&&<>
   <section className="dashboard-panel leader-context-panel">
    <div><h2>{sectionTitle}</h2><p className="muted-copy">{filterSite?siteLabel(filterSite):sites.length>1?c.allSites:sites[0]?.name??c.noSites}</p></div>
    {sites.length>1&&locationSelect}
    <div className="form-actions">
     <ForemanAttendanceLink className="button button--primary" to={foreman.attendance}>{t('nav.attendanceSheet')}</ForemanAttendanceLink>
     <a className="button button--outline" href="#foreman-reviews">{t('nav.foremanReview')}</a>
     <Link className="button button--outline" to={foreman.timesheets}>{t('nav.monthlyTimesheets')}</Link>
     <Link className="button button--outline" to={foreman.schedule}>{t('nav.schedule')}</Link>
    </div>
   </section>
   <nav className="workflow-stat-grid workflow-stat-grid--four" aria-label={sectionTitle}>
    {stat(UsersRound,'mint',c.workers,readyHours?countPeople(assigned):null,'workers',foreman.workers)}
    {stat(ClipboardCheck,'blue',t('nav.foremanReview'),readyHours?foremanReviewQueue(hours.value,org,access.membership.id).length:null,'factory-timecards',foremanReviewPath(org))}
    {stat(AlertCircle,'peach',t('workflow.leader.disputes'),readyHours?shownShifts.filter(s=>s.state==='disputed').length:null,'timesheets',foreman.timesheets)}
    {stat(Clock3,'violet',v.entriesToday,readyHours?new Set(shownShifts.filter(s=>s.data.localDate===today).map(s=>s.membership_id)).size:null,'factory-timecards',foreman.attendance,true)}
   </nav>
   <details className="leader-team__person-actions"><summary>{t('nav.attendanceSettings')}</summary><Link to={foreman.timekeeping}>{t('nav.timekeeping')}</Link></details>
   {hours.error&&<p className="muted-copy" role="status">{c.resourceError} <button type="button" className="button button--outline button--small" onClick={()=>reload(n=>n+1)}>{t('timecards.refresh')}</button></p>}
  </>}
  {section==='settings'&&<>{admin&&<FactoryBusinessProfile key={org} organizationId={org}/>}<h3>{c.locations}</h3>{body(setup,()=>sites.length?sites.map(s=>row(s.name,'',s.id)):<p>{c.noSites}</p>)}{button(actionLabel('create'),()=>open('create'),!actionReady)}</>}
  {section==='setup'&&<>
   {body(setup,()=><>
    <section className="dashboard-panel"><div className="panel-heading"><h3>{v.pending}</h3><span className="panel-period">{pendingLinks.length}</span></div>
    {pendingLinks.length?connectionRows(pendingLinks):<p className="muted-copy">{c.emptyRequests}</p>}</section>
    <section className="dashboard-panel"><div className="panel-heading"><h3>{v.linked}</h3><span className="panel-period">{activeLinks.length}</span></div>
    {activeLinks.length?connectionRows(activeLinks):<p className="muted-copy">{c.noLinks}</p>}</section>
    {!!endedLinks.length&&<details className="dashboard-panel"><summary>{v.past} · {endedLinks.length}</summary>{connectionRows(endedLinks)}</details>}
   </>)}
   {actionReady&&<CompanyConnections key={org} organizationId={org} kind="factory" sites={sites} onChanged={()=>reload(n=>n+1)}/>}
   <details className="dashboard-panel"><summary>{c.previousInvitation}</summary><p className="muted-copy">{c.previousInvitationHint}</p>{button(actionLabel('claim'),()=>open('claim'),!actionReady||!sites.length)}</details>
   {!sites.length&&<Link to={base+'/settings'}>{c.goSettings}</Link>}
  </>}
  {listPeople&&!admin&&<LeaderTeamPanel access={access} hours={hours.value} initialSiteId={requestedLeaderSite}/>}
  {section==='teams'&&admin&&<>
   {leaders.length>0&&<p className="muted-copy">{tc.chooseReplacement}</p>}
   {leaderAdmin.error&&<p role="alert">{tc.freshError} <button type="button" className="button button--outline" onClick={()=>reload(n=>n+1)}>{t('timecards.refresh')}</button></p>}
   {body(setup,()=>leaders.length?leaders.map(x=>{
    const alias=leaderAdmin.value?.names.find(n=>n.membershipId===x.membershipId);
    return row(alias?alias.firstName+' '+alias.lastName:tc.nameMissing,siteLabel(x.worksiteId)+' · '+dateText(x.startsAt)+(leaderAdmin.value?.leaderScopes?.[x.membershipId]==='own'?' \u00b7 '+ownCopy.title:''),x.worksiteId+':'+x.membershipId,<div className="form-actions">
     {revoke(tc.removeSite,()=>factoryCall('revoke-assignment',{worksiteId:x.worksiteId,membershipId:x.membershipId}))}
     {leaderAdmin.value&&<>{button(alias?tc.leaderName:tc.addName,()=>{setNotice({text:'',error:false});setRenameLeader(x.membershipId)})}{leaders.some(z=>z.worksiteId===x.worksiteId&&z.membershipId!==x.membershipId)&&button(tc.moveTeam,()=>{setNotice({text:'',error:false});setTransferLeader({leaderId:x.membershipId,worksiteId:x.worksiteId})})}{button(tc.disable,()=>setConfirm({label:tc.disable,detail:tc.disableHelp,run:()=>factoryCall('leader-team-disable',{organizationId:org,leaderId:x.membershipId,confirmed:true})}))}</>}
    </div>,undefined,()=>setLeaderOverview({leaderId:x.membershipId,siteId:x.worksiteId}));
   }):<p>{c.noLeaders}</p>)}
   {leaderAdmin.value?.pending.filter(p=>scoped(p.worksiteId)).map(p=>row(tc.pending,siteLabel(p.worksiteId)+' · '+(p.workerScope==='own'?ownCopy.title+' \u00b7 ':'')+tc.expiry+' '+new Intl.DateTimeFormat(i18n.language,{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Warsaw'}).format(Date.parse(p.expiresAt)),p.id,<Link className="button button--outline" to="/leader/access">{t('factoryEnrollment.leaderLogin')}</Link>))}
   {leaderAdmin.value?.pending.some(p=>scoped(p.worksiteId))&&<p className="muted-copy">{tc.first}</p>}
   {prepared&&<LeaderAccessPrepared/>}
   {leaderEnabled?<>{button(actionLabel('provision'),()=>{setWorkerScope('default');open('provision')},!actionReady||!sites.length)}<details><summary>{f('leaderInvite')}</summary>{button(actionLabel('leader'),()=>open('leader'),!actionReady||!sites.length)}</details></>:button(actionLabel('leader'),()=>open('leader'),!actionReady||!sites.length)}
   {leaderInvites.map(x=>row(f('leaderInvite'),siteLabel(x.worksiteId)+' · '+dateText(x.expiresAt),x.id,revoke(f('revokeInvite'),()=>factoryCall('revoke-invitation',{id:x.id}))))}
  </>}
  {section==='own-workers'&&admin&&<>
   <div className="factory-worker-directory__actions"> <section className="dashboard-panel workflow-stack"><h3>{directoryCopy.create}</h3><FactoryNamedWorkerInvites key={org} organizationId={org} sites={sites} revision={refresh}/></section>
   {setup.value?.factoryWorkerApplications===true&&<section className="dashboard-panel workflow-stack"><FactoryWorkerApplications key={'applications:'+org} organizationId={org} sites={sites} revision={refresh} locations={locations} onDecided={()=>reload(n=>n+1)}/></section>}</div>
   <section className="dashboard-panel workflow-stack"><h3>{directoryCopy.assigned}</h3>{body(setup,()=>direct.length?direct.map(x=>{const claim=workerInvites.find(i=>i.membershipId===x.membershipId&&i.worksiteId===x.worksiteId&&i.state==='claimed');return row(label(x.membershipId),siteLabel(x.worksiteId)+' · '+dateText(x.startsAt),x.worksiteId+':'+x.membershipId,<div className="form-actions">{(()=>{
    const current=leaderAdmin.value?.ownStaffTeamAssignments?.find(a=>a.workerId===x.membershipId&&a.worksiteId===x.worksiteId);
    if(current)return <span>{assignmentCopy.already}: {foremanName(current.leaderId)}</span>;
    const candidates=ownLeaders(x.worksiteId);
    return leaderAdmin.value?.canAssignOwnStaff===true&&candidates.length>0&&button(assignmentCopy.assign,()=>{
     setNotice({text:'',error:false});setAssignOwn({workerId:x.membershipId,worksiteId:x.worksiteId,leaderId:candidates.length===1?candidates[0].membershipId:''});
    });
   })()}{claim&&revoke(ind('revokeWorker'),()=>independenceCall('revoke-worker',{id:claim.id}))}</div>)}):<p>{c.noWorkers}</p>)}
   </section><details className="dashboard-panel"><summary>{directoryCopy.legacy}</summary>
   {button(actionLabel('worker'),()=>open('worker'),!actionReady||!sites.length||!independent.value||independent.error)}
   {body(independent,()=>workerInvites.filter(x=>x.state==='pending').map(x=>row(ind('invitationPending'),siteLabel(x.worksiteId)+' · '+dateText(x.startsAt),x.id,revoke(ind('revokeWorker'),()=>independenceCall('revoke-worker',{id:x.id})))))}
   </details>
  </>}

  {section==='workers'&&admin&&<>
   <div className="form-actions"><Link className="button button--outline" to={base+'/own-workers'}>{directoryCopy.manageOwn}</Link></div>
   <section className="dashboard-panel workflow-stack"><h3>{c.newRequests}</h3>{body(hours,()=>placements.some(p=>p.state==='pending')?placements.filter(p=>p.state==='pending').map(p=>row(label(p.membershipId),[siteLabel(p.worksiteId),hours.value?.agencies.find(a=>a.id===p.agencyId&&a.worksiteId===p.worksiteId)?.name,dateText(p.startsAt)].filter(Boolean).join(' · '),p.id,button(h('approvePlacement'),()=>void change(async()=>{const result=await factoryHoursCall(org,'approve-placement',{worksiteId:p.worksiteId,id:p.id,operationId:crypto.randomUUID(),confirmed:true});announceCompanyConnectionChange(org);return result}),!actionReady),placementRequestAnchor(p.id))):<p>{c.emptyRequests}</p>)}</section>
   <section className="dashboard-panel workflow-stack"><h3>{c.agencyWorkers}</h3>{body(hours,()=> <FactoryWorkerDirectory key={filterSite} groups={directory} workerName={label} siteName={siteLabel} leaderName={leaderAt} action={x=>{
    const placement=placements.find(p=>p.membershipId===x.membershipId&&p.agencyId===x.agencyId&&p.worksiteId===x.worksiteId&&p.state==='approved');
    return placement?revoke(h('revoke'),()=>factoryHoursCall(org,'revoke-placement',{worksiteId:x.worksiteId,id:placement.id,operationId:crypto.randomUUID()})):null;
   }}/>)}</section>
  </>}
  {!modal&&!confirm&&notice.text&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
  {assignOwn&&<AgencyBookDrawer title={assignmentCopy.assign} closeLabel={c.close} busy={busy} onClose={()=>setAssignOwn(undefined)}>
   <form className="auth-form" onSubmit={e=>{e.preventDefault();if(!ownLeaders(assignOwn.worksiteId).some(l=>l.membershipId===assignOwn.leaderId))return;void change(async()=>{
    const result=await factoryCall('leader-team-assign-own',{organizationId:org,...assignOwn,folderId:null,confirmed:true}) as {state?:string;organizationId?:string;leaderId?:string;workerId?:string;worksiteId?:string;folderId?:string|null};
    if(result.state!=='assigned'||result.organizationId!==org||result.leaderId!==assignOwn.leaderId||result.workerId!==assignOwn.workerId||result.worksiteId!==assignOwn.worksiteId||result.folderId!==null)throw Error('unavailable');
    setAssignOwn(undefined);return result;
   })}}><label className="field-label">{assignmentCopy.choose}<select required value={assignOwn.leaderId} disabled={busy} onChange={e=>setAssignOwn({ ...assignOwn,leaderId:e.target.value })}><option value="">{assignmentCopy.choose}</option>{ownLeaders(assignOwn.worksiteId).map(l=><option key={l.membershipId} value={l.membershipId}>{foremanName(l.membershipId)}</option>)}</select></label>
   <button type="submit" className="button button--primary" disabled={busy||!assignOwn.leaderId}>{assignmentCopy.assign}</button>
   {notice.text&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}</form>
  </AgencyBookDrawer>}
  {transferLeader&&<AgencyBookDrawer title={tc.moveTeam} closeLabel={c.close} busy={busy} onClose={()=>setTransferLeader(undefined)}>
   <LeaderTransferForm choices={leaders.filter(x=>x.worksiteId===transferLeader.worksiteId&&x.membershipId!==transferLeader.leaderId).map((x,i)=>{
    const alias=leaderAdmin.value?.names.find(n=>n.membershipId===x.membershipId);
    return {id:x.membershipId,name:(alias?alias.firstName+' '+alias.lastName:tc.nameMissing)+' ('+(i+1)+')'};
   })} busy={busy} onSave={replacementId=>void change(async()=>{
    const result=await factoryCall('leader-team-transfer',{organizationId:org,...transferLeader,replacementId,confirmed:true});
    setTransferLeader(undefined);return result;
   })}/>
   {notice.text&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
  </AgencyBookDrawer>}
  {admin&&leaderOverview&&leaders.some(l=>l.membershipId===leaderOverview.leaderId&&l.worksiteId===leaderOverview.siteId)&&
   (leaderAdmin.value?<LeaderOverviewDrawer key={leaderOverview.leaderId+':'+leaderOverview.siteId} org={org} member={access.membership.id} leader={leaderOverview.leaderId} site={leaderOverview.siteId}
    siteName={siteLabel(leaderOverview.siteId)} leaderName={foremanName(leaderOverview.leaderId)} agencyNeeded={leaderAdmin.value.leaderScopes?.[leaderOverview.leaderId]!=='own'}
    direct={leaderAdmin.value.ownStaffTeamAssignments??[]} workerName={label}
    namesState={namesState} knownNames={new Set(namesContext?.workers.filter(w=>!!w.name).map(w=>w.membershipId)??[])} onNamesRetry={refreshNames} onClose={()=>setLeaderOverview(undefined)}/>:
    <AgencyBookDrawer centered title={c.workers} closeLabel={c.close} onClose={()=>setLeaderOverview(undefined)}><p role={leaderAdmin.error?'alert':'status'}>{leaderAdmin.error?tc.freshError:t('timecards.checking')}</p></AgencyBookDrawer>)}
  {renameLeader&&<AgencyBookDrawer title={tc.leaderName} closeLabel={c.close} busy={busy} onClose={()=>setRenameLeader(undefined)}>
   <LeaderNameForm key={renameLeader} current={leaderAdmin.value?.names.find(n=>n.membershipId===renameLeader)} busy={busy} onSave={(firstName,lastName)=>void change(async()=>{
    const result=await factoryCall('leader-team-name',{organizationId:org,leaderId:renameLeader,firstName,lastName});
    setRenameLeader(undefined);return result;
   })}/>
   {notice.text&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
  </AgencyBookDrawer>}
  {confirm&&<AgencyBookDrawer title={confirm.label} closeLabel={c.close} busy={busy} onClose={()=>setConfirm(undefined)}>
   {confirm.detail&&<p>{confirm.detail}</p>}
   <button type="button" className="button button--primary" disabled={busy||!actionReady} onClick={()=>void change(confirm.run)}>{confirm.label}</button>
   {notice.text&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
  </AgencyBookDrawer>}
  {modal&&<AgencyBookDrawer title={actionLabel(modal)} closeLabel={c.close} busy={busy} onClose={()=>{setModal(undefined);setInvite(undefined);setInitial('');setValue('')}}>
   {invite?<div className="auth-form"><p>{ind('expires')}: {new Intl.DateTimeFormat(i18n.language,{dateStyle:'medium',timeStyle:'short'}).format(new Date(invite.expiresAt))}</p><label className="field-label">{ind('link')}<textarea readOnly rows={3} value={invite.url} onFocus={e=>e.target.select()}/></label>{button(c.copy,()=>void navigator.clipboard?.writeText(invite.url).then(()=>setNotice({text:c.copied,error:false})).catch(()=>issue(c.copyFailed)),!navigator.clipboard)}</div>:
   <form className="auth-form" onSubmit={e=>{e.preventDefault();void send()}}>
    {modal!=='create'&&<label className="field-label">{c.locations}<select required disabled={busy} value={formSite} onChange={e=>setFormSite(e.target.value)}>{sites.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label>}
    {(modal==='leader'||modal==='provision'&&!ownProvision)&&!linkReady&&<p>{c.inviteFirst}</p>}
    {modal==='provision'&&<><label className="field-label">{c.workers}<select value={ownProvision?'own':'agency'} disabled={busy} onChange={e=>setWorkerScope(e.target.value==='own'?'own':'agency')}><option value="own">{ownCopy.title}</option><option value="agency">{c.agencyWorkers}</option></select></label><p>{lc.hint}</p><p className="muted-copy">{tc.adminHint}</p><label className="field-label">{lc.email}<input type="email" autoComplete="off" required maxLength={254} disabled={busy} value={value} onChange={e=>setValue(e.target.value)}/></label>
     <label className="field-label">{lc.initial}<input type="password" autoComplete="new-password" required minLength={12} maxLength={72} disabled={busy} value={initial} onChange={e=>setInitial(e.target.value)}/></label></>}
    {modal==='leader'||modal==='worker'||modal==='provision'?<label className="field-label">{f('starts')}<input type="date" required disabled={busy} value={date} onChange={e=>setDate(e.target.value)}/></label>:
     <label className="field-label">{modal==='create'?f('siteName'):modal==='connect'?f('agencyNip'):ind('agencyCode')}<input required disabled={busy} inputMode={modal==='connect'?'numeric':'text'} autoComplete="off" maxLength={modal==='create'?120:modal==='connect'?10:64} value={value} onChange={e=>{setValue(e.target.value);operation.current=crypto.randomUUID()}}/></label>}
    <button className="button button--primary" disabled={busy||!allowed}>{actionLabel(modal)}</button>
   </form>}
   {notice.text&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
  </AgencyBookDrawer>}
  {section==='home'&&!admin&&<ForemanReviewPanel access={access} initial={hours.value} initialError={hours.error} preview/>}
  {section==='home'&&!admin&&<LeaderTeamPanel key={filterSite} access={access} hours={hours.value} initialSiteId={filterSite} dashboard/>}
 </section>;
}
