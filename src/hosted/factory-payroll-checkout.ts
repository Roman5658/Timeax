import {nextLocalDate,zonedDateTime} from '../modules/workflows/domain/zoned-time.ts';
import type {FactorySnapshot} from './factory-timecards.ts';

type Row=FactorySnapshot['rows'][number];
export type ActualCheckout={day:string;time:string};
export const defaultCheckoutDate=(row:Row)=>row.data.endTime<row.data.startTime?nextLocalDate(row.data.localDate):row.data.localDate;
export function factoryActualEnd(row:Row,entry:ActualCheckout,now=Date.now()){
 const from=Date.parse(row.data.startAt);
 const end=zonedDateTime(entry.day,entry.time,'Europe/Warsaw').valueOf();
 const span=end-from;
 if(!Number.isFinite(span)||span<=row.data.breakMinutes*60_000||span>86_400_000||end>now||span%60_000!==0)return undefined;
 return new Date(end).toISOString();
}
