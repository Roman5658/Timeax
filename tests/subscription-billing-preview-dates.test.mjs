import test from 'node:test';
import assert from 'node:assert/strict';
import {previewBillingDates,warsawBillingDate} from '../src/modules/subscriptions/domain/billing-preview-dates.ts';
test('the first three monthly renewals use the original billing day, clipping shorter months',()=>{
 assert.deepEqual(previewBillingDates('2026-12-18',3),{firstPaid:'2026-12-18',nextCharge:'2027-01-18',discountThrough:'2027-03-17',regularFrom:'2027-03-18'});
 assert.deepEqual(previewBillingDates('2028-01-31',3),{firstPaid:'2028-01-31',nextCharge:'2028-02-29',discountThrough:'2028-04-29',regularFrom:'2028-04-30'});
 assert.deepEqual(previewBillingDates('2027-01-31',3),{firstPaid:'2027-01-31',nextCharge:'2027-02-28',discountThrough:'2027-04-29',regularFrom:'2027-04-30'});
});
test('Warsaw date crosses midnight correctly and invalid calendar inputs are rejected',()=>{
 assert.equal(warsawBillingDate(new Date('2026-12-18T23:10:00Z')),'2026-12-19');
 assert.equal(warsawBillingDate(new Date('2026-07-18T22:10:00Z')),'2026-07-19');
 assert.equal(previewBillingDates('2026-02-30',3),undefined);
 assert.equal(previewBillingDates('2026-12-18',0),undefined);
});
