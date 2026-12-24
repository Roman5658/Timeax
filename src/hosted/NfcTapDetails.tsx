import {useTranslation} from 'react-i18next';
import './nfc-tap-details.css';

const copy={
 en:{taps:'NFC taps received (Warsaw time)',plan:'Suggested by schedule, not applied',start:'Start',end:'End'},
 pl:{taps:'Odczyty NFC (czas warszawski)',plan:'Sugestia z grafiku, niezastosowana',start:'Początek',end:'Koniec'},
 ru:{taps:'Касания NFC (время Варшавы)',plan:'Предложение по графику, не применено',start:'Начало',end:'Конец'},
 uk:{taps:'Дотики NFC (час Варшави)',plan:'Пропозиція за графіком, не застосовано',start:'Початок',end:'Кінець'},
} as const;
const offlineCopy={en:['Offline NFC','Received by server'],pl:['NFC bez internetu','Odebrano przez serwer'],ru:['NFC без интернета','Получено сервером'],uk:['NFC без інтернету','Отримано сервером']} as const;
const valid=(value:unknown):value is string=>typeof value==='string'&&
 /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(value)&&
 Number.isFinite(Date.parse(value));
export function NfcTapDetails({data}:{data:{nfcTaps?:unknown;nfcPlanProposal?:unknown;nfcOffline?:unknown}}){
 const {i18n}=useTranslation(),lang=i18n.resolvedLanguage||'pl';
 const c=copy[lang.split('-')[0] as keyof typeof copy]??copy.en;
 const taps=data.nfcTaps as {startAt?:unknown;endAt?:unknown}|undefined;
 const offline=data.nfcOffline as {startAt?:unknown;endAt?:unknown;startSource?:unknown;startReceivedAt?:unknown;endReceivedAt?:unknown}|undefined;
 const labels=offlineCopy[lang.split('-')[0] as keyof typeof offlineCopy]??offlineCopy.en;
 const plan=data.nfcPlanProposal as {startAt?:unknown;endAt?:unknown}|undefined;
 const clock=(timestamp:string,precise:boolean)=><time dateTime={timestamp}>{new Intl.DateTimeFormat(lang,{
  timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',
  ...(precise?{second:'2-digit' as const,fractionalSecondDigits:3 as const}:{})}).format(Date.parse(timestamp))}</time>;
 if(valid(offline?.startAt)&&valid(offline?.endAt)&&Date.parse(offline.startAt)<Date.parse(offline.endAt)){
  const mark=(label:string,at:string,received:unknown)=><div className="nfc-tap-details__mark">
   <strong className="nfc-tap-details__capture">{label}: {clock(at,true)}</strong>
   {valid(received)&&<div className="nfc-tap-details__receipt">{labels[1]}: {clock(received,true)}</div>}
  </div>;
  return <div className="nfc-tap-details muted-copy"><strong>{labels[0]}</strong>
   {mark(c.start,offline.startAt,offline.startSource==='offline'?offline.startReceivedAt:undefined)}
   {mark(c.end,offline.endAt,offline.endReceivedAt)}
  </div>;
 }
 if(!valid(taps?.startAt)||!valid(taps?.endAt)||Date.parse(taps.startAt)>=Date.parse(taps.endAt))return null;
 return <><div className="muted-copy"><strong>{c.taps}</strong><br/>
  {c.start}: {clock(taps.startAt,true)} · {c.end}: {clock(taps.endAt,true)}</div>
  {valid(plan?.startAt)&&<div className="muted-copy"><strong>{c.plan}</strong><br/>
   {c.start}: {clock(plan.startAt,false)}{valid(plan.endAt)&&<> · {c.end}: {clock(plan.endAt,false)}</>}</div>}</>;
}
