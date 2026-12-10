import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const id=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://timeax.pl';
const leader={state:'verified',issuer:ISSUER,subject:id(9),emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+60_000,isActive:async()=>true,workspaceRole:'team_leader'};
const pick={id:id(2),worksiteId:id(3),operationId:id(4),revision:2};
const observe={...pick,membershipId:id(5),reason:'Observed at the site',localDate:'2026-12-10',startTime:'06:00',endTime:'14:00',breakStatus:'not-reported',breakMinutes:0,breakTreatment:'unpaid',comment:''};
const post=(action,body,from=origin)=>new Request(origin+'/api/factory-timecards/'+id(1)+'/'+action,{method:'POST',headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)});

test('NFC foreman proposal uses a normalized Warsaw shift draft, no client-provided raw taps or nested metadata',async()=>{
 const calls=[];const handle=createFactoryTimecardsHandler({origin,resolveSession:async()=>leader,store:{async invoke(actor,action,body){calls.push([actor,action,body]);return {id:pick.id,revision:3,state:'needs-review',proposalPending:true};}}});
 const staged=await handle(post('presence-observe',observe));
 assert.equal(staged.status,200);assert.deepEqual(await staged.json(),{id:pick.id,revision:3,state:'needs-review',proposalPending:true});
 const [[actor,action,body]]=calls;
 assert.equal(actor.subject,leader.subject);assert.equal(action,'presence-observe');assert.equal(body.membershipId,observe.membershipId);
 assert.equal(body.organizationId,id(1));assert.equal(body.data.startAt,'2026-12-10T05:00:00.000Z');assert.equal(body.data.paidMinutes,480);
 assert.equal((await handle(post('presence-observe',{...observe,nfcTaps:{}}))).status,400);
 assert.equal((await handle(post('presence-observe',{...observe,data:{}}))).status,400);
 assert.equal((await handle(post('presence-observe',observe,'https://elsewhere.invalid'))).status,403);
 assert.equal(calls.length,1);
});

test('only the verified foreman chooses a saved source by exact row ID, site and revision',async()=>{
 let role='team_leader',forced,seen;
 const handle=createFactoryTimecardsHandler({origin,resolveSession:async()=>({...leader,workspaceRole:role}),store:{async invoke(_,action,body){seen=body;return {id:pick.id,revision:3,state:'ready',selectedSource:forced??(action==='presence-select-nfc'?'nfc':'foreman'),hoursChanged:true};}}});
 for(const choice of ['nfc','foreman']){
  const r=await handle(post('presence-select-'+choice,pick));
  assert.equal(r.status,200);assert.equal((await r.json()).selectedSource,choice);
  assert.deepEqual(seen,{...pick,organizationId:id(1)});
 }
 assert.equal((await handle(post('presence-select-nfc',{...pick,reason:'other'}))).status,400);
 assert.equal((await handle(post('presence-select-foreman',{...pick,startTime:'06:00'}))).status,400);
 assert.equal((await handle(post('presence-select-foreman',{...pick,revision:0}))).status,400);
 forced='nfc';assert.equal((await handle(post('presence-select-foreman',pick))).status,503);
 for(const disallowed of ['agency_admin','factory_admin','worker']){
  role=disallowed;
  for(const action of ['presence-select-nfc','presence-select-foreman','presence-observe'])
   assert.equal((await handle(post(action,action==='presence-observe'?observe:pick))).status,403);
 }
});
