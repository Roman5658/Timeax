import assert from 'node:assert/strict';
import test from 'node:test';
import {foremanSendDigest,foremanSendManifest,selectForemanSendRows} from '../src/hosted/foreman-timesheet-selection.ts';

const shift=(id,worker,data={},extras={})=>({id,revision:1,membership_id:worker,worksite_id:'site',agency_id:'agency',state:'ready',sent:false,data:{localDate:'2026-12-10',endAt:'2026-12-10T12:00:00Z',...data},...extras});
const scopes=shifts=>({organizationId:'factory',role:'team_leader',sites:[{id:'site',factoryId:'factory'}],agencies:[{id:'agency',worksiteId:'site'}],shifts});
const period={worksiteId:'site',agencyId:'agency',dateFrom:'2026-12-01',dateTo:'2026-12-31'};
test('multi-worker exact scope excludes other sites/agencies and sent entries without ignoring pending and future rows',()=>{
 const rows=[shift('a','1'),shift('b','2'),shift('c','3'),shift('d','2',{}, {sent:true}),
  shift('e','1',{}, {agency_id:'foreign'}),shift('f','1',{}, {worksite_id:'foreign'}),shift('g','2',{}, {state:'needs-review'}),
  shift('h','2',{endAt:'2026-12-15T12:00:00Z'}),shift('i','2',{}, {tentative:true}),shift('j','2',{localDate:'2026-11-30'})];
 const result=selectForemanSendRows(scopes(rows),{...period,workerIds:['1','2']},Date.parse('2026-12-11T00:00Z'));
 assert.deepEqual(result.rows.map(r=>r.id),['a','b','g','h','i']);
 assert.deepEqual(result.ready.map(r=>r.id),['a','b']);
 assert.deepEqual(result.pending.map(r=>r.id),['g','h','i']);
 assert.deepEqual(selectForemanSendRows(scopes(rows),{...period,workerIds:[]},0).rows,[]);
});
test('manifest is order independent and binds the exact row revisions',async()=>{
 const rows=[{id:'bb',revision:42},{id:'aa',revision:1}];
 assert.equal(foremanSendManifest(rows),'aa:1,bb:42');
 assert.equal(await foremanSendDigest(rows),await foremanSendDigest([...rows].reverse()));
 assert.notEqual(await foremanSendDigest(rows),await foremanSendDigest([{id:'aa',revision:2},{id:'bb',revision:42}]));
});

test('a saved foreman observation blocks sending only its own unresolved row',()=>{
 const waiting=shift('a','1',{nfcForemanProposal:{data:{startTime:'06:00',endTime:'14:00'}}});
 const ready=shift('b','2');
 const now=Date.parse('2026-12-11T00:00Z');
 assert.deepEqual(selectForemanSendRows(scopes([waiting,ready]),period,now).pending.map(r=>r.id),['a']);
 const subset=selectForemanSendRows(scopes([waiting,ready]),{...period,workerIds:['2']},now);
 assert.deepEqual(subset.pending,[]);
 assert.deepEqual(subset.ready.map(r=>r.id),['b']);
});
