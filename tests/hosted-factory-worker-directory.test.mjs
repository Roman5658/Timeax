import test from 'node:test';
import assert from 'node:assert/strict';
import {groupFactoryAgencyWorkers} from '../src/hosted/factory-worker-directory.ts';
import {parseFactoryHours} from '../src/hosted/factory-timecards.ts';

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const factory=id(1),a=id(2),b=id(3),site=id(4),other=id(5),foreign=id(6),worker=id(7),second=id(8),leader=id(9),admin=id(10);
const row=(agencyId,agencyName,worksiteId,membershipId,leaderId)=>({agencyId,agencyName,worksiteId,membershipId,leaderId});
test('count distinct memberships per agency, keep both site rows, omit ended/future/foreign/direct assignments',()=>{
 const rows=[row(a,'A',site,worker,leader),row(a,'A',site,worker,leader),row(a,'A',other,worker,null),row(b,'B',site,second,undefined),row(a,'A',foreign,worker,leader),row(factory,'Plant',site,second,leader),{...row(a,'A',site,second,null),validUntil:'2026-03-01T00:00:00Z'},{...row(b,'B',site,worker,null),validFrom:'2026-04-01T00:00:00Z'}];
 const result=groupFactoryAgencyWorkers(rows,factory,new Set([site,other]),'en',Date.parse('2026-03-10T00:00:00Z'));
 assert.deepEqual(result.map(g=>[g.name,g.people,g.rows.length]),[['A',1,2],['B',1,1]]);
 assert.deepEqual(result[0].rows.map(r=>r.leaderId),[leader,null]);
 assert.equal(result[1].rows[0].leaderId,undefined);
});
test('admin assignment DTO rejects malformed foreman ids and foreign sites and accepts compatibility absence',()=>{
 const context={organizationId:factory,membershipId:admin,role:'factory_admin',factoryAdminRead:true,sites:[{id:site,factoryId:factory,name:'Our site',mode:'self',modeRevision:1}],agencies:[],workers:[],placements:[],shifts:[],archive:[]};
 for(const value of [undefined,null,leader])assert.equal(parseFactoryHours({...context,assignments:[row(a,'A',site,worker,value)]},factory).assignments[0].leaderId,value);
 for(const entry of [row(a,'A',foreign,worker,leader),row(a,'A',site,worker,'invalid')])assert.throws(()=>parseFactoryHours({...context,assignments:[entry]},factory));
});
