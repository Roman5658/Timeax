import test from 'node:test';
import assert from 'node:assert/strict';
import {validatedPromoQuote} from '../src/modules/subscriptions/domain/promo-quote.ts';

const baseline={state:'eligible',percent:50,paidMonths:3,regularGross:23860,monthlyGross:11930};
test('catalog accepts a verified private price against the exact regular quote',()=>{
 assert.deepEqual(validatedPromoQuote(baseline,23860),{monthlyGross:11930,regularGross:23860,paidMonths:3});
 assert.equal(validatedPromoQuote({state:'invalid'},23860),null);
});
test('price from another basket, unsafe value, or incorrect campaign is not displayed',()=>{
 for(const bad of [{regularGross:21900},{monthlyGross:26300},{monthlyGross:0},{monthlyGross:12.7},{percent:100},{paidMonths:4}]){
  assert.throws(()=>validatedPromoQuote({...baseline,...bad},23860));
 }
});
