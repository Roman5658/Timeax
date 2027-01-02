import {cacheEpoch,clearWorkerMonthCache} from './worker-month-cache';
import {OfflineNfcReviewPanel,useOfflineNfcReview} from './OfflineNfcReview';
import {BillingProfileSettings} from './BillingProfileSettings';
import {BillingProfileReminder} from './BillingProfileReminder';
import {isAgencySectionOffered} from './agency-menu-availability';
import {PublicNipSettings} from './PublicNipSettings';
import {BranchLocationAddress,CompanyLocations} from './CompanyLocations';
import {timesheetSenderName} from './timesheet-sender.ts';
import {ShiftReminderButton} from './ShiftReminderButton';
import {persistApprovedWorkerSession} from './worker-session';
import {HostedLoading,WorkspaceBootReady,WorkspaceSectionLoading,useWorkspaceBootPending} from "./HostedLoading";
import {scheduleCabinetPassiveWaves} from './cabinet-startup-waves';
import {writeWorkspaceHint,writeRememberedWorkspaceHint} from "./pwa-launch";
import {LaunchCabinetFeatures} from './launch-cabinet-features';
import type {CabinetFeatures} from '../modules/auth/registration/contract/registration-client';
import {WorkerTermsGate} from './WorkerTermsGate';
import {ForemanHoursProvider} from './ForemanHoursProvider';
import {WorkerFactoryHoursProvider} from './WorkerFactoryHoursProvider';
import {WorkerPasswordPanel} from './WorkerPasswordPanel';
import {PASSWORD_RESET_PATH} from './PasswordResetForm';
import {SubscriptionPreview,hostedSubscriptionCopy} from './SubscriptionPreview';
import {ownStaffCopy} from './own-staff-copy';
import {factoryCall} from './factory-enrollment';
import {AgencyProfile} from './AgencyProfile';
import {PersonalPayDrawer} from './PersonalPayDrawer';
import {personalHourlyRateKey} from './personal-hourly-rate.ts';
import {usePersonalHourlyRate} from './use-personal-hourly-rate';
import {PhonePushSettings} from './PhonePushSettings';
import {updateTimeaxAppBadge} from './app-icon-badge';
import {payNoticeCopy,usePayNotices} from './pay-notices';
import {useInbox} from './inbox';
import {factoryReceiptAnchor,factoryReceiptNoticeCopy} from './factory-receipt-notice.ts';
import {useAgencyApplications} from './agency-applications';
import {useBackdatedCards} from './BackdatedNoticeCard';
import {AgencyBackdatedShifts,agencyShiftPreviews,useBackdatedShifts} from './AgencyBackdatedShifts';
import {agencyJoinPreviews,useAgencyJoinCards,useAgencyJoinNotifications} from './AgencyJoinNotifications';
import type {FactoryRoleSection} from './FactoryRolePanel';
import {foremanHomeLinks} from './foreman-home-navigation';
import {foremanTimesheetCopy,foremanTimesheetDestination} from './foreman-timesheet-destination';
import {foremanReviewPath} from './foreman-review-queue';
import {ForemanAttendanceLink,ForemanAttendanceProvider} from './ForemanAttendanceDialog';
import {companyConnectionAnchor,companyConnectionNoticeText,placementRequestAnchor,placementNoticeText,useCompanyConnectionNotices} from './company-connection-notices';
import {MissingNfcEndPanel,missingEndAnchor,missingEndCopy,useMissingNfcEnds} from './MissingNfcEnd';
import {TeamBell,TeamPanel,type TeamSection} from './TeamWorkflow';
import {TeamContextProvider} from './team-workflow';
import {readWithRetry,TemporaryReadError} from './retry-read.ts';
import {useFactoryWorkerNotices,useForemanShiftNotices} from './factory-worker-notices.ts';
import {bellPreviewDestination,noticeDestination} from './notification-navigation.ts';

import { Bell, Building2, Calculator, CalendarDays, ClipboardCheck, ClipboardList, LayoutDashboard, Menu, MessageCircle, Settings2, UsersRound, X } from 'lucide-react';
import { Fragment, lazy, Suspense, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BrandMark } from '../components/BrandMark';
import {FirstStepsChecklist} from './RegistrationHelp';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ThemeToggle } from '../components/ThemeToggle';
import { createWorkingRegistrationClient } from '../modules/auth/registration/contract/registration-client';
import { MemberNamesProvider,useMemberNames } from './MemberNames';
import { PageHeading } from '../components/PageHeading';
import { AgencyWorkerPanel } from './WorkerEnrollmentPage';
import { loadWorkspaceAccess, type WorkspaceAccess, type WorkspaceResult } from './workspace-access';
import {useWorkerConnections} from './use-worker-connections';
import {shouldOfferAgencyJoin} from './worker-account-navigation';
import '../styles/hosted-cabinet.css';

const loadProductions=()=>import('./AgencyProductions');
const AccountantLinksManager=lazy(()=>import('./AccountantLinks').then(m=>({default:m.AccountantLinksManager})));
const AccountantShortcut=lazy(()=>import('./AccountantLinks').then(m=>({default:m.AccountantShortcut})));
const loadAgencyTimecards=()=>import('./AgencyTimecardsPanel');
const AgencyOverview=lazy(()=>import('./AgencyOverview').then(m=>({default:m.AgencyOverview})));
const loadWorkers=()=>import('./AgencyWorkersPanel');
const loadTimecards=()=>import('./TimecardsPage');
const loadFactoryTimecards=()=>import('./FactoryTimecardsPage');
const loadFactorySetup=()=>import('./FactoryEnrollmentPage');
const loadPayslips=()=>import('./PayslipsPage');
const loadWorkerHistory=()=>import('./WorkerShiftHistory');
const loadWorkerCalendar=()=>import('./WorkerCalendar');
const OwnStaffPanel=lazy(()=>import('./OwnStaffPanel').then(m=>({default:m.OwnStaffPanel})));
const loadFactoryRole=()=>import('./FactoryRolePanel');
const AgencyProductions=lazy(()=>loadProductions().then(m=>({default:m.AgencyProductions})));
const AgencyTimecardsPanel=lazy(()=>loadAgencyTimecards().then(m=>({default:m.AgencyTimecardsPanel})));
const AgencyWorkersPanel=lazy(()=>loadWorkers().then(m=>({default:m.AgencyWorkersPanel})));
const TimecardsPanel=lazy(()=>loadTimecards().then(m=>({default:m.TimecardsPanel})));
const FactoryTimecardsPanel=lazy(()=>loadFactoryTimecards().then(m=>({default:m.FactoryTimecardsPanel})));
const FactorySetupPanel=lazy(()=>loadFactorySetup().then(m=>({default:m.FactorySetupPanel})));
const PayslipsPanel=lazy(()=>loadPayslips().then(m=>({default:m.PayslipsPanel})));
const AiAssistant=lazy(()=>import('./AiAssistant').then(m=>({default:m.AiAssistant})));
const WorkerShiftHistory=lazy(()=>loadWorkerHistory().then(m=>({default:m.WorkerShiftHistory})));
const WorkerCalendar=lazy(()=>loadWorkerCalendar().then(m=>({default:m.WorkerCalendar})));
const FactoryRolePanel=lazy(()=>loadFactoryRole().then(m=>({default:m.FactoryRolePanel})));

