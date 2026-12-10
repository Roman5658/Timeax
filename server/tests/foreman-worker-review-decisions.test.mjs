import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const id=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://timeax.pl';
const leader={state:'verified',issuer:ISSUER,subject:id(9),emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+60_000,isActive:async()=>true,workspaceRole:'team_leader'};
const request={id:id(2),worksiteId:id(3),operationId:id(4),revision:2};
const forecast={...request,membershipId:id(5),reason:'Observed at the site',localDate:'2026-12-10',startTime:'06:00',endTime:'14:00',breakStatus:'not-reported',breakMinutes:0,breakTreatment:'unpaid',comment:'',allowProvisional:true};
const post=(action,body,from=origin)=>new Request(origin+'/api/factory-timecards/'+id(1)+'/'+action,{method:'POST',headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)});

test('review corrections normalize a Warsaw forecast but only allow it through exact foreman opt-in and receipt',async()=>{
 const calls=[];let role='team_leader';
 const handle=createFactoryTimecardsHandler({origin,resolveSession:async()=>({...leader,workspaceRole:role}),store:{async invoke(actor,action,body){calls.push([actor,action,body]);return {id:request.id,revision:3,state:'needs-review',tentative:true,workerReason:'do not echo'};}}});
 const saved=await handle(post('review-request-correct',forecast));
 assert.equal(saved.status,200);assert.deepEqual(await saved.json(),{id:request.id,revision:3,state:'needs-review',tentative:true});
 assert.equal(calls[0][2].data.startAt,'2026-12-10T05:00:00.000Z');assert.equal(calls[0][2].data.endAt,'2026-12-10T13:00:00.000Z');assert.equal(calls[0][2].allowProvisional,true);
 assert.equal((await handle(post('review-request-correct',{...forecast,allowProvisional:false}))).status,400);
 assert.equal((await handle(post('review-request-correct',{...forecast,nfcTaps:{}}))).status,400);
 assert.equal((await handle(post('review-request-correct',{...forecast,allowProvisional:undefined}))).status,503);
 role='worker';assert.equal((await handle(post('review-request-correct',forecast))).status,403);
 assert.equal(calls.length,2);
});
test('review decisions require the exact foreman request identity and return only scoped state',async()=>{
 let role='team_leader';const calls=[];
 const handle=createFactoryTimecardsHandler({origin,resolveSession:async()=>({...leader,workspaceRole:role}),store:{async invoke(_,action,body){calls.push(body);return {id:request.id,revision:3,state:'ready',...(action==='review-request-reject'?{reviewRequestDeclined:true}:{}),rawPrivate:'omitted'};}}});
 let response=await handle(post('review-request-confirm',{...request,confirmed:true}));
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{id:request.id,revision:3,state:'ready'});
 response=await handle(post('review-request-reject',{...request,reason:'Original time is correct'}));
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{id:request.id,revision:3,state:'ready',reviewRequestDeclined:true});
 assert.equal(calls[1].reason,'Original time is correct');
 assert.equal((await handle(post('review-request-confirm',{...request,confirmed:false}))).status,400);
 assert.equal((await handle(post('review-request-reject',{...request,reason:' '}))).status,400);
 assert.equal((await handle(post('review-request-reject',{...request,reason:'No',revision:undefined}))).status,400);
 for(const disallowed of ['agency_admin','factory_admin','worker']){
  role=disallowed;
  assert.equal((await handle(post('review-request-reject',{...request,reason:'No'}))).status,403);
 }
 assert.equal(calls.length,2);
});
