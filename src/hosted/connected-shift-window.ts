import {nextLocalDate,zonedDateTime} from '../modules/workflows/domain/zoned-time.ts';

const zone='Europe/Warsaw';
const dateFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const clockFormat=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
type DraftTime={localDate:string;startTime:string;endTime:string};
type Bounds={validFrom?:string|null;validUntil?:string|null};

export function connectedTimeFloor(validFrom:string|undefined|null){
 const floor=Date.parse(validFrom??'');
 if(!Number.isFinite(floor))return undefined;
 const first=new Date(Math.ceil(floor/60_000)*60_000);
 return {day:dateFormat.format(first),minute:clockFormat.format(first)};
}

export function connectedShiftIssue({localDate,startTime,endTime}:DraftTime,{validFrom,validUntil}:Bounds,now=Date.now(),entry:'completed'|'worker'|'foreman'='completed'){
 const from=zonedDateTime(localDate,startTime,zone).valueOf();
 const until=zonedDateTime(endTime<startTime?nextLocalDate(localDate):localDate,endTime,zone).valueOf();
 if(!Number.isFinite(from)||!Number.isFinite(until)||until<=from)return 'invalid';
 const floor=Date.parse(validFrom??''),ceiling=Date.parse(validUntil??'');
 if(Number.isFinite(floor)&&from<floor||Number.isFinite(ceiling)&&until>ceiling)return 'outside-assignment-period';
 if(entry==='foreman')return localDate>dateFormat.format(new Date(now))?'future-connected':until-from>86_400_000?'invalid':'';
 // Workers may submit today's and tomorrow's self-entries before its start; it is still an estimate.
 // Foreman attendance and corrections to actual hours still require a finished shift.
 if(from>now&&(entry!=='worker'||localDate>nextLocalDate(dateFormat.format(new Date(now)))))return 'future-connected';
 if(entry==='completed'&&until>now)return 'future-connected';
 return '';
}

export function connectedShiftHasFutureEnd({localDate,startTime,endTime}:DraftTime,now=Date.now()){
 const from=zonedDateTime(localDate,startTime,zone).valueOf();
 const until=zonedDateTime(endTime<startTime?nextLocalDate(localDate):localDate,endTime,zone).valueOf();
 return Number.isFinite(from)&&Number.isFinite(until)&&from<until&&now<until;
}

export function connectedShiftDefaults(day:string,startTime:string,endTime:string,bounds:Bounds,now=Date.now()){
 const current={localDate:day,startTime,endTime};
 const first=connectedTimeFloor(bounds.validFrom);
 const endMinute=clockFormat.format(new Date(Math.floor(now/60_000)*60_000));
 if(day!==dateFormat.format(new Date(now)))return current;
 if(first?.day===day&&startTime<first.minute&&endMinute>first.minute)
  return {...current,startTime:first.minute,endTime:endTime>first.minute&&endTime<=endMinute?endTime:endMinute};
 return current;
}