type Section = TeamSection | FactoryRoleSection | 'timecards' | 'payslips' | 'subscription';
type Item = {section: Section; label: string; group: 'workspace'|'people'|'operations'|'communication'|'reports'|'account'; Icon: typeof LayoutDashboard};
const item = (section: Section, label: string, group: Item['group'], Icon: Item['Icon']): Item => ({section, label, group, Icon});
const communications=[item('messages','team.messages','communication',MessageCircle),item('notifications','nav.notifications','communication',Bell)];
const agencyMenu = [
 item('home','nav.agencyHome','workspace',LayoutDashboard),
 item('setup','nav.productions','people',Building2),
 item('workers','nav.workers','people',UsersRound),
 item('timecards','nav.timekeeping','operations',CalendarDays),
 item('schedule','team.schedule','operations',CalendarDays),
 ...communications,
 item('factory-timecards','factoryHours.title','reports',ClipboardList),
 item('payslips','canonicalPayslips.title','reports',ClipboardList),
 item('accountants','team.accountants','account',UsersRound),
 item('subscription','subscription','account',ClipboardList),
 item('settings','agencySettings.title','account',Settings2),
];
const workerMenu = [
 item('home','nav.workerHome','workspace',LayoutDashboard),
 item('timecards','nav.shifts','operations',CalendarDays),
 item('schedule','team.schedule','operations',CalendarDays),
 ...communications,
 item('payslips','canonicalPayslips.title','reports',ClipboardList),
];
const factoryWorkerMenu=[workerMenu[0],item('own-workers','nav.shifts','operations',ClipboardList),item('schedule','team.schedule','operations',CalendarDays),...communications];
const factoryMenu=[item('home','nav.factoryHome','workspace',LayoutDashboard),item('setup','workflow.factory.sections.agencies','people',Building2),
 item('workers','nav.workers','people',UsersRound),item('own-workers','nav.workers','people',UsersRound),item('teams','workflow.factory.leaders','people',UsersRound),item('notifications','nav.notifications','communication',Bell),item('subscription','subscription','account',ClipboardList),item('settings','workflow.factory.sections.settings','account',Settings2)];
const leaderMenu=[item('home','nav.leaderHome','workspace',LayoutDashboard),item('workers','nav.workers','people',UsersRound),
 item('factory-timecards','nav.timekeeping','operations',ClipboardList),item('schedule','nav.schedule','operations',CalendarDays),
 ...communications,item('timesheets','nav.monthlyTimesheets','reports',ClipboardList)];
