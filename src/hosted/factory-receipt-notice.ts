const id=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const day=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export type FactoryReceiptNotice={id:string;receivedAt:string;site:string;from:string;to:string;read:boolean};
export function validFactoryReceiptNotice(v:FactoryReceiptNotice){
 return v&&typeof v.id==='string'&&id.test(v.id)&&typeof v.receivedAt==='string'&&Number.isFinite(Date.parse(v.receivedAt))&&
  typeof v.site==='string'&&v.site.length<=120&&day(v.from)&&day(v.to)&&v.from<=v.to&&typeof v.read==='boolean';
}
export const factoryReceiptAnchor=(id:string)=>'factory-receipt-'+id;
export function factoryReceiptTarget(hash:string){
 const prefix='#factory-receipt-';
 if(!hash.startsWith(prefix))return undefined;
 const candidate=hash.slice(prefix.length);
 return id.test(candidate)?candidate:undefined;
}
const names={
 en:{title:'Timesheet from the foreman',open:'Open timesheet'},
 ru:{title:'Табель от руководителя',open:'Открыть табель'},
 pl:{title:'Ewidencja od brygadzisty',open:'Otwórz ewidencję'},
 uk:{title:'Табель від керівника',open:'Відкрити табель'},
};
export const factoryReceiptNoticeCopy=(language:string|undefined)=>names[(language??'en').split('-')[0] as keyof typeof names]??names.en;
