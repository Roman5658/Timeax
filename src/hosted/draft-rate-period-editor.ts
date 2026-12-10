export type DraftRatePeriodEntry={from:string;rate:string};
export type DraftRateWindow={from:string;to:string};
const calendarDate=/^20\d\d-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/;
function calendarDay(value:string){
 if(!calendarDate.test(value))return;
 const day=new Date(value+'T00:00:00Z');
 return Number.isFinite(day.valueOf())&&day.toISOString().slice(0,10)===value?day:undefined;
}
export function shiftRateDay(value:string,offset:number){
 const day=calendarDay(value);if(!day)return;
 day.setUTCDate(day.getUTCDate()+offset);
 return day.toISOString().slice(0,10);
}
export function monthlyDraftRateWindow(source:{kind:string;factoryMonthly?:boolean;dateFrom:string;dateTo:string}|undefined):DraftRateWindow|undefined{
 if(source?.kind!=='factory'||source.factoryMonthly!==true||!source.dateFrom.endsWith('-01'))return;
 const start=calendarDay(source.dateFrom);if(!start)return;
 start.setUTCMonth(start.getUTCMonth()+1,0);
 return start.toISOString().slice(0,10)===source.dateTo?{from:source.dateFrom,to:source.dateTo}:undefined;
}
export function impliedPeriodEnd(entries:readonly DraftRatePeriodEntry[],index:number,window:DraftRateWindow){
 const from=entries[index]?.from;
 if(!from||!calendarDay(from)||from<window.from||from>window.to)return;
 if(index===entries.length-1)return window.to;
 const end=shiftRateDay(entries[index+1]?.from??'',-1);
 return end&&end>=from&&end<=window.to?end:undefined;
}
export const draftRatePeriodCopy={
 ru:{baseRate:"Основная ставка брутто, PLN/ч",baseThrough:"Основной период:",enable:"Добавить ставку за период",single:'Вернуться к одной ставке',add:'Добавить ещё ставку',start:'Действует с',end:'По',rate:'Ставка брутто, PLN/ч',period:'Период',remove:'Удалить период',hint:"На указанных датах действует ставка периода, в остальные дни месяца — основная. Учитываются только подтверждённые часы.",label:'Ставки по датам',pending:"Укажите основную ставку, даты и ставку для каждого периода. Периоды не должны пересекаться.",batch:'Ставки по датам сохраняются. Чтобы изменить их, откройте расчётку работника отдельно.'},
 pl:{baseRate:"Podstawowa stawka brutto, PLN/h",baseThrough:"Okres podstawowy:",enable:"Dodaj stawkę za okres",single:'Wróć do jednej stawki',add:'Dodaj kolejną stawkę',start:'Obowiązuje od',end:'Do',rate:'Stawka brutto, PLN/h',period:'Okres',remove:'Usuń okres',hint:"Stawka okresowa obowiązuje w podanych dniach; w pozostałe dni obowiązuje stawka podstawowa. Uwzględniamy tylko zatwierdzone godziny.",label:'Stawki według dat',pending:"Podaj stawkę podstawową, daty i stawkę każdego okresu. Okresy nie mogą się nakładać.",batch:'Stawki według dat pozostają bez zmian. Aby je zmienić, otwórz rozliczenie pracownika osobno.'},
 uk:{baseRate:"Основна ставка брутто, PLN/год",baseThrough:"Основний період:",enable:"Додати ставку за період",single:'Повернутися до однієї ставки',add:'Додати ще ставку',start:'Діє з',end:'До',rate:'Ставка брутто, PLN/год',period:'Період',remove:'Видалити період',hint:"На вказаних датах діє ставка періоду, у решту днів місяця — основна. Враховуються лише підтверджені години.",label:'Ставки за датами',pending:"Укажіть основну ставку, дати і ставку кожного періоду. Періоди не можуть перетинатися.",batch:'Ставки за датами не змінюються. Щоб їх змінити, відкрийте розрахунок працівника окремо.'},
 en:{baseRate:"Base gross hourly rate, PLN/h",baseThrough:"Base period:",enable:"Add a rate for a date range",single:'Return to one rate',add:'Add another rate',start:'Effective from',end:'Through',rate:'Gross hourly rate, PLN/h',period:'Period',remove:'Remove period',hint:"The range’s rate applies on those dates; the base rate applies on other days. Only approved hours are included.",label:'Rates by date',pending:"Enter the base rate and each range’s dates and rate. Ranges must not overlap.",batch:'Rates by date stay unchanged. Open the worker’s payslip separately to edit them.'},
};
export function getDraftRatePeriodCopy(language:string){return draftRatePeriodCopy[language.split('-')[0] as keyof typeof draftRatePeriodCopy]??draftRatePeriodCopy.en}
