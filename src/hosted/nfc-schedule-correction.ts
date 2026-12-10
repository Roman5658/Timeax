
import type {ShiftData} from './timecards.ts';

const instant=(value:unknown):value is string=>typeof value==='string'&&
 /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value));
const warsaw=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function local(timestamp:string){
 const parts=Object.fromEntries(warsaw.formatToParts(Date.parse(timestamp)).map(p=>[p.type,p.value]));
 return {date:parts.year+'-'+parts.month+'-'+parts.day,minute:parts.hour+':'+parts.minute};
}
/** Prefill only a server-proposed interval; no data is saved by this function. */
export function nfcScheduleCorrection(data:Pick<ShiftData,'localDate'|'startTime'|'endTime'|'endAt'|'nfcTaps'|'nfcPlanProposal'>){
 const {nfcTaps:taps,nfcPlanProposal:plan}=data;
 if(!instant(taps?.startAt)||!instant(taps?.endAt)||Date.parse(taps.startAt)>=Date.parse(taps.endAt)||
    !instant(plan?.startAt)||(plan.endAt!==null&&!instant(plan.endAt)))return undefined;
 const endAt=plan.endAt??data.endAt;
 if(!instant(endAt))return undefined;
 const duration=Date.parse(endAt)-Date.parse(plan.startAt);
 if(duration<=0||duration>=86400000)return undefined;
 const start=local(plan.startAt),end=local(endAt);
 const next=new Date(start.date+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
 if(start.date!==data.localDate||!(end.date===start.date||end.date===next.toISOString().slice(0,10))||
    (end.date!==start.date)!==(end.minute<start.minute)||end.minute===start.minute||
    start.minute===data.startTime&&end.minute===data.endTime)return undefined;
 return {startTime:start.minute,endTime:end.minute};
}

export const nfcScheduleCorrectionCopy=(lang:string|undefined)=>{
 const code=(lang??'pl').split('-')[0];
 const labels={
  pl:['Ustaw godziny z grafiku','Korekta zgodnie z grafikiem. Odczyty NFC pozostają bez zmian.'],
  ru:['Подставить время по графику','Время скорректировано по графику. Фактические касания NFC сохранены.'],
  uk:['Підставити час із графіка','Час скориговано за графіком. Фактичні дотики NFC збережено.'],
  en:['Use scheduled times','Times adjusted to the schedule. The original NFC taps are retained.'],
 } as const;
 return labels[code as keyof typeof labels]??labels.pl;
};
