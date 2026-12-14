import type {Snapshot} from './timecards.ts';
import type {TimecardReport} from './timecard-document.ts';

type ResultRow={gross:number;net:number};
export type IssuedArchiveAmounts=Readonly<{archive:Snapshot;sourceId:string;amounts:ReadonlyMap<string,ResultRow>}>;
const id=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
export function exactInternalMonthArchive(snapshot:TimecardReport):snapshot is Snapshot{
 if(snapshot.source!=='internal-agency'||snapshot.status!=='archived'||snapshot.version!==1||snapshot.timeZone!=='Europe/Warsaw'||
  !id(snapshot.organizationId)||!id(snapshot.worksiteId)||!/^20\d\d-(0[1-9]|1[0-2])-01$/.test(snapshot.dateFrom))return false;
 const e=new Date(Date.UTC(+snapshot.dateFrom.slice(0,4),+snapshot.dateFrom.slice(5,7),0)).toISOString().slice(0,10);
 return snapshot.dateTo===e;
}
export function archiveAmountsLabels(lang:string){
 return (copy as Record<string,readonly string[]>)[lang.split('-')[0]]??copy.en;
}
const copy={
 en:['Issued payslips only · agency','Issued gross (PLN)','Issued net (PLN)'],
 pl:['Tylko wystawione paski · agencja','Wystawione brutto (PLN)','Wystawione netto (PLN)'],
 ru:['Только выданные расчётные листки · агентство','Выдано брутто (PLN)','Выдано нетто (PLN)'],
 uk:['Лише видані розрахункові листки · агенція','Видано брутто (PLN)','Видано нетто (PLN)'],
} as const;
