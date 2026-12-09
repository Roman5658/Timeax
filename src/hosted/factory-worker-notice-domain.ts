import type {BellPreview} from './notification-navigation.ts';

const id=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
export function factoryShiftDay(value:unknown):value is string{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+'T12:00:00Z');
 return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;
}
type Entry={id?:unknown;membership_id?:unknown;agency_id?:unknown;state?:unknown;sent?:unknown;revision?:unknown;
 needsConfirmationAt?:unknown;data?:{localDate?:unknown;startTime?:unknown;endTime?:unknown}};
export function pendingFactoryWorkerNotices(raw:unknown,org:string,member:string,titles:{new:string;corrected:string}):BellPreview[]{
 const context=raw as {role?:unknown;organizationId?:unknown;membershipId?:unknown;shifts?:Entry[]};
 if(!context||context.role!=='worker'||!id(org)||!id(member)||context.organizationId!==org||context.membershipId!==member||!Array.isArray(context.shifts))return [];
 const output=new Map<string,BellPreview>();
 const time=(value:unknown):value is string=>typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
 for(const row of context.shifts){
  const day=row?.data?.localDate,start=row?.data?.startTime,end=row?.data?.endTime;
  const at=row?.needsConfirmationAt;
  if(!id(row?.id)||row.membership_id!==member||row.agency_id!==org||row.state!=='needs-confirmation'||row.sent!==false||
     !Number.isSafeInteger(row.revision)||Number(row.revision)<1||!factoryShiftDay(day)||!time(start)||!time(end)||
     typeof at!=='string'||!Number.isFinite(Date.parse(at)))continue;
  const anchor='factory-shift-'+row.id;
  output.set(anchor,{anchor,title:Number(row.revision)>1?titles.corrected:titles.new,summary:day+' · '+start+'–'+end,at,unread:true,day});
 }
 return [...output.values()];
}
