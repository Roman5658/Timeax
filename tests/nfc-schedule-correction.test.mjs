
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nfcScheduleCorrection} from '../src/hosted/nfc-schedule-correction.ts';
const input={
 localDate:'2026-12-10',startTime:'05:50',endTime:'14:05',endAt:'2026-12-10T13:05:00Z',
 nfcTaps:{startAt:'2026-12-10T04:50:01Z',endAt:'2026-12-10T13:05:03Z'},
 nfcPlanProposal:{startAt:'2026-12-10T05:00:00Z',endAt:'2026-12-10T13:00:00Z'},
};
test('prefills Warsaw graph times without changing scanned proof or the source record',()=>{
 const old=structuredClone(input);
 assert.deepEqual(nfcScheduleCorrection(input),{startTime:'06:00',endTime:'14:00'});
 assert.deepEqual(nfcScheduleCorrection({...input,nfcPlanProposal:{...input.nfcPlanProposal,endAt:null}}),{startTime:'06:00',endTime:'14:05'});
 assert.deepEqual(input,old);
});
test('does not imply a proposal when proof is absent, values already match, or time is invalid',()=>{
 for(const patch of [{nfcTaps:undefined},{nfcPlanProposal:undefined},{startTime:'06:00',endTime:'14:00'},
  {localDate:'2026-12-11'},{nfcPlanProposal:{startAt:'2026-12-10T05:00:00Z',endAt:'2026-12-11T05:00:00Z'}}])
  assert.equal(nfcScheduleCorrection({...input,...patch}),undefined);
});
test('preserves local overnight ordering and uses the summer Warsaw offset',()=>{
 const overnight={...input,localDate:'2026-07-10',startTime:'21:50',endTime:'06:05',endAt:'2026-07-11T04:05:00Z',
  nfcTaps:{startAt:'2026-07-10T19:50:01Z',endAt:'2026-07-11T04:05:03Z'},
  nfcPlanProposal:{startAt:'2026-07-10T20:00:00Z',endAt:'2026-07-11T04:00:00Z'}};
 assert.deepEqual(nfcScheduleCorrection(overnight),{startTime:'22:00',endTime:'06:00'});
});
