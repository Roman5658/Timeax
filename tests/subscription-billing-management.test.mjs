import {test} from 'node:test';
import assert from 'node:assert/strict';
import {billingNotice,turnOffRenewal,wantsRecurringPayment} from '../src/modules/subscriptions/domain/billing-management.mjs';
const now=1_800_000_000_000, day=86_400_000;
const snapshot={organizationId:'a',checkoutAvailable:true,phase:'paid',endsAt:now+5*day,autoRenew:true,seatLimit:30};
const notice=(changes={},used=29,organizationId='a')=>billingNotice({snapshot:{...snapshot,...changes},organizationId,now,used})?.kind;
test('near-full, full and authoritative locations only',()=>{
 assert.equal(notice({},26),undefined);assert.equal(notice({},27),'seatLow');assert.equal(notice({},30),'seatLimit');
 assert.equal(notice({},null),undefined);assert.equal(notice({},29,'b'),undefined);
 assert.equal(notice({seatLimit:undefined}),undefined);assert.equal(notice({checkoutAvailable:false}),undefined);
});
test('trial ending, no plan, expiry; no renewal nag on scheduled charge',()=>{
 assert.equal(notice({phase:'trial',endsAt:now+day},null),'ending');
 assert.equal(notice({phase:'none'},null),'noPlan');
 assert.equal(notice({phase:'payment-due'},null),'paymentDue');
 assert.equal(notice({endsAt:now},null),'paymentDue');
 assert.equal(notice({endsAt:now+day},null),undefined);
 assert.equal(notice({endsAt:now+day,autoRenew:false},null),'ending');
});
test('recurring consent is explicit, never a truthy form value',()=>{
 for(const v of [undefined,null,0,1,'true',false,{}])assert.equal(wantsRecurringPayment(v),false);
 assert.equal(wantsRecurringPayment(true),true);
});
test('renewal cancellation is scoped, versioned, idempotent and preserves paid access',()=>{
 const contract={organizationId:'a',revision:4,autoRenew:true,accessUntil:now+day};
 const req={actor:{organizationId:'a',canManageBilling:true},contract,organizationId:'a',revision:4,now};
 assert.equal(turnOffRenewal({...req,actor:{organizationId:'b',canManageBilling:true}}).status,'forbidden');
 assert.equal(turnOffRenewal({...req,actor:{organizationId:'a',canManageBilling:false}}).status,'forbidden');
 assert.equal(turnOffRenewal({...req,revision:3}).status,'conflict');
 const result=turnOffRenewal(req);
 assert.deepEqual(result,{status:'off',contract:{...contract,autoRenew:false,renewalRevokedAt:now,revision:5}});
 assert.equal(turnOffRenewal({...req,contract:result.contract}).status,'already-off');
});
