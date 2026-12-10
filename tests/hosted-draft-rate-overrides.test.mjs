import {simplePayValues} from '../src/hosted/payslips-send.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import {effectiveDatesFromDraftOverrides,draftOverridesFromEffectiveDates} from '../src/hosted/draft-rate-overrides.ts';

const month={first:'2026-12-01',last:'2026-12-31'};
test('one base rate stays the whole month; an inclusive override resets to the base next day',()=>{
 assert.deepEqual(effectiveDatesFromDraftOverrides(month,'30',[]),[{from:'2026-12-01',rate:'30.00'}]);
 const input=[{from:'2026-12-12',to:'2026-12-20',rate:'34,50'}];
 const dates=effectiveDatesFromDraftOverrides(month,'30',input);
 assert.deepEqual(dates,[{from:'2026-12-01',rate:'30.00'},{from:'2026-12-12',rate:'34.50'},{from:'2026-12-21',rate:'30.00'}]);
 assert.deepEqual(draftOverridesFromEffectiveDates(month,dates),{base:'30.00',ranges:[{...input[0],rate:'34.50'}]});
});
test('adjacent changes have no artificial base day; the last day stays included',()=>{
 const ranges=[{from:'2026-12-20',to:'2026-12-31',rate:'35'},{from:'2026-12-02',to:'2026-12-19',rate:'40'}];
 const result=effectiveDatesFromDraftOverrides(month,'30',ranges);
 assert.deepEqual(result,[{from:'2026-12-01',rate:'30.00'},{from:'2026-12-02',rate:'40.00'},{from:'2026-12-20',rate:'35.00'}]);
 assert.equal(draftOverridesFromEffectiveDates(month,result).ranges.at(-1).to,'2026-12-31');
});
test('overlapping inclusive dates, invalid dates and negative rates cannot produce a save payload',()=>{
 for(const bad of [
  [{from:'2026-12-02',to:'2026-12-12',rate:'30'},{from:'2026-12-12',to:'2026-12-20',rate:'35'}],
  [{from:'2026-12-01',to:'2026-12-12',rate:'30'}],
  [{from:'2026-12-02',to:'2026-12-32',rate:'30'}],
  [{from:'2026-12-04',to:'2026-12-10',rate:'-1'}],
 ])assert.equal(effectiveDatesFromDraftOverrides(month,'29',bad),undefined);
 assert.equal(draftOverridesFromEffectiveDates(month,[{from:'2026-12-02',rate:'30'}]),undefined);
});

test('date overrides flow through a monthly draft: reset to base after the interval and subtract only one monthly deduction',()=>{
 const source={kind:'factory',factoryMonthly:true,sourceId:'10000000-0000-4000-8000-000000000001',
  agencyId:'10000000-0000-4000-8000-000000000002',siteId:'10000000-0000-4000-8000-000000000003',
  workerKey:'10000000-0000-4000-8000-000000000004',dateFrom:'2026-12-01',dateTo:'2026-12-31',paidMinutes:1140,
  rows:[{id:'10000000-0000-4000-8000-000000000006',data:{localDate:'2026-12-11',paidMinutes:480}},
   {id:'10000000-0000-4000-8000-000000000007',data:{localDate:'2026-12-12',paidMinutes:360}},
   {id:'10000000-0000-4000-8000-000000000008',data:{localDate:'2026-12-21',paidMinutes:300}}]};
 for(const row of source.rows){row.membershipId=source.workerKey;row.revision=1;row.data.startAt=row.data.localDate+'T06:00:00Z';row.data.endAt=row.data.localDate+'T14:00:00Z'}
 const computed=simplePayValues({source},{datedGrossRates:effectiveDatesFromDraftOverrides(month,'30',[{from:'2026-12-12',to:'2026-12-20',rate:'35'}]),deductions:[{name:'Monthly deduction',amount:'100'}]});
 assert.equal(computed?.values.mode,'gross-periods');
 assert.equal(computed?.grossCents,60000);
 assert.equal(computed?.deductionCents,10000);
 assert.equal(computed?.netCents,50000);
 assert.deepEqual(computed?.rateSnapshot.map(x=>x.cents),[3000,3500,3000]);
});
