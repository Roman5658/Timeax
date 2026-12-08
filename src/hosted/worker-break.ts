export type WorkerBreakMode='none'|'paid'|'unpaid';
export type WorkerBreak={mode:WorkerBreakMode;minutes:number};
type StoredBreak={breakTreatment:'paid'|'unpaid';breakMinutes:number};

export function readWorkerBreak(data?:StoredBreak):WorkerBreak {
 const minutes=data?.breakMinutes??0;
 return {mode:data?.breakTreatment==='paid'?'paid':minutes>0?'unpaid':'none',minutes};
}
export function breakTemplateData(value:WorkerBreak):StoredBreak {
 return {breakTreatment:value.mode==='paid'?'paid':'unpaid',breakMinutes:value.mode==='none'?0:value.minutes};
}
export function breakShiftData(value:WorkerBreak) {
 return {...breakTemplateData(value),breakStatus:value.mode==='none'?'not-reported':'taken'};
}
export function validWorkerBreak(value:WorkerBreak,gross:number,max=1440) {
 return Number.isInteger(gross)&&gross>0&&gross<=1440&&(value.mode==='none'||
  (Number.isInteger(value.minutes)&&value.minutes>=(value.mode==='unpaid'?1:0)&&value.minutes<gross&&value.minutes<=max));
}
export function workerPaidMinutes(value:WorkerBreak,gross:number) {
 return gross-(value.mode==='unpaid'?value.minutes:0);
}
export function templateShiftMinutes(start:string,end:string) {
 const minutes=(time:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(time)?Number(time.slice(0,2))*60+Number(time.slice(3)):NaN;
 return (minutes(end)-minutes(start)+1440)%1440;
}

