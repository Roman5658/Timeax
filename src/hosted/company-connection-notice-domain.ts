export type CompanyBellOffer={id:string;name:string;siteName:string|null;createdAt:string};
export type PlacementBellOffer={id:string;agencyName:string;siteName:string;createdAt:string};
const id=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const companyConnectionAnchor=(value:string)=>'company-connection-'+value;
export function incomingCompanyConnectionNotices(data:unknown):CompanyBellOffer[]{
 if(!data||typeof data!=='object'||!('offers' in data)||!Array.isArray(data.offers))return [];
 const unique=new Map<string,CompanyBellOffer>();
 for(const o of data.offers){
  if(o?.incoming!==true||typeof o.id!=='string'||!id.test(o.id)||typeof o.name!=='string'||o.name.length<1||o.name.length>150
   ||!(o.siteName===null||typeof o.siteName==='string'&&o.siteName.length<=150)||typeof o.createdAt!=='string'||!Number.isFinite(Date.parse(o.createdAt)))continue;
  unique.set(o.id,{id:o.id,name:o.name,siteName:o.siteName,createdAt:o.createdAt});
 }
 return [...unique.values()];
}
export const placementRequestAnchor=(value:string)=>'factory-placement-'+value;
export function incomingFactoryPlacementNotices(data:unknown):PlacementBellOffer[]{
 if(!data||typeof data!=='object'||!('placements' in data)||!Array.isArray(data.placements))return [];
 const unique=new Map<string,PlacementBellOffer>();
 for(const row of data.placements){
  if(typeof row?.id!=='string'||!id.test(row.id)||typeof row.agencyName!=='string'||!row.agencyName.trim()||row.agencyName.length>150||typeof row.siteName!=='string'||!row.siteName.trim()||row.siteName.length>150||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt)))continue;
  unique.set(row.id,{id:row.id,agencyName:row.agencyName,siteName:row.siteName,createdAt:row.createdAt});
 }
 return [...unique.values()];
}
export function placementNoticeText(language:string|undefined){
 return ({ru:'Новый работник на подтверждение',pl:'Pracownik do zatwierdzenia',uk:'Новий працівник на підтвердження',en:'Worker placement awaiting approval'} as const)[language?.split('-')[0] as 'ru'|'pl'|'uk'|'en']??'Worker placement awaiting approval';
}
export function companyConnectionNoticeText(language:string|undefined){
 return ({ru:{title:'Новая заявка на подключение',open:'Открыть заявку'},pl:{title:'Nowy wniosek o połączenie',open:'Otwórz wniosek'},uk:{title:'Нова заявка на підключення',open:'Відкрити заявку'},en:{title:'New connection request',open:'Open request'}} as const)[language?.split('-')[0] as 'ru'|'pl'|'uk'|'en']??{title:'New connection request',open:'Open request'};
}
