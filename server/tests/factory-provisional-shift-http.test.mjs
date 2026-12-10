import assert from 'node:assert/strict';
import test from 'node:test';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
const uid=n=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0'),org=uid(1),site=uid(2),member=uid(3),foreign=uid(4);
const origin='https://timeax.pl',payload={worksiteId:site,operationId:uid(5),id:uid(6),revision:1,reason:'Actual end',localDate:'2026-12-09',startTime:'18:00',endTime:'22:00',breakStatus:'not-taken',breakMinutes:0,breakTreatment:'unpaid',comment:''};
const req=(verb,body)=>new Request(origin+'/api/factory-timecards/'+org+'/'+verb,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
test('factory self correction uses bound membership and assigned site, never a worker-supplied identity or forecast flag',async()=>{
 const writes=[];
 const run=createFactoryTimecardsHandler({origin,now:()=>1,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:uid(7),emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true,workspaceRole:'worker',workspaceMembershipId:member,workspaceWorksites:[site]}),store:{async invoke(actor,action,body){writes.push({action,body});return {id:payload.id,revision:2,state:'needs-review'}}}});
 const response=await run(req('correct',payload));assert.equal(response.status,200);assert.deepEqual(await response.json(),{id:payload.id,revision:2,saved:true});
 assert.equal(writes[0].body.membershipId,member);assert.equal(writes[0].body.data.endTime,'22:00');assert.equal(writes[0].body.reason,'Actual end');
 assert.equal((await run(req('correct',{...payload,membershipId:foreign}))).status,403);
 assert.equal((await run(req('correct',{...payload,worksiteId:foreign}))).status,409);
 assert.equal((await run(req('correct',{...payload,provisional:false}))).status,400);
 assert.equal(writes.length,1);
});
test('review may carry explicit foreman confirmation and cannot carry a false confirmation',async()=>{
 const writes=[];const run=createFactoryTimecardsHandler({origin,now:()=>1,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:uid(7),emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true,workspaceRole:'team_leader'}),store:{async invoke(actor,action,body){writes.push(body);return {id:body.id,revision:2,state:'ready'}}}});
 const body={worksiteId:site,operationId:uid(5),id:uid(6),revision:1};
 assert.equal((await run(req('review',{...body,confirmed:true}))).status,200);assert.equal(writes[0].confirmed,true);
 assert.equal((await run(req('review',{...body,confirmed:false}))).status,400);
});
test('confirmed placement release propagates only a verified receipt and gives a clear open-NFC result',async()=>{
 const writes=[];
 let state='revoked';
 const run=createFactoryTimecardsHandler({origin,now:()=>1,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:uid(7),emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true,workspaceRole:'team_leader'}),store:{async invoke(actor,action,body){
  writes.push({action,body});
  if(state==='active-shift')throw Object.assign(Error('Open NFC shift at this site'),{code:'P0002'});
  return {id:body.id,state};
 }}});
 const body={worksiteId:site,operationId:uid(5),id:uid(6)};
 assert.equal((await run(req('revoke-placement',{...body,confirmed:false}))).status,400);
 assert.equal(writes.length,0);
 const confirmed={...body,confirmed:true};
 const saved=await run(req('revoke-placement',confirmed));
 assert.equal(saved.status,200);assert.equal(writes[0].body.confirmed,true);
 assert.deepEqual(await saved.json(),{id:body.id,state:'revoked'});
 state='active-shift';
 const blocked=await run(req('revoke-placement',confirmed));
 assert.equal(blocked.status,409);assert.deepEqual(await blocked.json(),{error:'active-shift'});
 state='unknown';
 assert.equal((await run(req('revoke-placement',confirmed))).status,503);
});
test('NFC review requests accept only explicit reasons and exact revision receipts from a worker session',async()=>{
 const writes=[];
 let role='worker',revision=2;
 const run=createFactoryTimecardsHandler({origin,now:()=>1,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:uid(7),emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true,workspaceRole:role,workspaceMembershipId:member,workspaceWorksites:[site]}),store:{async invoke(actor,action,body){
  writes.push({action,body});return {id:body.id,revision,state:'needs-review'};
 }}});
 const body={worksiteId:site,operationId:uid(5),id:uid(6),revision:1,reason:'Check the end'};
 assert.equal((await run(req('worker-request-review',{...body,reason:'  '}))).status,400);
 assert.equal((await run(req('worker-request-review',{...body,paidMinutes:0}))).status,400);
 role='team_leader';
 assert.equal((await run(req('worker-request-review',body))).status,403);
 assert.equal(writes.length,0);
 role='worker';
 const saved=await run(req('worker-request-review',body));
 assert.equal(saved.status,200);assert.deepEqual(await saved.json(),{id:body.id,revision:2,state:'needs-review'});
 assert.equal(writes[0].body.reason,body.reason);
 revision=7;assert.equal((await run(req('worker-request-review',body))).status,503);
});
test('agency approves an exact received timesheet, independently from reading it',async()=>{
 const writes=[];
 let role='agency_admin';
 const run=createFactoryTimecardsHandler({origin,now:()=>1,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:uid(7),emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true,workspaceRole:role}),store:{async invoke(actor,action,body){
  writes.push({action,body});return {id:body.id,state:'approved',approvedAt:'2026-12-10T09:00:00Z'};
 }}});
 assert.equal((await run(req('approve-receipt',{id:uid(6),confirmed:false}))).status,400);
 role='team_leader';
 assert.equal((await run(req('approve-receipt',{id:uid(6),confirmed:true}))).status,403);
 assert.equal(writes.length,0);
 role='agency_admin';
 assert.equal((await run(req('approve-receipt',{id:uid(6),confirmed:true}))).status,200);
 assert.deepEqual(writes,[{action:'approve-receipt',body:{id:uid(6),confirmed:true,organizationId:org}}]);
});
test('exact send validates the bounded multi-worker scope and a verified receipt count',async()=>{
 const writes=[];
 let rowsCount=2;
 const run=createFactoryTimecardsHandler({origin,now:()=>1,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:uid(7),emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true,workspaceRole:'team_leader'}),store:{async invoke(actor,action,body){
  writes.push({action,body});return {id:uid(8),state:'received',rowsCount};
 }}});
 const body={worksiteId:site,operationId:uid(5),agencyId:foreign,dateFrom:'2026-12-01',dateTo:'2026-12-10',confirmed:true};
 const expectedDigest='a'.repeat(64), workerIds=[member,uid(10)];
 assert.equal((await run(req('send',{...body,workerIds}))).status,400);
 assert.equal((await run(req('send',{...body,workerIds,expectedDigest:'bad'}))).status,400);
 assert.equal((await run(req('send',{...body,workerIds:[member,member],expectedDigest}))).status,400);
 assert.equal((await run(req('send',{...body,workerIds:[],expectedDigest}))).status,400);
 assert.equal((await run(req('send',{...body,workerIds,expectedDigest,confirmed:false}))).status,400);
 assert.equal(writes.length,0);
 const response=await run(req('send',{...body,workerIds,expectedDigest}));
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{id:uid(8),state:'received',rowsCount:2});
 assert.deepEqual(writes[0].body.workerIds,workerIds);
 rowsCount=0;assert.equal((await run(req('send',{...body,workerIds,expectedDigest}))).status,503);
});
