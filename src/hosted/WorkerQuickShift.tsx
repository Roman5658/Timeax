import {useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {WorkerBreakFields} from './WorkerBreakFields';
import {breakShiftData,readWorkerBreak,validWorkerBreak,workerPaidMinutes} from './worker-break';
import {RightDrawer} from '../modules/workflows/components/RightDrawer';
import {elapsedShiftMinutes} from '../modules/workflows/domain/zoned-time';

import {timecardCall,minutesLabel} from './timecards';
import {factoryHoursCall} from './factory-timecards';
import {workerSaveStatus} from './worker-save-status';
import type {ShiftTemplate} from './team-workflow';
import {warsawTeamDay} from './team-communication';
import {workerShiftCopy} from './worker-shift-copy';
import {reviewCopy} from './WorkerReviewRequests';
import type {WorkerShiftSite} from './worker-shift-assignment';
import {connectedShiftDefaults,connectedShiftIssue,connectedShiftHasFutureEnd,connectedTimeFloor} from './connected-shift-window';
import {connectedTimeCopy} from './connected-time-copy';

export type QuickTemplate=ShiftTemplate['data'];
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);

function initialDraft(day:string,template?:QuickTemplate,site?:WorkerShiftSite){
 const times={localDate:day,startTime:template?.startTime??'06:00',endTime:template?.endTime??'14:00'};
 return {...(site?.source==='factory'&&!template?connectedShiftDefaults(day,times.startTime,times.endTime,site):times),comment:'',shiftBreak:readWorkerBreak(template)};
}

