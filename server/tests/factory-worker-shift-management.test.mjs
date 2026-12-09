import test from 'node:test';
import assert from 'node:assert/strict';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';

const origin='https://timeax.pl';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),worker=id(2),worksiteId=id(3),shift=id(4),operationId=id(5);
const cancellation={worksiteId,operationId,id:shift,revision:1,confirmed:true};
const correction={worksiteId,operationId,id:shift,revision:2,localDate:'2026-12-09',startTime:'18:00',endTime:'22:00',breakStatus:'not-taken',breakMinutes:0,breakTreatment:'unpaid',comment:'',reason:'Change shift estimate'};
function fixture(role='worker',result={}){
 const calls=[];
 const handler=createFactoryTimecardsHandler({origin,now:()=>0,
  resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:id(9),emailConfirmed:true,isAnonymous:false,expiresAt:100,
   isActive:async()=>true,workspaceRole:role,workspaceMembershipId:worker,workspaceWorksites:[worksiteId]}),
  store:{async invoke(...args){calls.push(args);return result}}});
 return {calls,post:(action,body,from=origin)=>handler(new Request(origin+'/api/factory-timecards/'+org+'/'+action,
  {method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)}))};
}
test('connected manual worker cancellation validates confirmation and returns only the exact receipt',async()=>{
 const x=fixture('worker',{id:shift,revision:2,cancelled:true,notForClient:'ignored'});
 const response=await x.post('worker-cancel',cancellation);
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{id:shift,revision:2,cancelled:true});
 assert.deepEqual(x.calls[0].slice(1),['worker-cancel',{...cancellation,organizationId:org}]);
 for(const bad of [{...cancellation,confirmed:false},{...cancellation,membershipId:worker},{...cancellation,revision:1.5}]){
  assert.equal((await x.post('worker-cancel',bad)).status,400);
 }
 assert.equal((await x.post('worker-cancel',cancellation,'https://different.example')).status,403);
 assert.equal(x.calls.length,1);
 assert.equal((await fixture('team_leader').post('worker-cancel',cancellation)).status,403);
 assert.equal((await fixture('worker',{id:id(8),revision:2,cancelled:true}).post('worker-cancel',cancellation)).status,503);
});
test('tentative correction option is a verified worker-only true flag; receipt is exact and bounded',async()=>{
 const x=fixture('worker',{id:shift,revision:3,state:'needs-review',tentative:true});
 const response=await x.post('correct',{...correction,allowProvisional:true});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{id:shift,revision:3,saved:true,tentative:true});
 assert.equal(x.calls[0][2].membershipId,worker);
 assert.equal(x.calls[0][2].allowProvisional,true);
 const normal=await x.post('correct',correction);
 assert.equal(normal.status,200);assert.deepEqual(await normal.json(),{id:shift,revision:3,saved:true});
 assert.equal((await x.post('correct',{...correction,allowProvisional:false})).status,400);
 assert.equal((await x.post('correct',{...correction,allowProvisional:true,membershipId:worker})).status,403);
 assert.equal((await fixture('team_leader').post('correct',{...correction,membershipId:worker,allowProvisional:true})).status,400);
 assert.equal((await fixture('worker',{id:shift,revision:3,state:'needs-review'}).post('correct',{...correction,allowProvisional:true})).status,503);
});