const ownForemanMenu=[leaderMenu[0],item('workers','nav.workers','people',UsersRound),item('own-workers','nav.shifts','operations',ClipboardList),item('schedule','nav.schedule','operations',CalendarDays),...communications,item('timesheets','nav.monthlyTimesheets','reports',ClipboardList)];
function useOwnForemanScope(access:WorkspaceAccess|undefined){
 const launch=useContext(LaunchCabinetFeatures);
 const [resolved,R]=useState<{org:string;member:string;site:string;isOwn:boolean;canSendOwn:boolean;name?:string}|undefined>(()=>launch?.foremanScope);
 const org=access?.organization.id,member=access?.membership.id,site=access?.worksites[0]?.id;
 const foreman=access?.organization.kind==='factory'&&access.membership.role==='team_leader';
 useEffect(()=>{
  if(!foreman||!org||!member||!site)return;
  const abort=new AbortController();
  void factoryCall('leader-team-roster',{organizationId:org,worksiteId:site,rosterSummary:true},abort.signal).then(result=>{
   const v=result as {organizationId?:string;membershipId?:string;worksiteId?:string;workerScope?:string;canSendOwnTimesheets?:boolean;name?:unknown};
   const matched=v.organizationId===org&&v.membershipId===member&&v.worksiteId===site;
   if(!abort.signal.aborted)R({org,member,site,isOwn:matched&&v.workerScope==='own',canSendOwn:matched&&v.canSendOwnTimesheets===true,name:matched?timesheetSenderName(v.name):undefined});
  }).catch(()=>{if(!abort.signal.aborted)R({org,member,site,isOwn:false,canSendOwn:false})});
  return()=>abort.abort();
 },[foreman,org,member,site]);
 return foreman&&site?(resolved&&resolved.org===org&&resolved.site===site&&resolved.member===member?resolved:undefined):{isOwn:false,canSendOwn:false};
}
const hasProductionRole=(access:WorkspaceAccess)=>access.organization.kind==='factory'&&['factory_admin','team_leader'].includes(access.membership.role);
export function HostedCabinetRoute({organizationId, section, fallback}:{organizationId:string; section:Section; fallback:ReactNode}){
 const navigate=useNavigate(),{t}=useTranslation();
 const canonical=/^https:\/\/(?:www\.)?timeax\.pl$/.test(location.origin);
 const launch=useContext(LaunchCabinetFeatures);
 const initialFeatures=useRef(launch?.features);
 const initialAccess=useRef(launch?.access?.organization.id===organizationId?launch?.access:undefined);
 const [status,setStatus]=useState<WorkspaceResult|undefined>(()=>initialAccess.current?{state:"ready",value:initialAccess.current}:undefined),[profile,setProfile]=useState<CabinetFeatures|null|undefined>(()=>initialFeatures.current),[revision,retry]=useState(0);
 useEffect(()=>{
  if(revision===0&&initialAccess.current?.organization.id===organizationId)return;
  const controller=new AbortController();
  setStatus(undefined);
  void readWithRetry(async signal=>{
   const result=await loadWorkspaceAccess(organizationId,location.origin,window.fetch.bind(window),signal);
   if(result.state==='unavailable')throw new TemporaryReadError();
   return result;
  },controller.signal,1).then(result=>{
   if(!controller.signal.aborted)setStatus(result);
  },()=>{if(!controller.signal.aborted)setStatus({state:'unavailable'})});
  return()=>controller.abort();
 },[organizationId,revision]);
 useEffect(()=>{
  const controller=new AbortController();
  if(!canonical||revision===0&&initialFeatures.current)return;
  setProfile(undefined);
  void readWithRetry(async signal=>{
   const r=await fetch('/v1/session/timeax-email',{credentials:'same-origin',cache:'no-store',signal});
   if(r.status>=500)throw new TemporaryReadError();
   if(!r.ok)throw Error();
   const v=await r.json();
   if(v?.state!=='verified')return null;
   return {public:v.selfService===true,productions:v.agencyProductions===true,ops:Array.isArray(v.agencyOperations)?v.agencyOperations:[],logout:v.capabilities?.logout===true,...(typeof v.workerSessionCanUpgrade==='boolean'?{workerSessionCanUpgrade:v.workerSessionCanUpgrade}:{})};
  },controller.signal,1).then(v=>{if(!controller.signal.aborted)setProfile(v)},()=>{if(!controller.signal.aborted)setProfile(null)});
  return()=>controller.abort();
 },[canonical,organizationId,revision]);
 useEffect(()=>{
  if(!canonical||section!=='home')return;
  if(status?.state==='ready'&&status.value.organization.id===organizationId){
   const hint={organizationId,membershipId:status.value.membership.id};
   try{writeWorkspaceHint(window.sessionStorage,hint)}catch{/* Storage is optional. */}
   try{writeRememberedWorkspaceHint(window.localStorage,cacheEpoch(),hint)}catch{/* Optional remembered route. */}
  }
  if(status?.state==='login'||status?.state==='denied'){
   try{writeWorkspaceHint(window.sessionStorage)}catch{/* Storage is optional. */}
   try{writeRememberedWorkspaceHint(window.localStorage,cacheEpoch())}catch{/* Optional remembered route. */}
  }
 },[canonical,section,status,organizationId]);
 // Fetch the selected worker view's code while the consent check runs.
 // Its private reads still start only after the gate accepts this session.
 const agencyWorkerReady=status?.state==='ready'&&status.value.organization.kind==='agency'&&status.value.membership.role==='worker';
 useEffect(()=>{
  if(!agencyWorkerReady)return;
  const load=section==='home'?loadWorkerCalendar:section==='timecards'||section==='factory-timecards'?loadWorkerHistory:undefined;
  if(load)void load().catch(()=>{});
 },[agencyWorkerReady,section]);
 useEffect(()=>{if(status?.state==='login'||status?.state==='denied')void clearWorkerMonthCache()},[status?.state]);
 const foremanScope=useOwnForemanScope(status?.state==='ready'?status.value:undefined);
 if(!status||!foremanScope)return <HostedLoading phase={status?.state==='ready'?"role":"access"}/>;
 const ownForeman=foremanScope.isOwn;
 if(status.state==='unavailable'&&canonical)return <section className="notice-box" role="status"><p>{t('team.unavailable')}</p><button className="button button--outline" onClick={()=>retry(n=>n+1)}>{t('team.refresh')}</button></section>;
 if(status.state!=='ready')return fallback;
 const value=status.value,role=value.membership.role;
 if(!hasProductionRole(value)&&role!=='worker'&&!(value.organization.kind==='agency'&&role==='agency_admin'))return fallback;
 // Keep old worker bookmarks useful without exposing agency reports as worker navigation.
 if(role==='worker'&&value.organization.kind==='agency'&&section==='factory-timecards')return <Navigate replace to={'/workspace/'+organizationId+'/timecards'}/>;
 if(ownForeman&&section==='factory-timecards')return <Navigate replace to={'/workspace/'+organizationId+'/own-workers'}/>;
 if(role==='factory_admin'&&['factory-timecards','timecards','schedule','timesheets','payslips'].includes(section))return <Navigate replace to={'/workspace/'+organizationId}/>;
 const menu=role==='agency_admin'?agencyMenu:role==='factory_admin'?factoryMenu:role==='team_leader'?(ownForeman?ownForemanMenu:leaderMenu):value.organization.kind==='factory'?factoryWorkerMenu:workerMenu;
 if(!menu.some(entry=>entry.section===section)&&!(role==='factory_admin'&&section==='messages')&&!(role==='worker'&&(section==='absence'||value.organization.kind==='agency'&&section==='templates')))return fallback;
 const cabinet=<MemberNamesProvider key={status.value.membership.id} org={organizationId} enabled={!canonical||profile?.ops.includes('names')===true}
  prefetch={role==='worker'}><ForemanAttendanceProvider access={status.value}><HostedCabinet access={status.value} section={section} menu={menu} agencyProfile={profile} canonical={canonical} ownForeman={ownForeman} foremanName={'name' in foremanScope?foremanScope.name:undefined} canSendOwnTimesheets={foremanScope.canSendOwn} retryProfile={()=>retry(n=>n+1)}/></ForemanAttendanceProvider></MemberNamesProvider>;
 return status.value.membership.role==='worker'&&canonical
  ?<WorkerTermsGate key={value.organization.id+':'+value.membership.id} onSessionExpired={()=>{void clearWorkerMonthCache();navigate('/login',{replace:true})}}>
   <WorkerFactoryHoursProvider organizationId={value.organization.id} membershipId={value.membership.id}>{cabinet}</WorkerFactoryHoursProvider>
  </WorkerTermsGate>:role==='team_leader'&&canonical
  ?<ForemanHoursProvider organizationId={organizationId} membershipId={value.membership.id}>{cabinet}</ForemanHoursProvider>
  :cabinet;
}

