import {useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {FactoryHoursContext,FactoryShift} from './factory-timecards';
import {connectedShiftIssue,connectedShiftHasFutureEnd,connectedTimeFloor} from './connected-shift-window';
import {connectedTimeCopy} from './connected-time-copy';
import {workerShiftCopy} from './worker-shift-copy';
import {NfcTapDetails} from './NfcTapDetails';
import {foremanProvisionalAllowed} from './foreman-review-queue';
import {nfcScheduleCorrection,nfcScheduleCorrectionCopy} from './nfc-schedule-correction';

export function ForemanShiftInlineEditor({shift,name,assignment,busy,blocked=false,lockDate=false,allowPlannedEnd=false,plannedHint='',onCancel,onSave}:{
 shift:FactoryShift;name:string;assignment:FactoryHoursContext['assignments'][number];busy:boolean;blocked?:boolean;lockDate?:boolean;allowPlannedEnd?:boolean;plannedHint?:string;
 onCancel:()=>void;onSave:(body:Record<string,unknown>)=>void;
}){
 const {t,i18n}=useTranslation(),tt=(k:string)=>t('timecards.'+k),lang=i18n.resolvedLanguage||i18n.language||'pl';
 const d=shift.data;
 const [day,D]=useState(d.localDate),[start,S]=useState(d.startTime),[end,E]=useState(d.endTime),[pause,P]=useState(d.breakMinutes);
 const [paid,B]=useState(d.breakTreatment==='paid'),[comment,C]=useState(d.comment),[reason,R]=useState('');
 const op=useRef(crypto.randomUUID()),dirty=()=>{op.current=crypto.randomUUID()};
 const draftTime={localDate:day,startTime:start,endTime:end};
 const requestProvisional=allowPlannedEnd&&connectedShiftHasFutureEnd(draftTime)&&foremanProvisionalAllowed(draftTime,d.localDate);
 const error=connectedShiftIssue(draftTime,assignment,Date.now(),requestProvisional?'worker':'completed');
 const first=connectedTimeFloor(assignment.validFrom);
 const tooEarly=first&&(day<first.day||day===first.day&&start<first.minute);
 const earliest=({pl:'Najwcześniejszy początek na tym przydziale',ru:'Самое раннее начало по этому назначению',uk:'Найраніший початок за цим призначенням',en:'Earliest start for this assignment'} as Record<string,string>)[lang.split('-')[0]]??'Earliest start for this assignment';
 const proposed=nfcScheduleCorrection(d);
 const [applyLabel,applyReason]=nfcScheduleCorrectionCopy(lang);
 return <form className="notice-box auth-form" onSubmit={e=>{e.preventDefault();if(busy||blocked||error||reason.trim().length<2)return;
  onSave({worksiteId:shift.worksite_id,membershipId:shift.membership_id,id:shift.id,revision:shift.revision,operationId:op.current,
   localDate:day,startTime:start,endTime:end,breakStatus:pause===d.breakMinutes?d.breakStatus:pause?'taken':'not-taken',
   breakMinutes:pause,breakTreatment:paid?'paid':'unpaid',comment,reason:reason.trim(),...(requestProvisional?{allowProvisional:true}:{})})
 }}>
  <h3>{tt('correctTitle')} · {name}</h3>
  <NfcTapDetails data={d}/>
  {proposed&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>{D(d.localDate);S(proposed.startTime);E(proposed.endTime);R(applyReason);dirty()}}>{applyLabel}</button>}
  <label className="field-label">{tt('date')}<input type="date" autoFocus={!lockDate} required value={day} disabled={busy||lockDate} onChange={e=>{D(e.target.value);dirty()}}/></label>
  <div className="timecards-pair">
   <label className="field-label">{tt('start')}<input type="time" required value={start} disabled={busy} onChange={e=>{S(e.target.value);dirty()}}/></label>
   <label className="field-label">{tt('end')}<input type="time" required value={end} disabled={busy} onChange={e=>{E(e.target.value);dirty()}}/></label>
  </div>
  <p>{tt('overnight')} {tt('zone')}</p>
  <label className="field-label">{tt('break')}<input type="number" min="0" max="1439" required value={pause} disabled={busy} onChange={e=>{P(Number(e.target.value));dirty()}}/></label>
  <label className="timecards-check"><input type="checkbox" checked={paid} disabled={busy||!pause} onChange={e=>{B(e.target.checked);dirty()}}/>{tt('paidBreak')}</label>
  <label className="field-label">{tt('comment')}<input maxLength={500} value={comment} disabled={busy} onChange={e=>{C(e.target.value);dirty()}}/></label>
  <label className="field-label">{tt('reason')}<input maxLength={500} minLength={2} required value={reason} disabled={busy} onChange={e=>{R(e.target.value);dirty()}}/></label>
  <p className="muted-copy">{t('hostedPrivacy.noteHint')}</p>
  {!error&&requestProvisional&&plannedHint&&<p role="status">{plannedHint}</p>}
  {error&&<p role="status">{error==='outside-assignment-period'?tooEarly&&first?earliest+': '+first.day+' · '+first.minute:workerShiftCopy(lang).outsideAssignment:connectedTimeCopy(lang).future}</p>}
  <div className="form-actions"><button type="submit" className="button button--primary" disabled={busy||blocked||!!error||reason.trim().length<2}>{tt('saveCorrection')}</button>
   <button type="button" className="button button--outline" disabled={busy} onClick={onCancel}>{tt('cancel')}</button></div>
 </form>;
}