export function WorkerQuickShift({organizationId,sites,day,template,onClose,onSaved}:{
 organizationId:string;sites:WorkerShiftSite[];day:string;template?:QuickTemplate;onClose:()=>void;onSaved:(day:string,pending?:boolean,connectedState?:'provisional'|'recorded')=>void;
}){
 const {t,i18n}=useTranslation(),heading=useId(),copy=workerShiftCopy(i18n.language),modeCopy=connectedTimeCopy(i18n.language);
 const onlySite=sites.filter(s=>s.enabled).length===1?sites.find(s=>s.enabled):undefined;
 const [draft,setDraft]=useState(()=>initialDraft(day,template,onlySite));
 const [siteId,setSiteId]=useState(()=>onlySite?.id??'');
 const selectedSite=sites.find(s=>s.id===siteId&&s.enabled);
 const source=selectedSite?.source;
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const pending=useRef(false),operation=useRef(crypto.randomUUID());
 const update=(apply:(current:ReturnType<typeof initialDraft>)=>ReturnType<typeof initialDraft>)=>{setDraft(apply);operation.current=crypto.randomUUID();setNotice('')};
 const gross=elapsedShiftMinutes(draft.localDate,draft.startTime,draft.endTime,'Europe/Warsaw');
 const {shiftBreak}=draft;
 const dateIssue=selectedSite&&source==='factory'?connectedShiftIssue(draft,selectedSite,Date.now(),'worker'):'';
 const provisional=source==='factory'&&!dateIssue&&connectedShiftHasFutureEnd(draft);
 const timeFloor=connectedTimeFloor(selectedSite?.validFrom);
 const valid=!dateIssue&&draft.startTime!==draft.endTime&&validWorkerBreak(shiftBreak,gross);
 const paid=workerPaidMinutes(shiftBreak,gross);
 return <RightDrawer eyebrow={t('workflow.worker.quickEntry')} title={t('workflow.worker.newShift')} titleId={heading} onClose={onClose} busy={busy}>
  {requestClose=><form className="workflow-form worker-quick-entry-form" aria-busy={busy} onSubmit={async e=>{
   e.preventDefault();if(!valid||!selectedSite||pending.current)return;pending.current=true;setBusy(true);setNotice('');
   try{
    const call=source==='internal'?timecardCall:factoryHoursCall;
    const result=await call(organizationId,'create',{operationId:operation.current,worksiteId:selectedSite.id,localDate:draft.localDate,
     startTime:draft.startTime,endTime:draft.endTime,comment:draft.comment.replace(/[\r\n]+/g,' '),
     ...breakShiftData(shiftBreak)}) as {id?:unknown;revision?:unknown;saved?:unknown;state?:unknown;tentative?:unknown};
    if(source==='internal'&&result.state==='pending'&&uuid(result.id)){window.dispatchEvent(new Event('timeax-timecards-changed'));onSaved(draft.localDate,true);return}
    if(result.saved!==true||!uuid(result.id)||typeof result.revision!=='number'||!Number.isSafeInteger(result.revision)||result.revision<1)throw Error('uncertain');
    window.dispatchEvent(new Event('timeax-timecards-changed'));onSaved(draft.localDate,false,source==='factory'?(result.tentative===true||result.tentative===undefined&&provisional?'provisional':'recorded'):undefined);
   }catch(e){const message=(e as Error).message;setNotice(['login','denied','invalid','conflict','period-closed','assignment-required','outside-assignment-period','entry-mode'].includes(message)?message:'uncertain')}
   finally{pending.current=false;setBusy(false)}
  }}>
   <label className="field-label"><span>{t('timecards.site')}</span>
    {sites.length===1?<strong>{sites[0].name}</strong>:<select required value={siteId} disabled={busy} onChange={e=>{const next=sites.find(s=>s.id===e.target.value);setSiteId(e.target.value);if(!template&&next?.source==='factory')update(x=>({...x,...connectedShiftDefaults(x.localDate,x.startTime,x.endTime,next)}));else{operation.current=crypto.randomUUID();setNotice('')}}}>
     <option value="">{t('timecards.choose')}</option>{sites.map(site=><option key={site.id} value={site.id} disabled={!site.enabled}>{site.name}{!site.enabled?' · '+copy.manualUnavailable:''}</option>)}
    </select>}
   </label>
   <label className="field-label"><span>{t('workflow.fields.date')}</span><input type="date" required disabled={busy} value={draft.localDate} min={source==='factory'?timeFloor?.day:undefined} onChange={e=>{const day=e.target.value;update(x=>({...x,...(source==='factory'&&selectedSite&&!template?connectedShiftDefaults(day,x.startTime,x.endTime,selectedSite):{localDate:day})}))}}/></label>
   <label className="field-label"><span>{t('workflow.fields.start')}</span><input type="time" required disabled={busy} value={draft.startTime} onChange={e=>update(x=>({...x,startTime:e.target.value}))}/></label>
   <label className="field-label"><span>{t('workflow.fields.end')}</span><input type="time" required disabled={busy} value={draft.endTime} onChange={e=>update(x=>({...x,endTime:e.target.value}))}/></label>
   <WorkerBreakFields value={shiftBreak} onChange={value=>update(current=>({...current,shiftBreak:value}))}
    max={Number.isFinite(gross)?gross-1:1440} disabled={busy}/>
   <label className="field-label field-label--wide"><span>{t('workflow.fields.comment')}</span>
    <small className="muted-copy">{t('hostedPrivacy.noteHint')}</small>
    <textarea value={draft.comment} maxLength={500} disabled={busy} rows={2} onChange={e=>update(x=>({...x,comment:e.target.value}))}/>
   </label>
   <div className="duration-preview field-label--wide">
    <span><small>{t('workflow.fields.gross')}</small><strong>{valid?minutesLabel(gross):'—'}</strong></span>
    <span><small>{t('workflow.fields.breakDuration')}</small><strong>{shiftBreak.mode==='none'?t('workflow.breakReport.none'):shiftBreak.minutes>0?minutesLabel(shiftBreak.minutes):t('workflow.breakReport.paidBreakTemplate')}</strong></span>
    <span><small>{provisional?modeCopy.estimatedHours:t('workflow.fields.paid')}</small><strong>{valid?minutesLabel(paid):'—'}</strong></span>
   </div>
   {timeFloor&&<p className="muted-copy field-label--wide">{modeCopy.assignmentFrom} {timeFloor.day} {timeFloor.minute} (Europe/Warsaw).</p>}
   {dateIssue==='outside-assignment-period'&&<p className="notice-box field-label--wide" role="status">{copy.outsideAssignment}</p>}
   {dateIssue==='future-connected'&&<p className="notice-box field-label--wide" role="status">{modeCopy.future}</p>}
   {provisional&&<p className="notice-box field-label--wide" role="status">{workerSaveStatus(i18n.resolvedLanguage||i18n.language).estimate}</p>}
   {source==='internal'&&draft.localDate&&draft.localDate<warsawTeamDay()&&<p className="notice-box field-label--wide" role="status">{copy.pastDate}</p>}
   {source==='internal'&&draft.localDate>warsawTeamDay()&&<p className="notice-box field-label--wide" role="status">{reviewCopy(i18n.resolvedLanguage).future}</p>}
   {notice&&<p className="notice-box field-label--wide" role="alert">{notice==='assignment-required'?copy.assignmentChanged:notice==='outside-assignment-period'?copy.outsideAssignment:notice==='entry-mode'?copy.assignmentChanged:t('timecards.'+notice)}</p>}
   <div className="form-actions field-label--wide">
    <button type="submit" className="button button--primary" disabled={busy||!valid||!selectedSite}>{t('workflow.worker.submitShift')}</button>
    <button type="button" className="button button--quiet" disabled={busy} onClick={requestClose}>{t('common.cancel')}</button>
   </div>
  </form>}
 </RightDrawer>;
}
