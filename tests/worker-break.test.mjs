import test from 'node:test';
import assert from 'node:assert/strict';
import {breakShiftData,breakTemplateData,readWorkerBreak,validWorkerBreak,workerPaidMinutes,templateShiftMinutes} from '../src/hosted/worker-break.ts';
import {shiftInput} from '../server/lib/timecards-input.mjs';

for (const [mode,minutes,paid] of [['none',0,480],['paid',30,480],['unpaid',30,450]]) {
 test(`${mode}: template round trip, shift payload and server payable hours`,()=>{
  const state={mode,minutes};
  assert.deepEqual(readWorkerBreak(breakTemplateData(state)),state);
  const gross=templateShiftMinutes('06:00','14:00');
  const actual=shiftInput({employmentId:'00000000-0000-4000-8000-000000000001',submissionId:'00000000-0000-4000-8000-000000000002',localDate:'2026-12-08',startTime:'06:00',endTime:'14:00',comment:'',...breakShiftData(state)});
  assert.equal(actual.breakMinutes,minutes);
  assert.equal(actual.breakStatus,mode==='none'?'not-reported':'taken');
  assert.equal(actual.paidMinutes,paid);
  assert.equal(workerPaidMinutes(state,gross),paid);
 });
}
test('legacy paid templates still work; invalid unpaid or overlong breaks cannot be saved',()=>{
 assert.deepEqual(readWorkerBreak({breakTreatment:'paid',breakMinutes:0}),{mode:'paid',minutes:0});
 assert.equal(validWorkerBreak({mode:'paid',minutes:0},480),true);
 assert.equal(validWorkerBreak({mode:'paid',minutes:480},480),false);
 assert.equal(validWorkerBreak({mode:'unpaid',minutes:0},480),false);
 assert.equal(validWorkerBreak({mode:'unpaid',minutes:1.5},480),false);
 assert.equal(validWorkerBreak({mode:'unpaid',minutes:20},20),false);
 assert.equal(templateShiftMinutes('22:00','06:00'),480);
 assert.equal(validWorkerBreak({mode:'none',minutes:0},templateShiftMinutes('08:00','08:00')),false);
});

