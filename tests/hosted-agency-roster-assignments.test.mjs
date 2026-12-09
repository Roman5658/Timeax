import assert from 'node:assert/strict';
import {test} from 'node:test';
import {agencyRosterAssignments,matchesAgencyRosterSite} from '../src/hosted/agency-roster-assignments.ts';

const agency='agency',worker='employee',site='factory-a',otherSite='factory-b',internalSite='internal';
const startsAt='2026-12-01T00:00:00Z';
const placement=(extra={})=>({agencyId:agency,worksiteId:site,membershipId:worker,startsAt,state:'approved',...extra});
const internal=(extra={})=>({organizationId:agency,worksiteId:internalSite,membershipId:worker,startsAt,state:'active',...extra});
function read(factory,local=[]){return agencyRosterAssignments(agency,new Set([internalSite]),new Set([site,otherSite]),local,factory).get(worker)??[]}
const siteIds=rows=>rows.map(r=>r.worksiteId);

test('revocation removes exactly one factory assignment, retaining other sites and employment display',()=>{
 const first=placement(),second=placement({worksiteId:otherSite});
 assert.deepEqual(siteIds(read([first,second],[internal()])),[internalSite,site,otherSite]);
 const revoked=read([{...first,state:'revoked'},second],[internal()]);
 assert.deepEqual(siteIds(revoked),[internalSite,otherSite]);
 assert.equal(matchesAgencyRosterSite(revoked,site,true),false);
 assert.equal(matchesAgencyRosterSite(revoked,otherSite,true),true);
 assert.equal(matchesAgencyRosterSite(revoked,'none',true),false);
 assert.equal(matchesAgencyRosterSite(revoked,'',true),true);
});

test('removing the only assignment keeps the worker in the roster and shows them as unassigned after verification',()=>{
 const list=read([placement({state:'revoked'}),placement({state:'pending'})]);
 assert.deepEqual(list,[]);
 assert.equal(matchesAgencyRosterSite(list,'',false),true);
 assert.equal(matchesAgencyRosterSite(list,'none',false),false);
 assert.equal(matchesAgencyRosterSite(list,'none',true),true);
});

test('an unrelated agency, site or employee does not create an assignment for this worker',()=>{
 assert.deepEqual(read([
  placement({agencyId:'outside'}),placement({worksiteId:'disconnected'}),placement({membershipId:'other-worker'}),
 ],[internal({organizationId:'outside'}),internal({state:'revoked'})]),[]);
});
