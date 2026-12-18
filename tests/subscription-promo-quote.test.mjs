import test from 'node:test';
import assert from 'node:assert/strict';
import {validatedPromoQuote,requestSubscriptionPromo} from '../src/modules/subscriptions/domain/promo-quote.ts';

const baseline={state:'eligible',percent:50,paidMonths:3,regularGross:23860,monthlyGross:12910};
test('catalog accepts a verified private price against the exact regular quote',()=>{
 assert.deepEqual(validatedPromoQuote(baseline,23860),{monthlyGross:12910,regularGross:23860,paidMonths:3});
 assert.equal(validatedPromoQuote({state:'invalid'},23860),null);
});
test('price from another basket, unsafe value, or incorrect campaign is not displayed',()=>{
 for(const bad of [{regularGross:21900},{monthlyGross:26300},{monthlyGross:0},{monthlyGross:12.7},{percent:100},{paidMonths:4}]){
  assert.throws(()=>validatedPromoQuote({...baseline,...bad},23860));
 }
});

import {standardPackages,standardSubscriptionPromoQuote} from '../src/modules/subscriptions/domain/package-pricing.ts';
test('add-on prices stay fixed throughout the first three discounted months and afterwards',()=>{
 const plan=standardPackages[0];
 const month=(seats,settled)=>standardSubscriptionPromoQuote(plan,seats,50,settled);
 for(const cycle of [0,1,2]){
  assert.deepEqual(month(0,cycle),{monthlyGross:10950,regularGross:21900});
  assert.deepEqual(month(1,cycle),{monthlyGross:11440,regularGross:22390});
  assert.deepEqual(month(10,cycle),{monthlyGross:15850,regularGross:26800});
 }
 assert.deepEqual(month(1,3),{monthlyGross:22390,regularGross:22390});
});
test('client rejects a quote that accidentally discounts extra seats',async t=>{
 const req={organizationId:'fixture',code:'test',baseSeats:30,extraSeats:1};
 let monthlyGross=11195;
 t.mock.method(globalThis,'fetch',async()=>Response.json({...baseline,organizationId:req.organizationId,baseSeats:30,extraSeats:1,currency:'PLN',regularGross:22390,monthlyGross}));
 await assert.rejects(requestSubscriptionPromo(req,new AbortController().signal),/Mismatched quote/);
 monthlyGross=11440;
 assert.equal((await requestSubscriptionPromo(req,new AbortController().signal)).monthlyGross,11440);
});
