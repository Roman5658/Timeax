const day=86_400_000;
const count=n=>Number.isSafeInteger(n)&&n>=0;
const scope=(a,id)=>typeof id==='string'&&id.length>0&&a?.organizationId===id;
export const billingNoticeSnoozeMs=3*day;

/** Call only with a server-confirmed snapshot for this paid workspace. Never derive it from a selected plan. */
export function billingNotice({organizationId,snapshot,used,now}){
 if(!scope(snapshot,organizationId)||snapshot.checkoutAvailable!==true||!Number.isFinite(now))return null;
 const {phase,endsAt,autoRenew,seatLimit}=snapshot;
 const end=Number.isFinite(endsAt)?endsAt:null;
 if(phase==='expired'||phase==='payment-due'||(['trial','paid'].includes(phase)&&end!==null&&end<=now))
  return {kind:'paymentDue',action:'checkout'};
 if(phase==='none')return {kind:'noPlan',action:'checkout'};
 if((phase==='trial'||phase==='paid'&&autoRenew===false)&&end!==null&&end-now<=3*day)
  return {kind:'ending',action:'checkout'};
 if(phase==='paid'&&count(seatLimit)&&seatLimit>0&&count(used)&&seatLimit-used<=3)
  return {kind:used>=seatLimit?'seatLimit':'seatLow',action:'checkout'};
 return null;
}

export function wantsRecurringPayment(value){return value===true;}

/** Server: execute under a transaction/lock on the same row used to reserve charges.
 * actor is the authenticated, payer-authorized principal, not a request body value.
 */
export function turnOffRenewal({actor,contract,organizationId,revision,now}){
 if(!scope(actor,organizationId)||actor.canManageBilling!==true||!scope(contract,organizationId))
  return {status:'forbidden'};
 if(!count(revision)||!count(contract.revision)||!Number.isFinite(now))return {status:'conflict'};
 if(contract.autoRenew===false)return {status:'already-off',contract};
 if(contract.revision!==revision||contract.autoRenew!==true||revision===Number.MAX_SAFE_INTEGER)return {status:'conflict'};
 return {status:'off',contract:{...contract,autoRenew:false,renewalRevokedAt:now,revision:revision+1}};
}
