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
