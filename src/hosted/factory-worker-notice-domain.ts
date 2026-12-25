import type {BellPreview} from './notification-navigation.ts';

const id=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
export function factoryShiftDay(value:unknown):value is string{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+'T12:00:00Z');
 return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;
}
type Entry={id?:unknown;membership_id?:unknown;agency_id?:unknown;state?:unknown;sent?:unknown;revision?:unknown;
 needsConfirmationAt?:unknown;data?:{localDate?:unknown;startTime?:unknown;endTime?:unknown}};
export function validWorkerNoticeContext(raw:unknown,org:string,member:string){
 const v=raw as {noticeOnly?:unknown;role?:unknown;organizationId?:unknown;membershipId?:unknown;shifts?:Entry[];presenceNotices?:unknown[]};
 return !!v&&v.noticeOnly===true&&v.role==='worker'&&v.organizationId===org&&v.membershipId===member&&Array.isArray(v.shifts)&&Array.isArray(v.presenceNotices)
   &&v.shifts.every(row=>row?.membership_id===member&&row.agency_id===org&&row.state==='needs-confirmation'&&row.sent===false);
}
export function pendingFactoryWorkerNotices(raw:unknown,org:string,member:string,titles:{new:string;corrected:string;language?:string}):BellPreview[]{
 const context=raw as {role?:unknown;organizationId?:unknown;membershipId?:unknown;shifts?:Entry[];presenceNotices?:{id?:unknown;at?:unknown;day?:unknown;action?:unknown;tentative?:unknown;reason?:unknown}[]};
 if(!context||context.role!=='worker'||!id(org)||!id(member)||context.organizationId!==org||context.membershipId!==member||!Array.isArray(context.shifts))return [];
 const output=new Map<string,BellPreview>();
 const language=(titles.language??'pl').split('-')[0];
 const presence:Record<string,string[]>={
  pl:['Anulowano obecność','Przywrócono zmianę','Skorygowano godziny obecności'],
  ru:['Присутствие отменено','Смена восстановлена','Часы присутствия исправлены'],
  uk:['Присутність скасовано','Зміну відновлено','Години присутності виправлено'],
  en:['Attendance cancelled','Shift restored','Attendance hours corrected']
 };
 const titlesForPresence=presence[language]??['Attendance cancelled','Shift restored','Attendance hours corrected'];
 const reviewDecisions:Record<string,string[]> = {
  pl:['Zmiana sprawdzona','Godziny zmiany poprawione','Prośba o sprawdzenie odrzucona','Zapisano przewidywane godziny'],
  ru:['Смена проверена','Часы смены исправлены','Запрос на проверку отклонён','Предварительные часы сохранены'],
  uk:['Зміну перевірено','Години зміни виправлено','Запит на перевірку відхилено','Попередні години збережено'],
  en:['Shift reviewed','Shift hours corrected','Review request declined','Estimated hours saved'],
 };
 const decisionTitles=reviewDecisions[language]??reviewDecisions.en;
 if(Array.isArray(context.presenceNotices))for(const item of context.presenceNotices){
  const n=['presence-cancel','presence-restore','presence-correct'].indexOf(String(item?.action));
  const decision=['review-request-confirm','review-request-correct','review-request-reject'].indexOf(String(item?.action));
  if(n<0&&decision<0||!id(item?.id)||!factoryShiftDay(item.day)||typeof item.at!=='string'||!Number.isFinite(Date.parse(item.at)))continue;
  const anchor='factory-presence-'+item.id;
  const reason=decision===2&&typeof item.reason==='string'&&!/[\u0000-\u001f\u007f]/u.test(item.reason)?item.reason.trim().slice(0,100):'';
  const title=n>=0?titlesForPresence[n]:decisionTitles[decision===1&&item.tentative===true?3:decision];
  output.set(anchor,{anchor,title,summary:item.day+(reason?' · '+reason:''),at:item.at,unread:true,day:item.day});
 }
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

export function needsForemanReview(row:{state?:unknown;sent?:unknown;reviewRequest?:unknown;reviewRequestDeclined?:unknown;data?:{nfcTaps?:unknown;nfcPresence?:unknown;nfcForemanProposal?:unknown}}){
 return row.sent===false&&row.state==='needs-review'&&row.reviewRequestDeclined!==true&&!row.data?.nfcForemanProposal&&row.data?.nfcPresence!=='pending'&&(!row.data?.nfcTaps||typeof row.reviewRequest==='string'&&row.reviewRequest.trim().length>=2);
}
type ForemanEntry=Entry&{worksite_id?:unknown;source?:unknown;created_at?:unknown;reviewRequest?:unknown;reviewRequestDeclined?:unknown;data?:Entry['data']&{startAt?:unknown;nfcTaps?:unknown;nfcForemanProposal?:unknown}};
export function pendingForemanShiftNotices(raw:unknown,org:string,member:string,title:string):BellPreview[]{
 const context=raw as {role?:unknown;organizationId?:unknown;membershipId?:unknown;sites?:{id?:unknown;factoryId?:unknown;name?:unknown}[];shifts?:ForemanEntry[]};
 if(!context||context.role!=='team_leader'||!id(org)||!id(member)||context.organizationId!==org||context.membershipId!==member||!Array.isArray(context.shifts)||!Array.isArray(context.sites))return [];
 const sites=new Map(context.sites.filter(s=>id(s?.id)&&s?.factoryId===org&&typeof s.name==='string').map(s=>[s.id,String(s.name)]));
 const entries=new Map<string,BellPreview>();
 const time=(v:unknown):v is string=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
 for(const row of context.shifts){
  const day=row?.data?.localDate,start=row?.data?.startTime,end=row?.data?.endTime,site=sites.get(row?.worksite_id);
  const at=[row?.created_at,row?.data?.startAt].find((s):s is string=>typeof s==='string'&&Number.isFinite(Date.parse(s)));
  if(!id(row?.id)||!id(row.membership_id)||!id(row.worksite_id)||!id(row.agency_id)||site===undefined||
    row.source!=='self'||!needsForemanReview(row)||!factoryShiftDay(day)||!time(start)||!time(end)||!at)continue;
  const anchor='factory-review-'+row.id;
  entries.set(anchor,{anchor,title,summary:[site,day,start+'–'+end].filter(Boolean).join(' · '),day,at,unread:true,
   factoryReview:{siteId:row.worksite_id,workerId:row.membership_id}});
 }
 return [...entries.values()];
}

export function validForemanNoticeContext(raw:unknown,org:string,member:string){
 const v=raw as {noticeOnly?:unknown;role?:unknown;organizationId?:unknown;membershipId?:unknown;sites?:{id?:unknown;factoryId?:unknown;name?:unknown}[];shifts?:ForemanEntry[]};
 return !!v&&v.noticeOnly===true&&v.role==='team_leader'&&v.organizationId===org&&v.membershipId===member&&Array.isArray(v.sites)&&Array.isArray(v.shifts)&&
  v.sites.every(site=>id(site?.id)&&site.factoryId===org&&typeof site.name==='string')&&v.shifts.every(row=>id(row?.id)&&id(row.membership_id)&&id(row.worksite_id)&&id(row.agency_id)&&row.source==='self'&&needsForemanReview(row)&&v.sites!.some(s=>s.id===row.worksite_id));
}
