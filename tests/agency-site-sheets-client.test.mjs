import assert from 'node:assert/strict';
import {test} from 'node:test';
import {agencySiteReport,parseAgencySitePreview,parseSavedAgencySiteSheet} from '../src/hosted/agency-site-sheets.ts';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),worker=id(2),worksite=id(3),archive=id(4),month='2026-12';
const selection={type:'selected',workerIds:[worker]};
const row={id:id(5),membershipId:worker,revision:1,data:{
 localDate:'2026-12-10',timeZone:'Europe/Warsaw',startTime:'06:00',endTime:'14:00',startAt:'2026-12-10T05:00:00Z',endAt:'2026-12-10T13:00:00Z',
 paidMinutes:450,grossMinutes:480,breakMinutes:30,breakStatus:'taken',breakTreatment:'unpaid',comment:''}};
const snapshot={organizationId:org,worksiteId:worksite,worksiteName:'Factory A',month,selection,rows:[row],paidMinutes:450,grossMinutes:480,workerCount:1,pendingCount:0,digest:'a'.repeat(64)};
const meta={id:archive,state:'saved',organizationId:org,worksiteId:worksite,worksiteName:'Factory A',month,workerCount:1,paidMinutes:450,createdAt:'2026-12-12T08:47:00Z',snapshot};

test('a saved site timesheet carries scoped hours and does not provide a separate payroll source',()=>{
 const checked=parseSavedAgencySiteSheet(meta,org,archive);
 const report=agencySiteReport(checked);
 assert.equal(report.rows[0].worksiteId,worksite);
 assert.equal(report.rows[0].membershipId,worker);
 assert.equal(report.source,'factory-monthly');
 assert.equal(report.worksiteId,'');
 assert.equal(report.paidMinutes,450);
 assert.deepEqual(report.provisionalRows,[]);
});
test('exact doc rejects foreign agency, mismatched site, month or document and pending or incorrect amounts',()=>{
 assert.throws(()=>parseSavedAgencySiteSheet(meta,id(9),archive));
 assert.throws(()=>parseSavedAgencySiteSheet(meta,org,id(9)));
 for(const patch of [{worksiteId:id(9)},{month:'2026-11'},{pendingCount:1},{paidMinutes:440},{rows:[{...row,membershipId:id(9)}]},{rows:[row,row]}]){
  assert.throws(()=>parseSavedAgencySiteSheet({...meta,snapshot:{...snapshot,...patch}},org,archive));
 }
 assert.throws(()=>parseAgencySitePreview(snapshot,org,{worksiteId:worksite,month,selection:{type:'all'}}));
 assert.equal(parseAgencySitePreview({...snapshot,pendingCount:1},org).pendingCount,1);
});
