import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createTimecardsHandler} from '../lib/timecards.server.mjs';
const id=n=>'12345678-1234-4123-8123-'+String(n).padStart(12,'0');
const origin='https://timeax.example',org=id(1),requestId=id(2);
const request=(action,body)=>new Request(origin+'/api/timecards/'+org+'/'+action,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
const get=(role,writes)=>createTimecardsHandler({origin,now:()=>0,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:id(4),emailConfirmed:true,isAnonymous:false,expiresAt:1,workspaceRole:role,isActive:async()=>true}),store:{async invoke(actor,action,input){
 writes.push({actor,action,input});return {id:requestId,state:action==='earlier-edit'?'waiting':action==='earlier-accept'?'approved':'disputed'};
}}});
const draft={operationId:id(3),localDate:'2026-11-29',startTime:'07:00',endTime:'13:00',breakStatus:'not-reported',breakMinutes:0,breakTreatment:'unpaid',comment:''};
test('only agency can propose normalized hours with a comment',async()=>{
 const calls=[],worker=get('worker',calls),agency=get('agency_admin',calls),input={id:requestId,proposalRevision:0,reviewComment:'Verified schedule',draft};
 assert.equal((await worker(request('earlier-edit',input))).status,403);
 assert.equal((await agency(request('earlier-edit',{...input,reviewComment:' '}))).status,400);
 assert.equal((await agency(request('earlier-edit',input))).status,200);
 assert.equal(calls.length,1);assert.equal(calls[0].input.data.paidMinutes,360);
 assert.equal(calls[0].input.data.localDate,draft.localDate);
});
test('only worker may accept or dispute a concrete proposal revision',async()=>{
 const calls=[],worker=get('worker',calls),agency=get('agency_admin',calls),input={id:requestId,proposalRevision:1};
 assert.equal((await agency(request('earlier-accept',input))).status,403);
 assert.equal((await worker(request('earlier-accept',{...input,proposalRevision:0}))).status,400);
 assert.equal((await worker(request('earlier-dispute',{...input,disputeComment:''}))).status,400);
 assert.equal((await worker(request('earlier-accept',input))).status,200);
 assert.equal((await worker(request('earlier-dispute',{...input,disputeComment:'Wrong hours'}))).status,200);
 assert.equal(calls.length,2);
});
