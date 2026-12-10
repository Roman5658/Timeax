import {createContext,lazy,Suspense,useContext,useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {Link,useLocation,type LinkProps} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {X} from 'lucide-react';
import type {WorkspaceAccess} from './workspace-access';
import './foreman-attendance.css';

const AttendancePanel=lazy(()=>import('./FactoryTimecardsPage').then(m=>({default:m.FactoryTimecardsPanel})));
type Selection={site?:string;day?:string;locationKey:string};
type OpenAttendance=(to:string)=>boolean;
const Context=createContext<OpenAttendance|undefined>(undefined);
export const useOpenForemanAttendance=()=>useContext(Context);

export function ForemanAttendanceLink({to,onClick,...props}:Omit<LinkProps,'to'>&{to:string}){
 const open=useOpenForemanAttendance();
 return <Link {...props} to={to} aria-haspopup={open?'dialog':undefined} onClick={event=>{
  if(!event.defaultPrevented&&event.button===0&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey&&(!props.target||props.target==='_self')&&open?.(to))event.preventDefault();
  onClick?.(event);
 }}/>;
}

export function ForemanAttendanceProvider({access,children}:{access:WorkspaceAccess;children:ReactNode}){
 const [selection,setSelection]=useState<Selection>(),{key}=useLocation();
 const enabled=access.organization.kind==='factory'&&access.membership.role==='team_leader';
 const base='/workspace/'+access.organization.id+'/factory-timecards';
 return <Context.Provider value={!enabled?undefined:to=>{
  const [path,query]=to.split('?');
  const params=new URLSearchParams(query?.split('#')[0]);
  if(path!==base||params.get('view')!=='attendance')return false;
  const site=access.worksites.find(s=>s.id===params.get('site'))?.id;
  const date=params.get('day')??'';
  setSelection({site,day:/^\d{4}-\d{2}-\d{2}$/.test(date)?date:undefined,locationKey:key});
  return true;
 }}>
  {children}
  {enabled&&selection?.locationKey===key&&<AttendanceDialog access={access} selection={selection} onClose={()=>setSelection(undefined)}/>}
 </Context.Provider>;
}

function AttendanceDialog({access,selection,onClose}:{access:WorkspaceAccess;selection:Selection;onClose:()=>void}){
 const {t}=useTranslation(),title=useId(),popup=useRef<HTMLDialogElement>(null),[busy,setBusy]=useState(false);
 const locked=useRef(false);
 useEffect(()=>{
  const dialog=popup.current;
  if(!dialog)return;
  const opener=document.activeElement instanceof HTMLElement?document.activeElement:null;
  dialog.showModal();
  return()=>{if(dialog.open)dialog.close();if(opener?.isConnected&&opener.getClientRects().length)opener.focus()};
 },[]);
 function close(){if(!locked.current)onClose()}
 return <dialog ref={popup} className="foreman-attendance-dialog" aria-labelledby={title} onCancel={event=>{event.preventDefault();close()}}>
  <header className="foreman-attendance-dialog__header">
   <h2 id={title}>{t('nav.attendanceSheet')}</h2>
   <button type="button" className="icon-button" disabled={busy} onClick={close} aria-label={t('common.close')} autoFocus><X size={20} aria-hidden="true"/></button>
  </header>
  <div className="foreman-attendance-dialog__body">
   <Suspense fallback={<p role="status">{t('timecards.checking')}</p>}>
    <AttendancePanel organizationId={access.organization.id} expectedRole="team_leader" expectedMembershipId={access.membership.id}
     leaderSection="hours" initialSiteId={selection.site} initialAttendanceDay={selection.day} embeddedAttendance
     onAttendanceBusy={state=>{locked.current=state;setBusy(state)}}/>
   </Suspense>
  </div>
 </dialog>;
}
