import test from 'node:test';
import assert from 'node:assert/strict';
import {receiptInputsFromSharedRates,receiptWagePreview} from '../src/hosted/received-wage-preview.ts';
import {agencyPayEstimates} from '../src/hosted/agency-pay-estimate.ts';

const row={id:'shift',membershipId:'worker',data:{localDate:'2026-12-10',paidMinutes:450}};
const snap={source:'connected-factory',status:'received',organizationId:'org',dateFrom:'2026-12-01',dateTo:'2026-12-31',rows:[row]};
const existing={workerId:'worker',basis:'gross',effectiveMonth:'2026-11',rateCents:3050,deductions:[{name:'Monthly',cents:3800}],revision:1};
const unrelated={...existing,workerId:'another',rateCents:99999};
test('received timesheet pulls saved exact month rate and never copies a monthly deduction into a receipt',()=>{
 const seen=receiptInputsFromSharedRates(snap,[existing,unrelated],new Map());
 assert.deepEqual(seen.get('worker'),{rate:'30.50',deduction:''});
 const amounts=receiptWagePreview(snap,seen).byWorker.get('worker');
 assert.equal(amounts.grossCents,22875);
 assert.equal(amounts.netCents,undefined);
 const local=new Map([['worker',{rate:'99',deduction:'15.75'}]]);
 assert.equal(receiptWagePreview(snap,receiptInputsFromSharedRates(snap,[existing,unrelated],local)).byWorker.get('worker').netCents,21300);
 assert.equal(agencyPayEstimates(snap,[existing]).get('worker').months[0].rateCents,3050);
});
test('editing December updates both rate reads but not November; incompatible months are never coerced to one rate',()=>{
 const updated={...existing,effectiveMonth:'2026-12',rateCents:3200};
 assert.equal(agencyPayEstimates(snap,[existing,updated]).get('worker').months[0].rateCents,3200);
 assert.equal(receiptInputsFromSharedRates(snap,[existing,updated],new Map()).get('worker').rate,'32.00');
 assert.equal(receiptInputsFromSharedRates({...snap,dateFrom:'2026-11-25'},[existing,updated],new Map()).size,0);
 assert.equal(receiptInputsFromSharedRates(snap,[{...updated,basis:'net'}],new Map()).size,0);
 assert.equal(receiptInputsFromSharedRates(snap,[unrelated],new Map()).size,0);
});
