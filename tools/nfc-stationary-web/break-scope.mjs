// Optional policy; no schema, URL, pairing, credentials, or write adapter is changed here.
export const BREAK_PROTOCOL='stationary-breaks-v1';
export const BREAK_MODES=Object.freeze(['legacy','track-paid','deduct-unpaid']);
export const isBreakAction=a=>a==='break-start'||a==='break-end';
const id=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const fits=(scope,row)=>!!scope&&!!row&&scope.organizationId===row.organizationId&&scope.worksiteId===row.worksiteId&&scope.cardId===row.cardId;
export function canManageBreakSettings(actor,scope,card){
 return actor?.active===true&&actor.organizationId===scope?.organizationId&&
  fits(scope,card)&&card.active===true&&
  ((actor.role==='agency_admin'&&card.ownerKind==='agency')||(actor.role==='factory_admin'&&card.ownerKind==='factory'));
}
export function breakChoices(shift){
 if(!shift)return ['start'];
 if(!BREAK_MODES.includes(shift.mode))return [];
 if(shift.mode==='legacy')return ['end'];
 return ['end',shift.openAt===null?'break-start':'break-end'];
}
const min=t=>Math.floor(t/60000);
const validTime=t=>Number.isSafeInteger(t)&&t>0;
const validScope=s=>['organizationId','worksiteId','cardId','membershipId','sessionId'].every(k=>id(s?.[k]));
const sameMember=(a,b)=>fits(a,b)&&a.membershipId===b.membershipId;
const sameWorker=(a,b)=>sameMember(a,b)&&a.sessionId===b.sessionId;
function safeShift(v){
 if(!v||!validScope(v.scope)||!id(v.id)||!validTime(v.startAt)||!BREAK_MODES.includes(v.mode)||!Number.isSafeInteger(v.revision)||v.revision<1||
  !Array.isArray(v.intervals)||v.intervals.length>60)return false;
 let last=v.startAt;
 for(const i of v.intervals){
  if(!validTime(i.startAt)||!validTime(i.endAt)||i.startAt<last||i.endAt<i.startAt)return false;
  last=i.endAt;
 }
 return v.openAt===null||validTime(v.openAt)&&v.openAt>=last;
}
/**
 * Pure transition after the adapter verified the NFC card, durable session,
 * current site/worker assignment and the one-use reservation under locks.
 * Stamp dates server-side. The adapter must atomically consume the offer and
 * save the canonical row, state and journal together; never call this from UI.
 */
export function applyVerifiedBreakChoice({scope,offer,shift,action,at,cardMode,shiftId}){
 if(!validScope(scope)||!sameWorker(scope,offer?.scope)||!validTime(at)||!validTime(offer?.expiresAt)||
  !validTime(offer.claimedAt)||at<offer.claimedAt||at>=offer.expiresAt||
  (offer.expectedId??null)!==(shift?.id??null)||(offer.expectedRevision??0)!==(shift?.revision??0)||
  !breakChoices(shift).includes(action))return;
 if(!shift){
  if(!id(shiftId)||!BREAK_MODES.includes(cardMode))return;
  return {state:'started',shift:{scope,id:shiftId,mode:cardMode,revision:1,startAt:at,openAt:null,intervals:[]}};
 }
 if(!safeShift(shift)||!sameMember(scope,shift.scope)||at<shift.startAt||min(at)-min(shift.startAt)>1440||
  at<(shift.openAt??shift.intervals.at(-1)?.endAt??shift.startAt))return;
 const intervals=[...shift.intervals];
 const next={...shift,revision:shift.revision+1};
 if(action==='break-start')return intervals.length===60?undefined:{state:'break-started',shift:{...next,openAt:at}};
 if(shift.openAt!==null)intervals.push({startAt:shift.openAt,endAt:at});
 if(action==='break-end')return {state:'break-ended',shift:{...next,intervals,openAt:null}};
 const grossMinutes=min(at)-min(shift.startAt);
 if(grossMinutes<1)return;
 const breakMinutes=intervals.reduce((sum,i)=>sum+min(i.endAt)-min(i.startAt),0);
 if(breakMinutes>grossMinutes)return;
 const breakTreatment=shift.mode==='track-paid'&&intervals.length?'paid':'unpaid';
 const paidMinutes=grossMinutes-(breakTreatment==='unpaid'?breakMinutes:0);
 if(paidMinutes<=0)return; // existing canonical shift needs positive time; resolve in the existing correction flow
 return {state:'ended',shift:null,intervals,canonical:{grossMinutes,paidMinutes,breakMinutes,
  breakTreatment,breakStatus:breakMinutes>0||breakTreatment==='paid'?'taken':'not-reported'}};
}
// This is the minimum safe projection for a one-card journal; the durable
// query must first limit by actual cabinet, worksite, card and authorization.
export function projectBreakJournal(rows,{actor,scope,card,from,to}){
 if(!actor?.active||!fits(scope,card)||!validTime(from)||!validTime(to)||to<=from||to-from>32*86400000)return [];
 const manager=canManageBreakSettings(actor,scope,card);
 const foreman=actor.role==='team_leader'&&actor.siteId===scope.worksiteId&&actor.organizationId===card.worksiteOwnerId&&
  actor.canViewStationaryJournal===true&&actor.visibleMembershipIds instanceof Set;
 const self=actor.role==='worker'&&id(actor.membershipId)&&actor.organizationId===scope.organizationId;
 if(!manager&&!foreman&&!self)return [];
 const events=new Set(['verified-tap','start','break-start','break-end','end']);
 return rows.filter(r=>fits(scope,r)&&id(r.membershipId)&&validTime(r.at)&&r.at>=from&&r.at<to&&events.has(r.event)&&
  (manager||foreman&&actor.visibleMembershipIds.has(r.membershipId)||self&&r.membershipId===actor.membershipId))
  .sort((a,b)=>b.at-a.at).slice(0,200).map(({membershipId,at,event})=>({membershipId,at,event}));
}
