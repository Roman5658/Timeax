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
export function applyVerifiedBreakChoice({scope,offer,shift,action,at,cardMode,shiftId,approvedRuleId,manualDeductionPresent=false}){
 if(!validScope(scope)||!sameWorker(scope,offer?.scope)||!validTime(at)||!validTime(offer?.expiresAt)||
  !validTime(offer.claimedAt)||at<offer.claimedAt||at>=offer.expiresAt||
  (offer.expectedId??null)!==(shift?.id??null)||(offer.expectedRevision??0)!==(shift?.revision??0)||
  !breakChoices(shift).includes(action))return;
 if(!shift){
  if(!id(shiftId)||!BREAK_MODES.includes(cardMode))return;
  return {state:'started',shift:{scope,id:shiftId,mode:cardMode,revision:1,startAt:at,openAt:null,intervals:[],...(cardMode==='deduct-unpaid'&&id(approvedRuleId)?{approvedRuleId}:{})}};
 }
 if(!safeShift(shift)||!sameMember(scope,shift.scope)||at<shift.startAt||min(at)-min(shift.startAt)>1440||
  at<(shift.openAt??shift.intervals.at(-1)?.endAt??shift.startAt))return;
 const intervals=[...shift.intervals];
 const next={...shift,revision:shift.revision+1};
 if(action==='break-start'){
  if(intervals.length===60)return;
  // Only an employer-authorized exact-scope rule can label an interval.
  // This evidence comes from the durable reservation adapter, never the phone.
  const window=offer.approvedExclusion;
  const eligible=shift.mode==='deduct-unpaid'&&id(shift.approvedRuleId)&&window?.ruleId===shift.approvedRuleId&&
   validTime(window.from)&&validTime(window.to)&&window.from<=at&&at<window.to&&window.to-window.from<=3600000&&
   !intervals.some(x=>x.excludedAt===true);
  return {state:'break-started',shift:{...next,openAt:at,openExclusionUntil:eligible?window.to:null}};
 }
 if(shift.openAt!==null)intervals.push({startAt:shift.openAt,endAt:at,
  ...(shift.mode==='deduct-unpaid'&&id(shift.approvedRuleId)&&validTime(shift.openExclusionUntil)&&at<=shift.openExclusionUntil?{excludedAt:true}:{})});
 if(action==='break-end')return {state:'break-ended',shift:{...next,intervals,openAt:null,openExclusionUntil:null}};
 const grossMinutes=min(at)-min(shift.startAt);
 if(grossMinutes<1)return;
 const breakMinutes=intervals.reduce((sum,i)=>sum+min(i.endAt)-min(i.startAt),0);
 if(breakMinutes>grossMinutes)return;
 const excluded=intervals.filter(i=>i.excludedAt===true);
 if(manualDeductionPresent!==false&&excluded.length)return {state:'review-required',shift,intervals};
 const deduction=manualDeductionPresent===false&&shift.mode==='deduct-unpaid'&&id(shift.approvedRuleId)&&excluded.length===1
  ?min(excluded[0].endAt)-min(excluded[0].startAt):0;
 const breakTreatment=deduction>0||!intervals.length?'unpaid':'paid';
 const paidMinutes=grossMinutes-deduction;
 if(paidMinutes<=0)return; // existing canonical shift needs positive time; resolve in the existing correction flow
 // A canonical row has one treatment. Keep actual total/all classifications in
 // the journal; expose only actually excluded minutes as its unpaid break.
 return {state:'ended',shift:null,intervals,trackedBreakMinutes:breakMinutes,canonical:{grossMinutes,paidMinutes,
  breakMinutes:deduction||breakMinutes,breakTreatment,breakStatus:intervals.length?'taken':'not-reported'}};
}
// This is the minimum safe projection for a one-card journal; the durable
// query must first limit by actual cabinet, worksite, card and authorization.
function authorizedJournalRows(rows,{actor,scope,card,from,to}){
 if(!actor?.active||!fits(scope,card)||!validTime(from)||!validTime(to)||to<=from||to-from>32*86400000)return [];
 const manager=canManageBreakSettings(actor,scope,card);
 const foreman=actor.role==='team_leader'&&actor.siteId===scope.worksiteId&&actor.organizationId===card.worksiteOwnerId&&
  actor.canViewStationaryJournal===true&&actor.visibleMembershipIds instanceof Set;
 const self=actor.role==='worker'&&id(actor.membershipId)&&actor.organizationId===scope.organizationId;
 if(!manager&&!foreman&&!self)return [];
 const events=new Set(['verified-tap','start','break-start','break-end','end']);
 return rows.filter(r=>fits(scope,r)&&id(r.membershipId)&&validTime(r.at)&&r.at>=from&&r.at<to&&events.has(r.event)&&
  (manager||foreman&&actor.visibleMembershipIds.has(r.membershipId)||self&&r.membershipId===actor.membershipId))
  .sort((a,b)=>b.at-a.at);
}

export function projectBreakJournal(rows,options){
 return authorizedJournalRows(rows,options).slice(0,200).map(({membershipId,at,event})=>({membershipId,at,event}));
}
/** Test/reference keyset projection. The production adapter should perform this
 * in an indexed, authorized query and bind/sign its cursor to site, card, day,
 * viewer and ordering before using the underlying tuple. */
export function pageVerifiedBreakJournal(rows,options,cursor){
 const authorized=authorizedJournalRows(rows,options).filter(r=>id(r.id)).sort((a,b)=>b.at-a.at||b.id.localeCompare(a.id));
 if(new Set(authorized.map(r=>r.id)).size!==authorized.length)return null;
 if(cursor!==undefined&&(!authorized.some(r=>r.id===cursor?.id&&r.at===cursor?.at)))return null;
 const eligible=cursor===undefined?authorized:authorized.filter(r=>r.at<cursor.at||r.at===cursor.at&&r.id<cursor.id);
 const page=eligible.slice(0,200),last=page.at(-1);
 return {items:page.map(({membershipId,at,event,id})=>({membershipId,at,event,id})),
  ...(eligible.length>200&&last?{next:{at:last.at,id:last.id}}:{})};
}
