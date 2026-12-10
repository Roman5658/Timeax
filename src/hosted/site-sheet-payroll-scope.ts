import type {SimpleSourceGroup} from './payslips-send.ts';

const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
export const validPayrollMonth=(month:unknown):month is string=>typeof month==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(month);
export type SiteSheetPayrollRequest={id:string;month:string};
export type SiteSheetPayrollWorkers={id:string;month:string;name:string;workerIds:readonly string[]};

export function siteSheetPayrollRequest(search:string):SiteSheetPayrollRequest|null|undefined{
 const query=new URLSearchParams(search);
 if(!query.has('siteSheet'))return undefined;
 const ids=query.getAll('siteSheet'),months=query.getAll('factoryMonth');
 return ids.length===1&&months.length===1&&uuid(ids[0])&&validPayrollMonth(months[0])&&!query.has('timecard')
  ?{id:ids[0],month:months[0]}:null;
}
export function siteSheetPayrollWorkers(saved:{id:string;organizationId:string;worksiteId:string;month:string;worksiteName:string;workerCount:number;
 snapshot:{organizationId:string;worksiteId:string;month:string;rows:readonly {membershipId:string}[]}},organizationId:string,request:SiteSheetPayrollRequest):SiteSheetPayrollWorkers{
 if(saved.id!==request.id||saved.month!==request.month||saved.organizationId!==organizationId||
  saved.snapshot.organizationId!==organizationId||saved.snapshot.worksiteId!==saved.worksiteId||saved.snapshot.month!==request.month||
  !saved.snapshot.rows.length||!saved.snapshot.rows.every(row=>uuid(row.membershipId)))throw Error('unavailable');
 const workerIds=[...new Set(saved.snapshot.rows.map(row=>row.membershipId))];
 if(workerIds.length!==saved.workerCount)throw Error('unavailable');
 return {id:request.id,month:request.month,name:saved.worksiteName,workerIds};
}

export function scopedPayrollWorkerIds(workerIds:readonly string[]):ReadonlySet<string>{
 return new Set(workerIds.length&&workerIds.every(uuid)?workerIds:[]);
}

/** This is a recipient filter. Never rebuild a payroll source from site rows. */
export function scopeCanonicalMonthPayroll(groups:SimpleSourceGroup[],requestedMonth:string|null,workerIds?:readonly string[]):SimpleSourceGroup[]{
 if(workerIds===undefined)return requestedMonth===null?groups:groups.filter(g=>g.factoryMonthly&&g.dateFrom.slice(0,7)===requestedMonth);
 if(!validPayrollMonth(requestedMonth))return [];
 const workers=scopedPayrollWorkerIds(workerIds),monthly=groups.filter(g=>g.kind==='factory'&&g.factoryMonthly&&g.dateFrom===requestedMonth+'-01');
 if(!workers.size||monthly.length!==1)return [];
 return monthly.map(group=>({...group,targets:group.targets.filter(target=>workers.has(target.source.workerKey))}));
}
export const siteSheetPayrollCopy={
 en:{heading:'Workers in this saved site timesheet',note:'Each payslip still uses all approved hours for that worker’s month, including other sites. This timesheet only chooses which workers you see.',loading:'Loading the saved site timesheet…',missing:'The saved site timesheet could not be verified.',monthRate:'Individual monthly rate',rateScope:'The rate goes into one worker’s monthly draft, including hours from other sites. It does not change the default rate or send the payslip.'},
 pl:{heading:'Pracownicy z zapisanej ewidencji zakładu',note:'Pasek obejmuje wszystkie zatwierdzone godziny pracownika w danym miesiącu, również z innych zakładów. Ewidencja zawęża tylko listę pracowników.',loading:'Wczytywanie zapisanej ewidencji zakładu…',missing:'Nie udało się potwierdzić zapisanej ewidencji zakładu.',monthRate:'Indywidualna stawka miesięczna',rateScope:'Stawka trafia do miesięcznego szkicu jednego pracownika, również dla godzin z innych zakładów. Nie zmienia stawki domyślnej i nie wysyła paska.'},
 ru:{heading:'Работники из сохранённого табеля',note:'В расчётку входят все подтверждённые часы работника за месяц, в том числе с других площадок. Табель ограничивает только список работников.',loading:'Загружаем сохранённый табель площадки…',missing:'Не удалось подтвердить сохранённый табель площадки.',monthRate:'Индивидуальная ставка за месяц',rateScope:'Ставка сохраняется в месячном черновике одного работника и действует также на часы с других площадок. Она не меняет ставку по умолчанию и не отправляет расчётку.'},
 uk:{heading:'Працівники зі збереженого табеля',note:'Розрахунковий листок охоплює всі підтверджені години працівника за місяць, зокрема з інших майданчиків. Табель лише обмежує список працівників.',loading:'Завантажуємо збережений табель майданчика…',missing:'Не вдалося підтвердити збережений табель майданчика.',monthRate:'Індивідуальна ставка за місяць',rateScope:'Ставка зберігається в місячній чернетці одного працівника й охоплює години з інших майданчиків. Вона не змінює стандартну ставку та не надсилає листок.'},
};
export function getSiteSheetPayrollCopy(language:string){return siteSheetPayrollCopy[language.split('-')[0] as keyof typeof siteSheetPayrollCopy]??siteSheetPayrollCopy.en}
