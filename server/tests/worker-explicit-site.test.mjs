
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createTimecardsHandler} from '../lib/timecards.server.mjs';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';

const id=n=>'12345678-1234-4123-8123-'+String(n).padStart(12,'0');
const origin='https://timeax.example',org=id(1),worker=id(2),internal=id(3),factory=id(4),foreign=id(5);
const session={state:'verified',issuer:ISSUER,subject:id(6),emailConfirmed:true,isAnonymous:false,expiresAt:1,workspaceRole:'worker',workspaceMembershipId:worker,workspaceWorksites:[internal,factory],isActive:async()=>true};
const body={operationId:id(7),localDate:'2026-12-09',startTime:'08:00',endTime:'16:00',breakStatus:'not-reported',breakMinutes:0,breakTreatment:'unpaid',comment:''};
const request=(lane,fields)=>new Request(origin+'/api/'+lane+'/'+org+'/create',{
 method:'POST',headers:{origin,'Content-Type':'application/json'},
 body:JSON.stringify({...body,...fields})
});
test('worker with more than one assignment must pick a site; only a current authorized manual agency site saves',async()=>{
 const writes=[];
 const handler=createTimecardsHandler({origin,now:()=>0,resolveSession:async()=>session,store:{async invoke(_actor,action,input){
  if(action==='context')return {organizationId:org,membershipId:worker,role:'worker',worksites:[{id:internal,manualEntry:true}]};
  writes.push(input);return {id:id(8),revision:1,saved:true};
 }}});
 assert.equal((await handler(request('timecards',{}))).status,409);
 assert.equal((await handler(request('timecards',{worksiteId:foreign}))).status,409);
 assert.equal((await handler(request('timecards',{worksiteId:factory}))).status,403);
 assert.equal((await handler(request('timecards',{worksiteId:'not-a-site'}))).status,400);
 assert.equal((await handler(request('timecards',{worksiteId:internal,membershipId:id(9)}))).status,400);
 assert.equal(writes.length,0);
 assert.equal((await handler(request('timecards',{worksiteId:internal}))).status,200);
 assert.equal(writes[0].worksiteId,internal);
 assert.equal(writes[0].organizationId,org);
});
test('connected factory worker submission forwards only an assigned site and the authenticated membership',async()=>{
 const writes=[];
 const handler=createFactoryTimecardsHandler({origin,now:()=>0,resolveSession:async()=>session,store:{async invoke(_actor,action,input){
  assert.equal(action,'create');
  if(input.worksiteId!==factory)throw Object.assign(Error('Entry mode does not permit actor'),{code:'42501'});
  writes.push(input);return {id:id(8),revision:1,state:'needs-review'};
 }}});
 assert.equal((await handler(request('factory-timecards',{}))).status,409);
 assert.equal((await handler(request('factory-timecards',{worksiteId:foreign}))).status,409);
 assert.equal((await handler(request('factory-timecards',{worksiteId:internal}))).status,403);
 assert.equal((await handler(request('factory-timecards',{worksiteId:factory,membershipId:id(9)}))).status,403);
 assert.equal(writes.length,0);
 const result=await handler(request('factory-timecards',{worksiteId:factory}));
 assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{id:id(8),revision:1,saved:true});
 assert.equal(writes[0].worksiteId,factory);
 assert.equal(writes[0].membershipId,worker);
 assert.equal(writes[0].organizationId,org);
});
