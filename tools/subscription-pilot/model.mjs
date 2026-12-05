import {randomUUID} from 'node:crypto';
export const plans = Object.freeze([
 Object.freeze({id:'start',label:'Start',capacity:30,cents:5900}),
 Object.freeze({id:'team',label:'Team',capacity:100,cents:12900}),
]);
const demo=Object.freeze({agency:{name:'Agencja Alfa',used:22,external:0},factory:{name:'Zakład Beta',used:12,external:24}});
const toDay=x=>x.toISOString().slice(0,10);
function shiftedDay(start,days){const date=new Date(start+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+days);return toDay(date);}
function endFrom(start,trial){
 const date=new Date(start+'T00:00:00Z');
 if(trial){date.setUTCDate(date.getUTCDate()+7);return toDay(date);}
 const day=date.getUTCDate();
 date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+1);
 const max=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
 date.setUTCDate(Math.min(day,max));
 return toDay(date);
}
export function makePilot({paypal,origin,now=()=>new Date()}={}){
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(now());
 // These two fixture organizations are registered once when the local rehearsal starts.
 const registered=today();
 const tenants=new Map(Object.keys(demo).map(key=>[key,{periods:[{plan:'start',start:registered,end:endFrom(registered,true),kind:'trial'}],pending:null,gifts:new Map()}]));
 // Immutable example reports: one during trial, one during grace and one after expiry.
 const sampleReports=Object.freeze([[2,2,8],[6,7,6],[9,9,7],[10,10,9],[6,10,5]]);
 const includeDate=(row,period)=>period.start<=row.start&&row.end<period.end&&row.published<period.end;
 function archive(role) {
  const t=get(role), d=today();
  const coverage=t.periods.filter(p=>p.start<=d).map(p=>({start:p.start,end:shiftedDay(p.end,3)}));
  return sampleReports.map(([worked,published,hours],i)=>({
   id:role+'-'+(i+1),start:shiftedDay(registered,worked),end:shiftedDay(registered,worked),
   published:shiftedDay(registered,published),hours
  })).filter(row=>row.published<=d&&coverage.some(p=>includeDate(row,p)));
 }
 function workspace(role){
  const s=state(role);
  if(!s.canReadLive)return null;
  return {sites:role==='agency'?['Zakład A','Zakład B']:['Zakład Beta'], workers:s.used, agencyWorkers:s.external};
 }
 function get(role) {const t=tenants.get(role);if(!t)throw Error('unknown-payer');return t;}
 function state(role) {
  const t=get(role), d=today(), data=demo[role],current=t.periods.find(p=>p.start<=d&&d<p.end)??null;
  const next=t.periods.find(p=>p.start>d)??null;
  const last=t.periods.findLast(p=>p.end<=d)??null;
  const graceUntil=last?shiftedDay(last.end,3):null;
  const access=current?current.kind:last&&d<graceUntil?'grace':'read-only';
  const cap=plans.find(p=>p.id===(current??(access==='grace'?last:null))?.plan)?.capacity;
  const {pending}=t;
  return {role,name:data.name,...(access==='read-only'?{}:{used:data.used,external:data.external}),mode:paypal?'paypal-sandbox':'simulation',current,next,free:cap===undefined?null:Math.max(0,cap-data.used),
   access,graceUntil:access==='grace'?graceUntil:null,canManage:access!=='read-only',canRead:true,canReadLive:access!=='read-only',canExport:true,plans,
   pending:pending?{id:pending.id,plan:pending.plan,amount:pending.cents,approve:pending.approve??null}:null};
 }
 function planFor(role,id) {
  const p=plans.find(p=>p.id===id);
  if(!p||p.capacity<demo[role].used) throw Error('plan-unavailable');return p;
 }
 function dates(role){
  const t=get(role),s=state(role);
  if(s.next)throw Error('period-already-scheduled');
  return {t,start:s.current?.end??today()};
 }
 function quote(role,id) {const p=planFor(role,id);const {start}=dates(role);return {start,end:endFrom(start,false),cents:p.cents,plan:p.id,currency:'PLN'};}

 function giftStart(role){
  const t=get(role);
  if(t.pending)throw Error('checkout-pending');
  const end=t.periods.at(-1)?.end, start=today();
  return end&&end>start?end:start;
 }
 function quoteGift(role,duration) {
  if(!['7','14','month'].includes(duration))throw Error('gift-invalid-duration');
  const t=get(role),start=giftStart(role);
  const end=duration==='month'?endFrom(start,false):shiftedDay(start,Number(duration));
  return {role,duration,start,end,plan:t.periods.at(-1)?.plan??'start'};
 }
 function grantGift(role,expected,key) {
  const t=get(role);
  if(!/^[a-f0-9-]{36}$/.test(key??''))throw Error('gift-invalid-key');
  if(t.gifts.has(key)){
   if(JSON.stringify(expected)!==t.gifts.get(key))throw Error('gift-key-used');
   return state(role);
  }
  const q=quoteGift(role,expected?.duration);
  if(['role','duration','start','end','plan'].some(k=>q[k]!==expected?.[k]))throw Error('gift-quote-changed');
  t.gifts.set(key,JSON.stringify(expected));
  t.periods.push({plan:q.plan,start:q.start,end:q.end,kind:'gift'});
  return state(role);
 }
 async function create(role,expected) {
  const t=get(role);
  if(t.pending)throw Error('checkout-pending');
  const q=quote(role,expected?.plan);
  if(['start','end','cents','plan','currency'].some(k=>q[k]!==expected?.[k]))throw Error('quote-changed');
  const payment={...q,id:randomUUID(),captureKey:randomUUID(),working:true};
  t.pending=payment;
  try {
   if(paypal){const order=await paypal.create(payment,origin);payment.providerId=order.id;payment.approve=order.approve;}
   return {id:payment.id,approve:payment.approve??null};
  }catch(e){t.pending=null;throw e;}finally{payment.working=false;}
 }
 function cancel(role,id) {
  const t=get(role),p=t.pending;if(!p||p.id!==id||p.working||p.captureAttempted)throw Error('cannot-cancel');
  t.pending=null;return state(role);
 }
 async function complete(role,id,token) {
  const t=get(role),p=t.pending;
  if(!p||p.id!==id||p.working||(paypal?p.providerId!==token:token!==null))throw Error('checkout-unavailable');
  p.working=true;
  try {
   p.captureAttempted=true;
   if(paypal)await paypal.capture(p);
   t.periods.push({plan:p.plan,start:p.start,end:p.end,kind:'paid'});
   t.pending=null;return state(role);
  }finally{p.working=false;}
 }
 return {state,archive,workspace,quote,quoteGift,grantGift,create,cancel,complete};
}
