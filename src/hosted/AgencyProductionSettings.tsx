import {stationaryNavigation} from './stationary-card-navigation-copy';
import {useEffect,useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {StationaryCardSettings} from './StationaryCardSettings';
import {getProductionCopy,getTimePlanCopy,getTimePlanEditorCopy,getTimePlanSaveAction,plannedModes,type PlannedTimeMode} from './agency-production-copy';

type Fields={name:string;address:string;description:string};
type ProductionIdentity={nip:string;address:string;addressKind:'location'|'organization'};
type SitePreferences=Fields&{organizationId:string;worksiteId:string;connected:boolean;plannedTimeMode:PlannedTimeMode|null;productionIdentity?:ProductionIdentity|null};
const productionIdentityCopy={
 ru:{title:'Реквизиты производства',location:'Адрес площадки',organization:'Адрес, указанный производством',notShared:'Производство не опубликовало NIP и адрес этой площадки.',note:'Адрес в заметках агентства'},
 pl:{title:'Dane zakładu',location:'Adres lokalizacji',organization:'Adres podany przez zakład',notShared:'Zakład nie udostępnił NIP-u i adresu tej lokalizacji.',note:'Adres w notatkach agencji'},
 uk:{title:'Реквізити виробництва',location:'Адреса майданчика',organization:'Адреса, вказана виробництвом',notShared:'Виробництво не опублікувало NIP і адресу цього майданчика.',note:'Адреса в нотатках агенції'},
 en:{title:'Production details',location:'Worksite address',organization:'Address shared by the company',notShared:'The company has not shared a NIP and address for this worksite.',note:'Address in the agency’s notes'},
};
const internalEntryCopy={ru:'Ручной режим разрешает назначенным работникам записывать свои смены. Во всех остальных режимах ручной ввод закрыт.',pl:'Tryb ręczny pozwala przypisanym pracownikom zapisywać własne zmiany. W pozostałych trybach nie można wpisywać zmian ręcznie.',uk:'Ручний режим дозволяє призначеним працівникам записувати свої зміни. В інших режимах ручне введення вимкнено.',en:'Manual mode lets assigned workers record their own shifts. Other modes disable manual entry.'};
const nfcPreviewCopy={
 pl:{title:'NFC — przygotowanie stanowiska',terminal:'Pracownik zbliża własną kartę do terminala w zakładzie i potwierdza rozpoczęcie lub zakończenie zmiany.',pending:'Rejestracja czasu przez telefon-terminal nie jest jeszcze dostępna. Podgląd nie zmienia zapisanej metody.',link:'Otwórz próbę NFC (bez zapisu godzin)'},
 en:{title:'NFC — prepare the worksite',terminal:'The worker taps their own card at the site terminal and confirms the shift start or end.',pending:'Recording time from a dedicated terminal is not yet available. This preview does not change the saved worksite method.',link:'Open NFC rehearsal (no work hours recorded)'},
 ru:{title:'NFC — подготовка на производстве',terminal:'Работник подносит свою карту к терминалу и подтверждает начало или конец смены.',pending:'Запись часов через телефон-терминал пока недоступна. Предпросмотр не меняет сохранённый режим.',link:'Открыть пробу NFC (без записи часов)'},
 uk:{title:'NFC — підготовка на виробництві',terminal:'Працівник підносить свою картку до термінала та підтверджує початок або кінець зміни.',pending:'Запис годин через телефон-термінал поки недоступний. Попередній перегляд не змінює збережений спосіб.',link:'Відкрити пробу NFC (без запису годин)'},
};

export function AgencyProductionSettings({organizationId,worksiteId,connected,form,suspended,onSaved,onBusy}:{
 organizationId:string;worksiteId:string;connected:boolean;form:boolean;suspended?:boolean;
 onSaved:(name:string)=>void;onBusy:(busy:boolean)=>void;
}){
 const {t,i18n}=useTranslation(),copy=getProductionCopy(i18n.resolvedLanguage);
 const modeCopy=getTimePlanCopy(i18n.resolvedLanguage),editorCopy=getTimePlanEditorCopy(i18n.resolvedLanguage),modeId=useId();
 const language=(i18n.resolvedLanguage??'en').split('-')[0] as keyof typeof internalEntryCopy;
 const modeHint=connected?editorCopy.stationaryConnected:(internalEntryCopy[language]??internalEntryCopy.en);
 const [mode,setMode]=useState<PlannedTimeMode|null>(null),[modeStatus,setModeStatus]=useState('');
 const identityCopy=productionIdentityCopy[language]??productionIdentityCopy.en;
 const nfcCopy=nfcPreviewCopy[language]??nfcPreviewCopy.en;
 const [settings,setSettings]=useState<SitePreferences>(),[draft,setDraft]=useState<Fields>({name:'',address:'',description:''});
 const [status,setStatus]=useState(''),[busy,setBusy]=useState(false),[attempt,retry]=useState(0);
 const submitting=useRef(false);
 const url='/api/agency-profile/'+organizationId+'/worksite/'+worksiteId;
 function verify(p:SitePreferences){
  if(p.organizationId!==organizationId||p.worksiteId!==worksiteId||p.connected!==connected||
   typeof p.name!=='string'||typeof p.address!=='string'||typeof p.description!=='string'||
   p.plannedTimeMode!==null&&!plannedModes.includes(p.plannedTimeMode))throw Error();
  return p;
 }
 useEffect(()=>{
  const c=new AbortController();setSettings(undefined);setStatus('');setModeStatus('');
  void fetch(url+'/context',{signal:c.signal,credentials:'same-origin',cache:'no-store',redirect:'error'}).then(async r=>{
   if(!r.ok)throw Error();return verify(await r.json());
  }).then(p=>{if(!c.signal.aborted){setSettings(p);setDraft(p);setMode(p.plannedTimeMode)}}).catch(()=>{if(!c.signal.aborted)setStatus('error')});
  return()=>c.abort();
 },[url,attempt,connected]);
 const changed=!!settings&&(['name','address','description'] as const).some(key=>draft[key].trim()!==settings[key]);
 function set(key:keyof Fields,value:string){setDraft(v=>({...v,[key]:value}));setStatus('')}
 async function save(){
  if(submitting.current||suspended||!settings||!changed||!connected&&!draft.name.trim())return;
  submitting.current=true;setBusy(true);onBusy(true);setStatus('');
  try{
   const r=await fetch(url+'/settings',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({name:draft.name,address:draft.address,description:draft.description})});
   if(!r.ok)throw Error();
   const p=verify(await r.json());
   setSettings(p);setDraft(p);onSaved(p.name);setStatus('saved');
  }catch{setStatus('error')}finally{setBusy(false);onBusy(false);submitting.current=false}
 }
 async function savePlan(){
  if(submitting.current||suspended||!settings||getTimePlanSaveAction(mode,settings.plannedTimeMode)!=='save')return;
  submitting.current=true;setBusy(true);onBusy(true);setModeStatus('');
  try{
   const r=await fetch(url+'/settings',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({plannedTimeMode:mode})});
   if(!r.ok)throw Error();
   const p=verify(await r.json());
   if(p.plannedTimeMode!==mode)throw Error();
   setSettings(p);setMode(p.plannedTimeMode);setModeStatus(connected&&settings.plannedTimeMode==='nfc_stationary'?'nfc-paused':'saved');
  }catch{setModeStatus('error')}finally{setBusy(false);onBusy(false);submitting.current=false}
 }
 if(!settings)return status==='error'
  ? <p role="alert">{copy.settingsError} <button className="button button--outline" type="button" onClick={()=>retry(v=>v+1)}>{copy.retry}</button></p>
  : <p role="status">{t('workspaceRead.checking')}</p>;
 const company=connected&&settings.productionIdentity!==undefined?<section className="notice-box" aria-label={identityCopy.title}>
  <h3>{identityCopy.title}</h3>
  {settings.productionIdentity?<dl><dt>NIP</dt><dd>{settings.productionIdentity.nip}</dd><dt>{identityCopy[settings.productionIdentity.addressKind]}</dt><dd>{settings.productionIdentity.address}</dd></dl>:<p>{identityCopy.notShared}</p>}
 </section>:null;
 if(!form)return <>{company}{settings.name&&connected||settings.address||settings.description||settings.plannedTimeMode?<dl className="notice-box">
  {settings.name&&connected&&<><dt>{copy.internalAlias}</dt><dd>{settings.name}</dd></>}
  {settings.address&&<><dt>{connected?identityCopy.note:t('workflow.production.address')}</dt><dd>{settings.address}</dd></>}
  {settings.description&&<><dt>{t('workflow.production.description')}</dt><dd className="agency-site-description">{settings.description}</dd></>}
  {settings.plannedTimeMode&&<><dt>{modeCopy.title}</dt><dd>{modeCopy[settings.plannedTimeMode]}</dd><dd>{modeHint}</dd></>}
 </dl>:null}</>;
 const cardSettings=<StationaryCardSettings key={url} organizationId={organizationId} worksiteId={worksiteId} connected={connected} showSetup={mode==='nfc_stationary'}
  language={language} disabled={busy||suspended} onMode={next=>{
    setMode(next);setSettings(current=>current?{...current,plannedTimeMode:next}:current);
    setModeStatus(connected&&next!==settings.plannedTimeMode&&next!=='nfc_stationary'?'nfc-paused':'');
  }}/>;
 const saveAction=getTimePlanSaveAction(mode,settings.plannedTimeMode);
 return <>{company}<form className="auth-form notice-box" onSubmit={e=>{e.preventDefault();void save()}} aria-busy={busy}>
  {connected&&<p className="muted-copy">{copy.connectedSettingsHint}</p>}
  <label className="field-label">{connected?copy.internalAlias:t('factoryEnrollment.siteName')}<input required={!connected} maxLength={120} value={draft.name} onChange={e=>set('name',e.target.value)} disabled={busy||suspended}/></label>
  <label className="field-label">{connected?identityCopy.note:t('workflow.production.address')}<input maxLength={240} value={draft.address} onChange={e=>set('address',e.target.value)} disabled={busy||suspended}/></label>
  <label className="field-label">{t('workflow.production.description')}<textarea rows={4} maxLength={1500} value={draft.description} onChange={e=>set('description',e.target.value)} disabled={busy||suspended}/></label>
  <button className="button button--primary" disabled={busy||suspended||!changed||!connected&&!draft.name.trim()}>{t('common.save')}</button>
  {status&&<p role={status==='error'?'alert':'status'}>{status==='saved'?copy.settingsSaved:copy.settingsError}</p>}
 </form>
 <form className="auth-form notice-box" aria-busy={busy} onSubmit={e=>{e.preventDefault();void savePlan()}}>
  <fieldset disabled={busy||suspended} aria-describedby={modeId+'-hint'}>
   <legend>{modeCopy.title}</legend>
   <p id={modeId+'-hint'} className="muted-copy">{modeHint}{connected&&<> {modeCopy.tenant}</>}</p>
   <div className="permission-checks">
    {plannedModes.filter(option=>option!=='nfc_terminal'||settings.plannedTimeMode==='nfc_terminal').map(option=><label className="checkbox-field" key={option}>
     <input type="radio" name={modeId} value={option} checked={option===mode} onChange={()=>{setMode(option);setModeStatus('')}}/>
     <span>{modeCopy[option]}<br/><small>{modeCopy[(option+'_hint') as keyof typeof modeCopy]}</small></span>
    </label>)}
   </div>
  </fieldset>
  <p role="status"><strong>{editorCopy.stored}:</strong> {settings.plannedTimeMode?modeCopy[settings.plannedTimeMode]:modeCopy.none}</p>
  {saveAction==='activate-card'&&<small>{editorCopy.stationaryPending}</small>}
  {mode==='nfc_stationary'&&settings.plannedTimeMode==='nfc_stationary'&&<p role="status">{editorCopy.stationarySaved}</p>}
  <div className="form-actions">
   {(mode!=='nfc_stationary'&&mode!=='nfc_terminal')&&<button type="submit" className="button button--primary" disabled={busy||suspended||saveAction!=='save'}>{modeCopy.save}</button>}
   {mode!==null&&<button className="button button--outline" type="button" disabled={busy||suspended} onClick={()=>{setMode(null);setModeStatus('')}}>{modeCopy.clear}</button>}
  </div>
  {modeStatus&&<p role={modeStatus==='error'?'alert':'status'}>{modeStatus==='nfc-paused'?editorCopy.stationaryPaused:modeStatus==='saved'?(connected?modeCopy.saved:editorCopy.worksiteSaved):copy.settingsError}</p>}
  {cardSettings}
  <details>
   <summary>{(stationaryNavigation[language]??stationaryNavigation.en)[1]}</summary>
   <section aria-labelledby={modeId+'-nfc-title'}>
   <h3 id={modeId+'-nfc-title'}>{nfcCopy.title}</h3>
   <p>{nfcCopy.terminal}</p>
   <p className="muted-copy" role="status">{nfcCopy.pending}</p>
   <a className="button button--outline" href="/nfc/demo/terminal.html?mode=terminal" target="_blank" rel="noopener noreferrer">{nfcCopy.link}</a>
   </section>
  </details>
 </form></>;
}