function HostedCabinet({access,section,menu,agencyProfile,canonical,ownForeman,foremanName,canSendOwnTimesheets,retryProfile}:{access:WorkspaceAccess;section:Section;menu:Item[];agencyProfile:CabinetFeatures|null|undefined;canonical:boolean;ownForeman:boolean;foremanName?:string;canSendOwnTimesheets:boolean;retryProfile:()=>void}){
 const {t}=useTranslation();
 const where=useLocation(),navigate=useNavigate();
 const [menuOpen,setMenuOpen]=useState(false);
 const [overviewSite,setOverviewSite]=useState<string>();
 useEffect(()=>{if(section!=='home')setOverviewSite(undefined)},[section]);
 const agency=access.membership.role==='agency_admin';
 const factoryAdmin=access.membership.role==='factory_admin',foreman=access.membership.role==='team_leader';
 const production=hasProductionRole(access),worker=!agency&&!production;
 const agencyWorker=worker&&access.organization.kind==='agency';
 const payRateKey=agencyWorker?personalHourlyRateKey(access.organization.id,access.membership.id):undefined;
 const {rate:payRate,save:savePersonalRate}=usePersonalHourlyRate(payRateKey);
 const [payDrawer,setPayDrawer]=useState(false);
 // A verified, already durable session needs no extra POST on cabinet entry.
 const promoteSession=worker&&(!canonical||agencyProfile!==undefined)&&agencyProfile?.workerSessionCanUpgrade!==false;
 useEffect(()=>{
  if(!promoteSession)return;
  const c=new AbortController();void persistApprovedWorkerSession(c.signal);
  return()=>c.abort();
 },[promoteSession,access.membership.id]);
 const otherWorkerConnections=useWorkerConnections(worker&&!agencyWorker);
 const canJoinAgency=worker&&!agencyWorker&&shouldOfferAgencyJoin(otherWorkerConnections);
 const [agencyName,setAgencyName]=useState('');
 const publicAgency=agency&&agencyProfile?.public===true;
 useWorkspaceBootPending(canonical&&agency&&agencyProfile===undefined);
 const loadModules=!agency||agencyProfile?.public===false;
 const uses=(lane:string)=>loadModules||agencyProfile?.ops.includes(lane)===true;
 const notices=section==='notifications', communication=section==='messages'||notices;
 const root='/workspace/'+access.organization.id;
 const route=(id:Section)=>root+(id==='home'?'':'/'+id);
 const {i18n}=useTranslation();
 const home=t(menu[0].label),ownCopy=ownStaffCopy(i18n.resolvedLanguage);
 const staffViewParam=new URLSearchParams(where.search).get('view');
 const staffAdminView=factoryAdmin&&section==='own-workers'&&(staffViewParam==='hours'||staffViewParam==='pays'||staffViewParam==='nfc')?staffViewParam:undefined;
 const ownStaffViewLink=(view?:'hours'|'pays'|'nfc')=>route('own-workers')+(view?'?view='+view:'');
 const foremanAttendance=access.membership.role==='team_leader'&&section==='factory-timecards'&&new URLSearchParams(where.search).get('view')==='attendance';
 const leaderAttendanceLink=access.membership.role==='team_leader'?foremanHomeLinks(access,new URLSearchParams(where.search).get('site')??undefined).attendance:undefined;
 const foremanReview=access.membership.role==='team_leader'&&section==='factory-timecards'&&new URLSearchParams(where.search).get('view')==='review';
 const heading=foremanAttendance?'nav.attendanceSheet':foremanReview?'nav.foremanReview':menu.find(entry=>entry.section===section)?.label??(section==='templates'?'team.templates':section==='absence'?'team.absence':section==='messages'?'team.messages':menu[0].label);
 const org=access.organization.id;
 const waveScope=org+'/'+access.membership.id;
 const [passiveWave,setPassiveWave]=useState<{scope:string;value:number}>();
 useEffect(()=>scheduleCabinetPassiveWaves(value=>{
  setPassiveWave(current=>({scope:waveScope,value:current?.scope===waveScope?Math.max(current.value,value):value}));
 },(callback,delay)=>window.setTimeout(callback,delay),token=>window.clearTimeout(token)),[waveScope]);
 // An explicit visit to messages/notifications must never wait for the badge.
 useEffect(()=>{if(communication)setPassiveWave({scope:waveScope,value:3})},[waveScope,communication]);
 const wave=communication?3:passiveWave?.scope===waveScope?passiveWave.value:0;
 const applications=useAgencyApplications(publicAgency&&uses('worker')&&(wave>=2||section==='workers')?org:undefined);
 const applicationBell=(applications.rows??[]).map(a=>({anchor:'agency-application-'+a.application_id,title:t('workerEnrollment.newApplication'),summary:t('workerEnrollment.queue'),at:a.claimed_at,unread:true}));
 const showAgencyProfile=agency&&section==='settings'&&agencyProfile?.ops.includes('profile')===true;
 // The worker's main hours reads start before optional inbox and payslip badges.
 // Explicit opens and the underlying device push subscription are unchanged.
 const workerHoursLanding=agencyWorker&&(section==='home'||section==='timecards');
 const teamInbox=useInbox(org,access.membership.id,agencyProfile?.ops.includes('inbox')===true&&(!workerHoursLanding||wave>=2));
 const payEnabled=agencyWorker&&agencyProfile?.ops.includes('payNotices')===true;
 const pay=usePayNotices(org,access.membership.id,payEnabled&&(wave>=(workerHoursLanding?3:1)||section==='payslips'));
 const [openedPay,setOpenedPay]=useState<{org:string;membershipId:string;id:string}>();
 const {markRead:markPayslipRead}=pay;
 useEffect(()=>{
  if(payEnabled&&openedPay?.org===org&&openedPay.membershipId===access.membership.id)void markPayslipRead(openedPay.id);
 },[openedPay,payEnabled,org,access.membership.id,markPayslipRead]);
 const pc=payNoticeCopy(i18n.resolvedLanguage);
 const payBell=pay.rows.map(n=>({anchor:'payslip-'+n.id,title:pc.title,summary:pc.summary,at:n.at,unread:!n.read}));
 const inbox={...teamInbox,enabled:teamInbox.enabled||canonical&&!agencyProfile,busy:teamInbox.busy||pay.busy,failure:teamInbox.failure||pay.error,
  refresh:()=>{teamInbox.refresh();pay.refresh()},
  canSet:(anchor:string)=>anchor.startsWith('payslip-')?pay.rows.some(n=>'payslip-'+n.id===anchor):teamInbox.canSet(anchor),
  set:(anchor:string,state:Parameters<typeof teamInbox.set>[1])=>anchor.startsWith('payslip-')?pay.setState(anchor.slice(8),state):teamInbox.set(anchor,state),
  state:(anchor:string)=>anchor.startsWith('payslip-')?pay.rows.find(n=>'payslip-'+n.id===anchor)?.state??'active':teamInbox.state(anchor)};
 const needsLegacyFeeds=!teamInbox.enabled||teamInbox.loadFailed&&!teamInbox.data;
 const joins=useAgencyJoinNotifications(publicAgency&&uses('workerProvisioning')?org:undefined,needsLegacyFeeds);
 const backdated=useBackdatedShifts(publicAgency&&uses('timecards')&&uses('team')?org:undefined,needsLegacyFeeds);
 const joinEntries=inbox.data?.joins??joins.value?.entries??[];
 const shiftEntries=inbox.data?.backdated??backdated.feed?.notices??[];
 const joinCards=useAgencyJoinCards(async id=>{await joins.mark(id);inbox.refresh()});
 const openedJoin=useRef('');
 useEffect(()=>{
  if(!notices||!where.hash.startsWith('#agency-join-'))return;
  const id=where.hash.slice('#agency-join-'.length);
  if(!joinEntries.some(j=>j.id===id&&!j.read)||inbox.state('agency-join-'+id)!=='active')return;
  const key=where.key+'/'+org+'/'+id;
  if(openedJoin.current===key)return;
  openedJoin.current=key;
  void joinCards.read(id);
 },[section,where.key,where.hash,org,joinEntries,inbox,joinCards]);
 const shiftCards=useBackdatedCards(publicAgency&&notices&&uses('timecards')?org:undefined,()=>{backdated.refresh();inbox.refresh()});
 const requests=inbox.data?.requests??backdated.feed?.requests??[];
 const needsReview=inbox.data?requests.filter(e=>e.state==='pending').length:backdated.feed?.pending??0;
 const shiftFeed={notices:shiftEntries,requests,pending:needsReview,unread:backdated.feed?.unread??0};
 const bellEntries=[...agencyJoinPreviews({entries:joinEntries,unread:0},i18n.resolvedLanguage),...agencyShiftPreviews(shiftFeed,i18n.resolvedLanguage)];
 const connectionNotices=useCompanyConnectionNotices((publicAgency||factoryAdmin)&&agencyProfile?.productions===true&&(wave>=3||section==='setup'||section==='workers')?org:undefined);
 const connectionWords=companyConnectionNoticeText(i18n.resolvedLanguage);
 const placementBell=factoryAdmin?connectionNotices.placements.map(n=>({anchor:placementRequestAnchor(n.id),title:placementNoticeText(i18n.resolvedLanguage),summary:n.agencyName+' · '+n.siteName,at:n.createdAt,unread:true})):[];
 const connectionBell=connectionNotices.rows.map(n=>({anchor:companyConnectionAnchor(n.id),title:connectionWords.title,summary:n.siteName?n.name+' · '+n.siteName:n.name,at:n.createdAt,unread:true}));
 const workerFactoryBell=useFactoryWorkerNotices(agencyWorker&&access.worksites.length>0&&agencyProfile?.ops.includes('factoryTimecards')?org:undefined,access.membership.id,{new:t('factoryHours.needs-confirmation'),corrected:t('workflow.history.action.corrected')});
 const foremanReviewBell=useForemanShiftNotices(production&&!factoryAdmin&&access.worksites.length>0&&uses('factoryTimecards')?org:undefined,access.membership.id,t('factoryHours.needs-review'));
 const receiptWords=factoryReceiptNoticeCopy(i18n.resolvedLanguage);
 const receiptBell=publicAgency?(teamInbox.data?.factoryReceipts??[]).map(n=>({anchor:factoryReceiptAnchor(n.id),title:receiptWords.title,
  summary:[n.site,n.from===n.to?n.from:n.from+' – '+n.to].filter(Boolean).join(' · '),at:n.receivedAt,unread:!n.read})):[];
 const nfcEnds=useMissingNfcEnds((publicAgency||agencyWorker)&&uses('timecards')?org:undefined,!!publicAgency);
 const offlineNfc=useOfflineNfcReview(canonical&&(publicAgency||factoryAdmin||worker&&notices)?org:undefined,access.membership.role);
 const missingWords=missingEndCopy(i18n.resolvedLanguage);
 const missingBell=nfcEnds.rows.filter(n=>!!n.noticeAt&&(publicAgency||n.status==='approved'||n.status==='rejected')).map(n=>({
  anchor:missingEndAnchor(n.id),title:publicAgency?missingWords[n.status==='submitted'?14:15]:missingWords[n.status==='approved'?9:10],
  summary:n.site,at:n.noticeAt!,unread:true,
 }));
 const extraUnread=((publicAgency||factoryAdmin)?offlineNfc.pendingCount:0)+(publicAgency?nfcEnds.pendingCount:missingBell.length)+receiptBell.filter(n=>n.unread).length+foremanReviewBell.length+workerFactoryBell.filter(n=>inbox.state(n.anchor)==='active').length+placementBell.length+connectionBell.length+applicationBell.length+pay.rows.filter(n=>!n.read&&n.state==='active').length+needsReview+(inbox.data?bellEntries.filter(p=>!p.anchor.startsWith('earlier-shift-')&&p.unread&&inbox.state(p.anchor)==='active').length:(joins.value?.unread??0)+(backdated.feed?.unread??0));
 const externalNotices=notices?[...receiptBell.map(n=>({anchor:n.anchor,at:n.at,card:()=> <><h3>{n.title}</h3><p>{n.summary}</p><Link to={root+'/'+bellPreviewDestination(n)}>{receiptWords.open}</Link></>})),...foremanReviewBell.map(n=>({anchor:n.anchor,at:n.at,card:()=> <><h3>{n.title}</h3><p>{n.summary}</p><Link to={root+'/'+bellPreviewDestination(n)}>{t('timecards.open')}</Link></>})),...workerFactoryBell.map(n=>({anchor:n.anchor,at:n.at,card:()=> <><h3>{n.title}</h3><p>{n.summary}</p><Link to={root+'/'+noticeDestination(n.anchor,n.day)+'#'+n.anchor}>{t('timecards.open')}</Link></>})),...joinEntries.map(e=>({anchor:'agency-join-'+e.id,at:e.joinedAt,card:()=>joinCards.card(e)})),
  ...shiftEntries.map(e=>({anchor:'backdated-'+e.source+'-'+e.id,at:e.submittedAt,card:()=>shiftCards.card(e)})),
  ...connectionBell.map(n=>({anchor:n.anchor,at:n.at,card:()=> <><h3>{n.title}</h3><p>{n.summary}</p><Link to={route('setup')+'#'+n.anchor}>{connectionWords.open}</Link></>})),
 ...placementBell.map(n=>({anchor:n.anchor,at:n.at,card:()=> <><h3>{n.title}</h3><p>{n.summary}</p><Link to={route('workers')+'#'+n.anchor}>{connectionWords.open}</Link></>})),
 ...pay.rows.map(n=>({anchor:'payslip-'+n.id,at:n.at,card:()=> <><h3>{pc.title}</h3><p>{pc.summary}</p>
    <Link to={route('payslips')+'#payslip-'+n.id}>{pc.open}</Link></>}))]:[];
 const warmSection=(sectionId:string)=>{
  // Download only route code on intent; all protected reads still happen
  // inside the appropriate workspace and pass the normal authorization.
  const load=sectionId==='payslips'?loadPayslips:
   sectionId==='workers'?(publicAgency?loadWorkers:production?loadFactoryRole:undefined):
   sectionId==='setup'?(publicAgency?loadProductions:production?loadFactoryRole:loadFactorySetup):
   sectionId==='timecards'?(publicAgency?loadAgencyTimecards:worker?loadWorkerHistory:loadTimecards):
   sectionId==='factory-timecards'?(publicAgency?loadAgencyTimecards:production?loadFactoryRole:loadFactoryTimecards):
   sectionId==='home'?(agencyWorker?loadWorkerCalendar:production?loadFactoryRole:undefined):
   production&&['teams','settings','timesheets'].includes(sectionId)?loadFactoryRole:undefined;
  if(load)void load().catch(()=>{});
 };
 const [agencySearch]=useSearchParams();
 const foremanTimesheets=foreman&&section==='timesheets';
 const timesheetDestination=foremanTimesheetDestination(ownForeman,canSendOwnTimesheets,agencySearch.get('for'));
 const timesheetWords=foremanTimesheetCopy(i18n.resolvedLanguage);
 const [,setTimesheetSearch]=useSearchParams();
 function chooseTimesheetDestination(value:'own'|'agency'){
  if(value===timesheetDestination)return;
  setTimesheetSearch(old=>{const next=new URLSearchParams(old);next.set('for',value);return next;});
 }
 const unifiedHours=publicAgency&&(section==='timecards'||section==='factory-timecards');
 const directory=publicAgency&&section==='workers';
 const sectionOffered=(id:Section)=>!publicAgency||isAgencySectionOffered(id,uses);
 const visibleMenu=menu.filter(entry=>(entry.section!=='settings'||publicAgency||production)&&(!publicAgency||entry.section!=='factory-timecards')&&sectionOffered(entry.section));
 const {label,organizationLabel}=useMemberNames(worker?org:undefined);
 useEffect(()=>{
  if(!menuOpen)return;
  const dismiss=(e:KeyboardEvent)=>{if(e.key==='Escape')setMenuOpen(false)};
  window.addEventListener('keydown',dismiss);
  return()=>window.removeEventListener('keydown',dismiss);
 },[menuOpen]);
 return <TeamContextProvider org={org} membershipId={access.membership.id} enabled={uses('team')}><WorkspaceBootReady/><div className={'portal-layout hosted-cabinet portal-layout--'+(agency?'agency':production?(access.membership.role==='factory_admin'?'factory':'leader'):'worker')} data-worker-shortcut-surface={agencyWorker&&section==='home'?'cabinet':undefined} style={agencyWorker&&section==='home'?{position:'relative'}:undefined}>
  {menuOpen&&<button className="portal-sidebar-backdrop" type="button" aria-label={t('common.closeMenu')} onClick={()=>setMenuOpen(false)}/>}
  <aside id="hosted-cabinet-menu" className={'portal-sidebar'+(menuOpen?' is-open':'')}>
   <BrandMark/>
   <button className="portal-mobile-close" type="button" aria-label={t('common.closeMenu')} onClick={()=>setMenuOpen(false)}><X size={18}/></button>
   <div className="sidebar-divider"/>
   <nav className="portal-nav" aria-label={home}>
    {visibleMenu.map(({section:id,label,group,Icon},index)=><Fragment key={id}>
     {group!==visibleMenu[index-1]?.group&&<div className="portal-nav-group-label">{t('nav.groups.'+group)}</div>}
     {!(id==='factory-timecards'&&leaderAttendanceLink)&&<Link className={'portal-nav-link'+(id===section&&!foremanAttendance||unifiedHours&&id==='timecards'?' is-active':'')} aria-current={id===section&&!foremanAttendance||unifiedHours&&id==='timecards'?'page':undefined} to={route(id)} onPointerEnter={()=>warmSection(id)} onFocus={()=>warmSection(id)} onClick={()=>setMenuOpen(false)}><Icon size={17} aria-hidden="true"/><span>{id==='subscription'?hostedSubscriptionCopy(i18n.resolvedLanguage).title:id==='own-workers'?(worker?ownCopy.mine:ownCopy.title):t(label)}</span>{publicAgency&&id==='timecards'&&needsReview>0&&<span className="timeax-review-count" aria-label={t('team.notifications',{count:needsReview})}>{needsReview}</span>}{publicAgency&&id==='workers'&&applicationBell.length>0&&<span className="timeax-review-count" aria-label={t('workerEnrollment.queue')}>{applicationBell.length}</span>}{factoryAdmin&&id==='workers'&&placementBell.length>0&&<span className="timeax-review-count" aria-label={placementNoticeText(i18n.resolvedLanguage)}>{placementBell.length}</span>}</Link>}
      {id==='factory-timecards'&&leaderAttendanceLink&&<ForemanAttendanceLink className={'portal-nav-link'+(foremanAttendance?' is-active':'')} aria-current={foremanAttendance?'page':undefined}
       to={leaderAttendanceLink} onPointerEnter={()=>warmSection(id)} onFocus={()=>warmSection(id)} onClick={()=>setMenuOpen(false)}><ClipboardCheck size={17} aria-hidden="true"/><span>{t('nav.attendanceSheet')}</span></ForemanAttendanceLink>}
      {id==='factory-timecards'&&leaderAttendanceLink&&<Link className={'portal-nav-link'+(foremanReview?' is-active':'')} aria-current={foremanReview?'page':undefined} to={foremanReviewPath(access.organization.id)} onClick={()=>setMenuOpen(false)}><ClipboardList size={17} aria-hidden="true"/><span>{t('nav.foremanReview')}</span></Link>}
      </Fragment>)}
    {worker&&<><div className="portal-nav-group-label">{t('nav.groups.account')}</div><Link className="portal-nav-link" to="/account" state={{workspaceReturn:root}}><Settings2 size={17} aria-hidden="true"/><span>{t('nav.profile')}</span></Link>{agencyWorker&&<button type="button" className="portal-nav-link hosted-personal-pay-link" data-tour="personal-rate-menu" aria-haspopup="dialog" onClick={()=>{setMenuOpen(false);setPayDrawer(true)}}><Calculator size={17} aria-hidden="true"/><span>{t('personalPay.action')}</span></button>}{canJoinAgency&&<Link className="portal-nav-link" to="/register/worker" state={{workspaceReturn:root}}><Building2 size={17} aria-hidden="true"/><span>{t('workerEnrollment.join')}</span></Link>}<Link className="portal-nav-link" to="/register/worker?target=factory" state={{workspaceReturn:root}}><Building2 size={17} aria-hidden="true"/><span>{ownCopy.joinFactory}</span></Link></>}
   </nav>
   <div className="sidebar-spacer"/>
   <Link className="portal-nav-link" to="/support" onClick={()=>setMenuOpen(false)}>{t("common.support")}</Link>
   <div className="hosted-cabinet-sign-out"><CabinetSignOut allowedByCabinet={canonical?agencyProfile?.logout??false:undefined}/></div>
   <div className="sidebar-user"><span className="sidebar-avatar"><UsersRound size={16} aria-hidden="true"/></span><span><strong>{t('workspaceRead.'+access.membership.role)}</strong>{worker&&<small>{label(access.membership.id)}</small>}</span></div>
  </aside>
  <div className="portal-main-column">
   <header className="portal-topline">
    <div className="portal-topline-left">
     <button className="portal-mobile-menu" type="button" aria-controls="hosted-cabinet-menu" aria-label={t('common.openMenu')} aria-expanded={menuOpen} onClick={()=>setMenuOpen(true)}><Menu size={19}/></button>
     <div className="portal-breadcrumb"><span className="breadcrumb-dot"/>{foremanName||agencyName||home}</div>
     {section!=='settings'&&section!=='home'&&(publicAgency||factoryAdmin)&&agencyProfile?.ops.includes('locationCabinetsOnly')&&<BranchLocationAddress key={org} organizationId={org}/>}
    </div>
    <div className="portal-top-actions">{publicAgency&&section==='home'&&uses('team')&&uses('payroll')&&wave>=3&&<Suspense fallback={null}><AccountantShortcut org={org} enabled/></Suspense>}{uses('team')&&<div className='hosted-notification-controls'><TeamBell organizationId={org} inboxState={inbox} mirrorToAppIcon warmSection={warmSection} additionalUnread={extraUnread} additional={[...missingBell,...receiptBell,...foremanReviewBell,...workerFactoryBell,...placementBell,...connectionBell,...applicationBell,...payBell,...bellEntries]}/>{publicAgency&&<ShiftReminderButton key={org+access.membership.id} org={org} memberId={access.membership.id}/>} {(section==='home'||foreman)&&<PhonePushSettings key={org+access.membership.id}/>}</div>}
    {!showAgencyProfile&&<><LanguageSwitcher compact/><ThemeToggle/></>}</div>
   </header>
   <main className="portal-content">
    <PageHeading eyebrow={worker?organizationLabel(access.membership.id):undefined} title={section==='subscription'?hostedSubscriptionCopy(i18n.resolvedLanguage).title:section==='own-workers'?(worker?ownCopy.mine:ownCopy.title):foremanName&&section==='home'?home+' · '+foremanName:t(unifiedHours?'nav.timekeeping':heading)} />
    {section==='home'&&wave>=2&&(publicAgency||factoryAdmin)&&<BillingProfileReminder key={'invoice-reminder:'+org+access.membership.id} organizationId={org} membershipId={access.membership.id} settingsHref={route('settings')}/>}
    {section==='home'&&(publicAgency||factoryAdmin)&&agencyProfile?.ops.includes('locationCabinetsOnly')&&<CompanyLocations key={org} organizationId={org} home/>}
    {section==='home'&&(publicAgency||factoryAdmin)&&agencyProfile?.ops.includes('locationSiteSelection')&&<PublicNipSettings key={'nip-'+org} organizationId={org}/>}
    {canonical&&!agencyProfile&&(agency||communication)&&(agencyProfile===undefined?<HostedLoading compact/>:
     <section className="notice-box" role="status"><p>{t('team.unavailable')}</p><button className="button button--outline" onClick={retryProfile}>{t('team.refresh')}</button></section>)}
    <Suspense fallback={<WorkspaceSectionLoading/>}>
    {(agency||factoryAdmin)&&section==='subscription'&&<SubscriptionPreview key={org} kind={agency?'agency':'factory'} organizationId={org} namesEnabled={agency&&uses('names')}/>}
    {factoryAdmin&&section==='own-workers'&&<nav className="form-actions" aria-label={ownCopy.title}>
     <Link className={'button '+(!staffAdminView?'button--primary':'button--outline')} aria-current={!staffAdminView?'page':undefined} to={ownStaffViewLink()}>{t('nav.workers')}</Link>
     <Link className={'button '+(staffAdminView==='hours'?'button--primary':'button--outline')} aria-current={staffAdminView==='hours'?'page':undefined} to={ownStaffViewLink('hours')}>{t('nav.timekeeping')}</Link>
     <Link className={'button '+(staffAdminView==='pays'?'button--primary':'button--outline')} aria-current={staffAdminView==='pays'?'page':undefined} to={ownStaffViewLink('pays')}>{ownCopy.pays}</Link>
     <Link className={'button '+(staffAdminView==='nfc'?'button--primary':'button--outline')} aria-current={staffAdminView==='nfc'?'page':undefined} to={ownStaffViewLink('nfc')}>{ownCopy.nfc}</Link>
    </nav>}
    {foremanTimesheets&&<section className="dashboard-panel" aria-label={timesheetWords.title}>
     <div className="form-actions" role="group" aria-label={timesheetWords.title}>
      <button type="button" className={'button '+(timesheetDestination==='own'?'button--primary':'button--outline')} disabled={!ownForeman&&!canSendOwnTimesheets} aria-pressed={timesheetDestination==='own'} onClick={()=>chooseTimesheetDestination('own')}>{timesheetWords.own}</button>
      <button type="button" className={'button '+(timesheetDestination==='agency'?'button--primary':'button--outline')} disabled={ownForeman} aria-pressed={timesheetDestination==='agency'} onClick={()=>chooseTimesheetDestination('agency')}>{timesheetWords.agency}</button>
     </div>
     <p>{timesheetDestination==='own'?timesheetWords.ownHint:timesheetWords.agencyHint}</p>
     {(ownForeman||!canSendOwnTimesheets)&&<p className="muted-copy">{timesheetWords.restricted}</p>}
    </section>}
    {production&&section!=='subscription'&&!staffAdminView&&!communication&&!(foremanTimesheets&&timesheetDestination==='own')&&!(ownForeman&&['home','own-workers'].includes(section))&&(!['schedule','settings'].includes(section)||factoryAdmin)&&<FactoryRolePanel key={org+section} access={access} section={section as FactoryRoleSection} ownForeman={ownForeman} locations={agencyProfile?.ops.includes('locationSiteSelection')===true}/>}
    {access.organization.kind==='factory'&&(section==='own-workers'&&(!factoryAdmin||staffAdminView)||ownForeman&&section==='home'||foremanTimesheets&&timesheetDestination==='own')&&<OwnStaffPanel key={org+access.membership.id+(foremanTimesheets?'timesheets':staffAdminView??'')} organizationId={org} membershipId={access.membership.id} role={factoryAdmin?'factory_admin':foreman?'team_leader':'worker'} initialMode={foremanTimesheets?'sheets':staffAdminView}/>}
    {!sectionOffered(section)&&<Link className="button button--outline" to={route('home')}>{t('nav.agencyHome')}</Link>}

    {(notices&&(publicAgency||agencyWorker)&&nfcEnds.ready)&&<MissingNfcEndPanel org={org} agency={!!publicAgency}
      rows={notices&&!publicAgency?nfcEnds.rows.filter(r=>r.status==='approved'||r.status==='rejected'):nfcEnds.rows} refresh={nfcEnds.refresh} pendingCount={nfcEnds.pendingCount}/>}
    {(notices||!worker&&unifiedHours||factoryAdmin&&section==='own-workers')&&<OfflineNfcReviewPanel org={org} admin={!!(publicAgency||factoryAdmin)} rows={offlineNfc.rows} refresh={offlineNfc.refresh}/>}
    {publicAgency&&section==='accountants'&&uses('team')&&uses('payroll')&&<AccountantLinksManager key={org} org={org}/>}
    {uses('team')&&(!canonical||!!agencyProfile||!communication)&&(['messages','notifications','schedule','templates','absence'] as string[]).includes(section)&&<TeamPanel key={org+section} organizationId={org} section={section as TeamSection} inboxState={inbox} externalNotices={externalNotices}
     notificationExtras={notices?<>{joinCards.error&&<p role="alert">{joinCards.error}</p>}{shiftCards.failure&&<p role="alert">{t('team.closed')}</p>}</>:undefined}/>}
    {/* Both panels are siblings: distinguish their keys even within the same agency. */}
    {showAgencyProfile&&<AgencyProfile key={'profile:'+org} organizationId={org} onSaved={setAgencyName}/>}
    {(publicAgency||factoryAdmin)&&section==='settings'&&<BillingProfileSettings key={'invoice-profile:'+org} organizationId={org} kind={agency?'agency':'factory'}/>}
    {canonical&&section==='settings'&&(production||publicAgency)&&<section className="dashboard-panel" aria-label={t('factoryIndependent.passwordSetup')}>
     <h2>{t('factoryIndependent.passwordSetup')}</h2><p>{t('factoryIndependent.passwordSetupHint')}</p>
     <Link className="button button--outline" to={PASSWORD_RESET_PATH}>{t('factoryIndependent.passwordSetup')}</Link>
    </section>}
    {section==='settings'&&(publicAgency||factoryAdmin)&&agencyProfile?.ops.includes('locationCabinetsOnly')&&<CompanyLocations key={org} organizationId={org} siteSelection={agencyProfile?.ops.includes('locationSiteSelection')===true}/>}
    {!production&&section==='home'&&<>
     {publicAgency&&access.worksites.length===0&&<FirstStepsChecklist kind="agency" workersHref={route('workers')} setupHref={route('setup')}/>}
     {agencyWorker&&access.worksites.length===0&&<FirstStepsChecklist kind="worker"/>}
     {worker&&where.state?.offerWorkerPassword===true&&<WorkerPasswordPanel onDismiss={()=>navigate(where.pathname+where.search,{replace:true,state:null})}/>}
     {worker&&access.organization.kind==='factory'&&<section className="dashboard-panel"><h2>{ownCopy.mine}</h2><Link className="button button--primary" to={route('own-workers')}>{ownCopy.file}</Link>{agencyProfile?.ops.includes('team')&&<Link className="button button--outline" data-tour-element="absence-send" to={route('absence')}>{t('workflow.absence.reportButton')}</Link>}</section>}
     {agencyWorker&&<WorkerCalendar key={org+access.membership.id} organizationId={org} membershipId={access.membership.id} personalRate={payRate} missingEnds={nfcEnds.rows} refreshMissingEnds={nfcEnds.refresh}/>}
     <section className="dashboard-panel">
      <div className="panel-heading"><h2>{t('workspaceRead.worksites')}</h2></div>
      {access.worksites.length?<ul className="factory-summary-list hosted-site-list">{access.worksites.map(site=><li className="factory-summary-row" key={site.id}><span className="factory-summary-icon"><Building2 size={16} aria-hidden="true"/></span><strong>{publicAgency?<button type="button" className="hosted-site-overview-button" aria-haspopup="dialog" onClick={()=>setOverviewSite(site.id)}>{site.name}</button>:site.name}</strong></li>)}</ul>:<p>{t('workspaceRead.empty')}</p>}
     </section>
     {publicAgency&&nfcEnds.pendingCount>0&&<section className="dashboard-panel">
     <Link className="button button--outline" to={route('notifications')}>{missingWords[0]} <span className="timeax-review-count">{nfcEnds.pendingCount}</span></Link>
    </section>}
    {publicAgency&&<Suspense fallback={<WorkspaceSectionLoading/>}><AgencyOverview key={org+access.membership.id} org={org} member={access.membership.id} sites={access.worksites}
      productions={agencyProfile?.productions===true} names={uses('names')} internal={uses('timecards')} factory={uses('factoryTimecards')}
      teamEnabled={uses('team')} reviews={requests} reviewsReady={!!(inbox.data||backdated.feed)} messageStates={inbox.data?.states} selectedSite={overviewSite} onSelectSite={setOverviewSite}/></Suspense>}
     <div className="form-actions agency-overview-actions">{visibleMenu.filter(x=>x.section==='timecards'||x.section==='payslips'||x.section==='workers').map(x=><Link key={x.section} className="button button--outline button--small" to={route(x.section)}>{t(x.label)}</Link>)}</div>
    </>}
    {directory&&<AgencyWorkersPanel key={org+(agencySearch.get('site')??'')} organizationId={org} siteId={agencySearch.get('site')??undefined} initialSection={agencySearch.get('tab')==='applications'?'applications':'roster'} enrollmentEnabled={uses('worker')} applicationQueue={applications} provisioningEnabled={publicAgency&&uses('workerProvisioning')} productionsEnabled={agencyProfile?.productions===true} factoryHoursEnabled={uses('factoryTimecards')} timecardsEnabled={uses('timecards')} absencesEnabled={uses('team')} estimatesEnabled={publicAgency&&uses('estimates')} namesEnabled={uses('names')} lifecycleEnabled={uses('account')}/>}
    {!production&&!directory&&uses('worker')&&section==='workers'&&<AgencyWorkerPanel organizationId={org} verifiedAgency={publicAgency} namesEnabled={uses('names')} lifecycleEnabled={uses('account')}/> }
    {!production&&section==='setup'&&(publicAgency?<AgencyProductions key={org} organizationId={org} initialSites={access.worksites} enabled={agencyProfile?.productions===true} factoryInvites={uses('registration')} settingsEnabled={uses('profile')} namesEnabled={uses('names')} placementsEnabled={uses('factoryTimecards')}/>:loadModules?<FactorySetupPanel organizationId={org}/>:null)}
    {unifiedHours&&<AgencyTimecardsPanel key={section} organizationId={org} internalEnabled={uses('timecards')} factoryEnabled={uses('factoryTimecards')} estimatesEnabled={publicAgency&&uses('estimates')} payslipsEnabled={uses('payroll')} initialSource={section==='factory-timecards'?'factory':'internal'}
     onFactoryReceiptOpened={teamInbox.markFactoryReceiptRead}
     reviewPanel={<AgencyBackdatedShifts key={org} organizationId={org} feed={shiftFeed} refresh={()=>{backdated.refresh();inbox.refresh()}}/>}/>}
    {agencyWorker&&section==='timecards'&&<WorkerShiftHistory key={org+access.membership.id} organizationId={org} membershipId={access.membership.id}/>}
    {!worker&&!unifiedHours&&uses('timecards')&&section==='timecards'&&<TimecardsPanel organizationId={org} includeFactoryArchive={uses('factoryTimecards')}/>}
    {!worker&&!production&&!unifiedHours&&uses('factoryTimecards')&&section==='factory-timecards'&&<FactoryTimecardsPanel organizationId={org} readOnlyWorker={worker}/>}
    {uses('payroll')&&section==='payslips'&&<PayslipsPanel organizationId={org} showTitle={false} onPublicationOpened={agencyWorker?id=>setOpenedPay({org,membershipId:access.membership.id,id}):undefined}/>}
    </Suspense>
   </main>
  </div>

  {agencyWorker&&payDrawer&&<PersonalPayDrawer rate={payRate} onSave={savePersonalRate} onClose={()=>setPayDrawer(false)}/>}
  <Suspense fallback={null}><AiAssistant organizationId={org} section={section} role={access.membership.role} kind={access.organization.kind} menu={visibleMenu.map(x=>({section:x.section,label:x.section==='own-workers'?(worker?ownCopy.mine:ownCopy.title):t(x.label),path:route(x.section)}))} personalRate={payRate}/></Suspense>
 </div></TeamContextProvider>;
}


