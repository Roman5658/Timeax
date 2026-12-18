import {applicableEstimate} from './worker-pay-estimate-form.ts';
import type {PayEstimateSetting} from './pay-estimate-settings.ts';
import type {TimecardReport} from './timecard-document.ts';
const amount=(v:string,max:number)=>{
 const clean=v.trim().replace(',','.');
 if(!/^\d{1,8}(?:\.\d{1,2})?$/.test(clean))return;
 const [whole,fraction='']=clean.split('.');
 const result=100*Number(whole)+Number(fraction.padEnd(2,'0'));
 return result<=max?result:undefined;
};
export type ReceiptWageInput={rate:string;deduction:string};
export type ReceiptWageValues={rateCents:number;paidMinutes:number;grossCents:number;deductionCents?:number;netCents?:number};
export type ReceiptWagePreview={snapshot:TimecardReport;byWorker:ReadonlyMap<string,ReceiptWageValues>};
export function receiptWageValues(paidMinutes:number,{rate,deduction}:ReceiptWageInput):ReceiptWageValues|undefined{
 const rateCents=amount(rate,1_000_000);
 if(!rateCents||!Number.isSafeInteger(paidMinutes)||paidMinutes<=0||paidMinutes>527040)return;
 const grossCents=Number((BigInt(rateCents)*BigInt(paidMinutes)+30n)/60n);
 const deductionCents=amount(deduction,grossCents);
 return {rateCents,paidMinutes,grossCents,...(deductionCents===undefined?{}:{deductionCents,netCents:grossCents-deductionCents})};
}
export function receiptWagePreview(snapshot:TimecardReport,inputs:ReadonlyMap<string,ReceiptWageInput>):ReceiptWagePreview|undefined{
 if(snapshot.source!=='connected-factory'||snapshot.status!=='received')return;
 const totals=new Map<string,number>(),seen=new Set<string>();
 for(const row of snapshot.rows){
  if(seen.has(row.id)||!Number.isSafeInteger(row.data.paidMinutes)||row.data.paidMinutes<0)return;
  seen.add(row.id);
  totals.set(row.membershipId,(totals.get(row.membershipId)??0)+row.data.paidMinutes);
 }
 const byWorker=new Map<string,ReceiptWageValues>();
 for(const [member,paidMinutes] of totals){
  const input=inputs.get(member),value=input&&receiptWageValues(paidMinutes,input);
  if(value)byWorker.set(member,value);
 }
 return byWorker.size?{snapshot,byWorker}:undefined;
}
const words={
 ru:['Предварительный расчёт','Только для этого табеля и Excel. Ничего не сохраняется в расчётных листках. Введённые ставки действуют до обновления страницы или перехода в другой раздел.','Работник','Оплачиваемое время','Ставка брутто, PLN/ч','Удержания, PLN','Брутто, PLN','К выплате (нетто), PLN','Для нетто укажи удержания или введи 0, если их нет.','Введи удержания от 0 до суммы брутто.'],
 pl:['Wstępne rozliczenie','Tylko w tej ewidencji i pliku Excel. Nie zmienia pasków wynagrodzeń. Stawki pozostają do odświeżenia strony lub przejścia do innej sekcji.','Pracownik','Czas płatny','Stawka brutto, PLN/h','Potrącenia, PLN','Brutto, PLN','Do wypłaty (netto), PLN','Wpisz potrącenia lub 0, jeśli ich nie ma.','Wpisz potrącenia od 0 do kwoty brutto.'],
 uk:['Попередній розрахунок','Тільки для цього табеля та Excel. Не змінює розрахункові листки. Ставки діють до оновлення сторінки або переходу в інший розділ.','Працівник','Оплачуваний час','Ставка брутто, PLN/год','Утримання, PLN','Брутто, PLN','До виплати (нетто), PLN','Вкажи утримання або введи 0, якщо їх немає.','Вкажи утримання від 0 до суми брутто.'],
 en:['Preliminary pay','For this timesheet and Excel only. It does not change payslips. Rates are cleared when you refresh or leave this section.','Worker','Paid time','Gross rate, PLN/h','Deductions, PLN','Gross, PLN','Payable (net), PLN','Enter deductions or 0 if none.','Enter deductions from 0 to the gross amount.'],
} as const;
export const receivedWageWords=(locale:string)=>words[locale.split('-')[0] as keyof typeof words]??words.en;

/** In-memory drafts follow one exact received document, never a site/month rollup. */
export function receiptWageScope(snapshot:TimecardReport,receiptId:string){
 if(snapshot.source!=='connected-factory'||snapshot.status!=='received')return;
 return JSON.stringify([snapshot.organizationId,snapshot.worksiteId,receiptId,snapshot.dateFrom,snapshot.dateTo,
  snapshot.rows.map(r=>[r.id,r.membershipId,r.revision,r.data.localDate,r.data.startAt,r.data.endAt,r.data.paidMinutes]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
}


export function receiptSingleRateMonth(snapshot:TimecardReport){
 const from=snapshot.dateFrom.slice(0,7);
 return snapshot.source==='connected-factory'&&snapshot.status==='received'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(from)&&
  snapshot.dateTo.slice(0,7)===from&&snapshot.rows.every(row=>row.data.localDate.startsWith(from+'-'))?from:undefined;
}
/** Rates match the authorized worker and report month. Per-receipt deductions are never shared. */
export function receiptInputsFromSharedRates(snapshot:TimecardReport,settings:readonly PayEstimateSetting[],drafts:ReadonlyMap<string,ReceiptWageInput>){
 const result=new Map<string,ReceiptWageInput>(),month=receiptSingleRateMonth(snapshot);
 if(!month)return result;
 for(const workerId of new Set(snapshot.rows.map(row=>row.membershipId))){
  const term=applicableEstimate(settings,workerId,month);
  if(term?.basis==='gross')result.set(workerId,{rate:(term.rateCents/100).toFixed(2),deduction:drafts.get(workerId)?.deduction??''});
 }
 return result;
}
