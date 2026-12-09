import {useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {factoryHoursCall} from './factory-timecards';
import {connectedTimeCopy} from './connected-time-copy';

export function ConnectedShiftConfirmation({organizationId,worksiteId,id,revision}:{organizationId:string;worksiteId:string;id:string;revision:number}){
 const {t,i18n}=useTranslation(),copy=connectedTimeCopy(i18n.language),anchor=useId();
 const [dispute,setDispute]=useState(false),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[finished,setFinished]=useState(false);
 const pending=useRef(false),operation=useRef<{key:string;id:string}|undefined>(undefined);
 async function save(action:'confirm'|'dispute'){
  if(pending.current||finished||action==='dispute'&&note.trim().length<2)return;
  const key=JSON.stringify([action,note.trim()]);
  if(operation.current?.key!==key)operation.current={key,id:crypto.randomUUID()};
  pending.current=true;setBusy(true);setError('');
  try{
   const result=await factoryHoursCall(organizationId,action,{worksiteId,id,revision,operationId:operation.current.id,...(action==='dispute'?{note:note.trim()}:{} )}) as {id?:unknown;revision?:unknown;state?:unknown};
   if(result.id!==id||result.revision!==revision+1||result.state!==(action==='confirm'?'ready':'disputed'))throw Error('uncertain');
   setFinished(true);setNote('');window.dispatchEvent(new Event('timeax-timecards-changed'));
  }catch(e){const key=e instanceof Error?e.message:'uncertain';setError(['login','denied','conflict','period-closed','invalid'].includes(key)?key:'uncertain');}
  finally{pending.current=false;setBusy(false);}
 }
 return <div aria-busy={busy}>
  <p>{finished?t('factoryHours.saved'):copy.confirmation}</p>
  {!finished&&<div className="form-actions"><button type="button" className="button button--primary button--small" disabled={busy} onClick={()=>void save('confirm')}>{t('factoryHours.confirm')}</button>
   <button type="button" className="button button--outline button--small" aria-expanded={dispute} aria-controls={anchor} disabled={busy} onClick={()=>setDispute(v=>!v)}>{t('factoryHours.dispute')}</button></div>}
  {dispute&&!finished&&<div id={anchor}><label className="field-label"><span>{t('factoryHours.disputeReason')}</span><small>{t('hostedPrivacy.noteHint')}</small><input type="text" maxLength={500} disabled={busy} value={note} onChange={e=>setNote(e.target.value)}/></label>
   <button type="button" className="button button--outline button--small" disabled={busy||note.trim().length<2} onClick={()=>void save('dispute')}>{t('team.send')}</button></div>}
  {error&&<p role="alert">{t('timecards.'+error)}</p>}
 </div>;
}