function CabinetSignOut({allowedByCabinet}:{allowedByCabinet?:boolean}){
 const {t}=useTranslation(),navigate=useNavigate();
 const client=useMemo(()=>createWorkingRegistrationClient(window.location.origin,window.fetch.bind(window),'existing'),[]);
 const [allowed,setAllowed]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>{
  if(allowedByCabinet!==undefined)return()=>pending.current?.abort();
  const controller=new AbortController();
  void client.context(controller.signal).then(scope=>{
   if(!controller.signal.aborted)setAllowed(scope?.state==='verified'&&scope.capabilities.logout);
  });
  return()=>{controller.abort();pending.current?.abort()};
 },[client,allowedByCabinet]);
 if(!(allowedByCabinet??allowed))return null;
 async function signOut(){
  if(pending.current)return;
  const controller=new AbortController();pending.current=controller;setBusy(true);setFailed(false);
  try{
   const ok=await client.logout(controller.signal);
   if(!controller.signal.aborted){if(ok){void updateTimeaxAppBadge(navigator,0);navigate('/login',{replace:true})}else setFailed(true)}
  }finally{if(!controller.signal.aborted){pending.current=null;setBusy(false)}}
 }
 return <><button className="button button--outline button--small" type="button" disabled={busy} onClick={()=>void signOut()}>{t('agencyProductions.signOut')}</button>{failed&&<span role="status">{t('workspaceRead.unavailable')}</span>}</>;
}
