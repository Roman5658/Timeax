const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export const nfcJournalCapability='nfcCardJournal';
export function canOpenNfcJournal(role:string,kind:string,operations:readonly string[]){
 return operations.includes(nfcJournalCapability)&&(role==='agency_admin'&&kind==='agency'||role==='factory_admin'&&kind==='factory');
}
export function stationaryJournalEndpoint(kind:'agency'|'factory',organizationId:string,siteId:string,allowedSites:readonly string[]){
 if(!['agency','factory'].includes(kind)||!uuid(organizationId)||!uuid(siteId)||!allowedSites.includes(siteId))return;
 return '/api/'+kind+'-profile/'+organizationId+'/worksite/'+siteId+'/stationary-card';
}
export const journalEvents={'verified-tap':11,start:12,'break-start':13,'break-end':14,end:15} as const;
export type JournalEntry={membershipId:string;at:number;name:string;event:keyof typeof journalEvents};
export type CardJournal={cardId:string;day:string;more:boolean;next?:string;items:JournalEntry[]};
const calendar=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
export const journalDate=(now=Date.now())=>calendar.format(new Date(now));
export function parseStationaryJournal(value:unknown,cardId:string,day:string):CardJournal{
 const v=value as CardJournal;
 if(!uuid(cardId)||v?.cardId!==cardId||v.day!==day||typeof v.more!=='boolean'||v.next!==undefined&&(!v.more||typeof v.next!=='string'||!/^[A-Za-z0-9_-]{24,180}$/.test(v.next))||!Array.isArray(v.items)||v.items.length>200||
   v.items.some(x=>!uuid(x?.membershipId)||typeof x.name!=='string'||!x.name.trim()||x.name.length>160||!Object.hasOwn(journalEvents,x.event)||
    !Number.isSafeInteger(x.at)||x.at<1000000000000||x.at>9999999999999||journalDate(x.at)!==day))throw Error('invalid');
 return {cardId,day,more:v.more,...(v.next?{next:v.next}:{}),items:v.items.map(({membershipId,at,name,event})=>({membershipId,at,name,event}))};
}
export function journalCards(value:unknown,organizationId:string,worksiteId:string){
 const v=value as {organizationId?:unknown;worksiteId?:unknown;cards?:{id:unknown;verifiedAt:string;journalReady?:boolean}[]};
 if(v?.organizationId!==organizationId||v.worksiteId!==worksiteId||!Array.isArray(v.cards)||v.cards.length>50||
   v.cards.some(c=>!uuid(c?.id)||typeof c.verifiedAt!=='string'||!Number.isFinite(Date.parse(c.verifiedAt))))throw Error('invalid');
 if(new Set(v.cards.map(c=>c.id)).size!==v.cards.length)throw Error('invalid');
 return v.cards.flatMap(c=>c.journalReady===true&&uuid(c.id)?[{id:c.id,verifiedAt:c.verifiedAt}]:[]);
}
