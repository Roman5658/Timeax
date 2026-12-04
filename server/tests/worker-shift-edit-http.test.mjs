import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createTimecardsHandler} from '../lib/timecards.server.mjs';
const id=n=>'78000000-1111-4222-8333-'+String(n).padStart(12,'0');
const origin='https://timeax.example',organizationId=id(1);
const body={id:id(2),worksiteId:id(3),operationId:id(4),revision:1,localDate:'2026-12-04',
 startTime:'06:00',endTime:'12:00',comment:'',breakStatus:'taken',breakTreatment:'unpaid',breakMinutes:20};
function req(data=body,from=origin){return new Request(origin+'/api/timecards/'+organizationId+'/worker-correct',{
 method:'POST',headers:{origin:from,'Content-Type':'application/json'},body:JSON.stringify(data)
})}
function handler(role,store){
 return createTimecardsHandler({origin,now:()=>0,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:id(5),
  emailConfirmed:true,isAnonymous:false,expiresAt:1,workspaceRole:role,isActive:async()=>true}),store:{invoke:store}});
}
test('saved shift edits keep the original ID, revision, and recorded break',async()=>{
 const worker=handler('worker',async(actor,action,input)=>{
  assert.equal(actor.subject,id(5));assert.equal(action,'worker-correct');assert.equal(input.organizationId,organizationId);
  assert.equal(input.id,body.id);assert.equal(input.revision,1);assert.equal(input.data.breakMinutes,20);assert.equal(input.data.paidMinutes,340);
  return {id:input.id,revision:2,saved:true};
 });
 assert.equal((await worker(req())).status,200);
});
test('saved shift edit signals review only for the matching original shift',async()=>{
 let targetShiftId=body.id;
 const worker=handler('worker',async()=>({id:id(7),state:'pending',targetShiftId}));
 const pending=await worker(req());
 assert.equal(pending.status,202);assert.equal((await pending.json()).targetShiftId,body.id);
 targetShiftId=id(8);assert.equal((await worker(req())).status,503);
});
test('invalid edits and other roles cannot reach the write',async()=>{
 const stop=async()=>{assert.fail('write called')};
 assert.equal((await handler('agency_admin',stop)(req())).status,403);
 assert.equal((await handler('worker',stop)(req(body,'https://different.example'))).status,403);
 assert.equal((await handler('worker',stop)(req({...body,revision:0}))).status,400);
 assert.equal((await handler('worker',stop)(req({...body,role:'agency_admin'}))).status,400);
});
