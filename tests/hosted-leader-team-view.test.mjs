import assert from 'node:assert/strict';
import {test} from 'node:test';
import {leaderReviewCounts,visibleLeaderTeam} from '../src/hosted/leader-team-view.ts';

test('review counts contain only unsent reviews at the active site',()=>{
 const row=(membership_id,state,worksite_id='site',sent=false)=>({membership_id,state,worksite_id,sent});
 const counts=leaderReviewCounts([row('a','needs-review'),row('a','needs-review'),row('b','needs-review'),row('a','needs-review','other'),row('a','needs-review','site',true),row('a','needs-confirmation'),row('a','ready')],'site');
 assert.deepEqual([...counts],[['a',2],['b',1]]);
});

const folders=[{id:'early',name:'Morning'},{id:'empty',name:'Empty folder'}];
const workers=[
 {membershipId:'a',organizationName:'Agency One',accepted:true,folderId:null},
 {membershipId:'b',organizationName:'Agency Two',accepted:true,folderId:'early'},
 {membershipId:'c',organizationName:'Agency One',accepted:false,folderId:null},
 {membershipId:'d',organizationName:'Agency Two',accepted:false,folderId:null},
];
const label=id=>({a:'Irena',b:'Maria',c:'Jan',d:'Ola'})[id]??'';
test('the team view separates accepted workers and explicitly unassigned candidates',()=>{
 const view=visibleLeaderTeam(folders,workers,'',label);
 assert.equal(view.ownCount,2);assert.equal(view.availableCount,2);
 assert.deepEqual(view.withoutFolder.map(w=>w.membershipId),['a']);
 assert.deepEqual(view.groups.map(f=>[f.id,...f.workers.map(w=>w.membershipId)]),[['early','b'],['empty']]);
 assert.deepEqual(view.available.map(w=>w.membershipId),['c','d']);
 assert.equal(view.matchesOwned,2);
});
test('search filters visible rows, not role counts, and hides unrelated empty folders',()=>{
 const agency=visibleLeaderTeam(folders,workers,' agency two ',label);
 assert.equal(agency.ownCount,2);assert.equal(agency.availableCount,2);
 assert.equal(agency.withoutFolder.length,0);
 assert.deepEqual(agency.groups.map(f=>[f.id,...f.workers.map(w=>w.membershipId)]),[['early','b']]);
 assert.deepEqual(agency.available.map(w=>w.membershipId),['d']);
 assert.equal(agency.matchesOwned,1);
 const name=visibleLeaderTeam(folders,workers,' Jan ',label);
 assert.equal(name.matchesOwned,0);assert.deepEqual(name.groups,[]);
 assert.deepEqual(name.available.map(w=>w.membershipId),['c']);
});
