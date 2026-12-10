import assert from 'node:assert/strict';
import test from 'node:test';
import {ownFactoryTimecard} from '../src/hosted/own-staff-timecard.ts';
const scope={organizationId:'own-factory',workers:[{id:'a',name:'Own A'}],sites:[{id:'site',name:'Shop'}]};
const row={id:'one',organizationId:'own-factory',worksiteId:'site',membershipId:'a',revision:1,status:'approved',data:{localDate:'2028-02-05',startTime:'06:00',grossMinutes:480,paidMinutes:450,breakMinutes:30}};
const input={organizationId:'own-factory',month:'2028-02',workerIds:['a'],rows:[row],paidMinutes:450,grossMinutes:480};
test('factory view uses exact factory staff hours and full month in the shared table',()=>{
 const p=ownFactoryTimecard(input,scope,'preview','All sites');
 assert.deepEqual([p.source,p.status,p.dateFrom,p.dateTo,p.rows[0].workerLabel.name,p.paidMinutes],['factory-own','preview','2028-02-01','2028-02-29','Own A',450]);
 assert.equal(ownFactoryTimecard(input,scope,'archived','All sites').status,'archived');
});
test('factory view rejects foreign records, duplicated rows, wrong workforce and mismatched totals',()=>{
 for(const mismatched of [{organizationId:'agency'}, {rows:[{...row,organizationId:'agency'}]}, {rows:[row,row]}, {workerIds:['other']}, {paidMinutes:451}]){
  assert.equal(ownFactoryTimecard({...input,...mismatched},scope,'archived','All sites'),undefined);
 }
});
