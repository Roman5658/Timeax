import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assembleAgencyOperations} from '../lib/agency-operations.mjs';
import {INTEGRATED_LANES} from '../lib/integrated.contract.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {TEAM_FUNCTION} from '../lib/team-workflow.server.mjs';
import {WORKER_TERMS_ROLE,WORKER_TERMS_SHA256,WORKER_TERMS_VERSION} from '../lib/worker-terms.mjs';

const url='https://timeax.pl',uuid=n=>'12345678-1234-4123-8123-'+String(n).padStart(12,'0');
const org=uuid(1),member=uuid(2),other=uuid(3),site=uuid(4),subject=uuid(5),entry=uuid(6);
const root='/api/team/'+org+'/';
const message={operationId:uuid(7),siteId:site,recipients:[uuid(8)],payload:{text:'Fixture'}};
async function setup(role,accepted=false,kind='factory'){
 const calls=[];
 const worker=INTEGRATED_LANES.find(l=>l.id==='worker'),factoryTimecards=INTEGRATED_LANES.find(l=>l.id==='factoryTimecards');
 const config={origin:url,selfService:true,workspaceReadPassword:'w'.repeat(43),agencyOperations:{
  worker:{password:'r'.repeat(43),hashes:Object.fromEntries(worker.functions.map(f=>[f.signature,'a'.repeat(64)]))},
  workerTerms:{password:'a'.repeat(43),sha:'a'.repeat(64)},
  factoryTimecards:{password:'f'.repeat(43),hashes:Object.fromEntries(factoryTimecards.functions.map(f=>[f.signature,'f'.repeat(64)]))},
  team:{password:'t'.repeat(43),inviteKey:'b'.repeat(43),hashes:{[TEAM_FUNCTION.signature]:'b'.repeat(64)}}
 }};
 const bind=await assembleAgencyOperations(config,({role:lane})=>({async preflight(){},async query(_s,args){
  if(lane==='timeax_workspace_read_login')return {rows:args[2]===org?[{membership_id:member,organization_id:org,organization_kind:kind,role,worksites:[]}]:[]};
  if(lane===WORKER_TERMS_ROLE)return {rows:[{value:{version:WORKER_TERMS_VERSION,documentSha256:WORKER_TERMS_SHA256,accepted,acceptedAt:accepted?'2026-11-27T12:00:00Z':null}}]};
  calls.push(args);
  if(lane===factoryTimecards.role&&args[2]==='return-receipt')return {rows:[{value:{ok:true,receiptId:entry,status:'returned'}}]};
  if(lane===factoryTimecards.role&&args[2]==='revoke-placement')return {rows:[{value:{id:entry,state:'revoked'}}]};
  if(lane===factoryTimecards.role&&args[2]==='worker-request-review')return {rows:[{value:{id:entry,revision:2,state:'needs-review'}}]};
  if(lane===factoryTimecards.role&&args[2]==='worker-cancel')return {rows:[{value:{id:entry,revision:2,cancelled:true}}]};
  if(lane===factoryTimecards.role&&['presence-create','review-request-correct','review-request-confirm','review-request-reject','presence-observe','presence-select-foreman','presence-select-nfc'].includes(args[2])){
   const b=JSON.parse(args[3]),a=args[2],revision=b.revision?b.revision+1:1;
   return {rows:[{value:{id:entry,revision,state:'ready',tentative:false,...(a==='review-request-reject'?{reviewRequestDeclined:true}:a==='presence-observe'?{proposalPending:true}:a.startsWith('presence-select-')?{selectedSource:a.endsWith('nfc')?'nfc':'foreman',hoursChanged:true}:{})}}]};
  }
  const input=JSON.parse(args[3]);if(Array.isArray(input))return {rows:[{value:{shifts:input.map(item=>({id:item.operationId,revision:1,state:'active'}))}}]};
  return {rows:[{value:{id:entry,revision:1,state:'active'}}]};
 }}),{now:()=>1});
 const ops=bind(async req=>req.headers.get('cookie')?{state:'verified',issuer:ISSUER,subject,email:'fixture@example.test',emailConfirmed:true,isAnonymous:false,
  expiresAt:100,isActive:async()=>true}:{state:'anonymous'});
 return {calls,async req(path,body,authenticated=true,caller=url){
  const request=new Request(url+path,{method:body?'POST':'GET',headers:{origin:caller,...(authenticated?{Cookie:'fixture=yes'}:{}),...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})});
  return ops.find(path)(request);
 }};
}
test('factory administrators can chat but only foremen can manage factory schedules',async()=>{
 const f=await setup('factory_admin');
 assert.equal((await f.req(root+'context')).status,200);
 assert.equal((await f.req(root+'read',{id:entry})).status,200);
 assert.equal((await f.req(root+'message',message)).status,200);
 const schedule={operationId:uuid(9),siteId:site,recipients:[uuid(8)],payload:{localDate:'2026-12-09',startTime:'08:00',endTime:'16:00'}};
 assert.equal((await f.req(root+'schedule',schedule)).status,401);
 const range={...schedule,operationId:uuid(10),payload:{dateFrom:'2026-12-09',dateTo:'2026-12-11',startTime:'08:00',endTime:'16:00',weekdays:[3,5]}};
 const foreman=await setup('team_leader');
 const batch=await foreman.req(root+'schedule-range',range);assert.equal(batch.status,200);assert.equal((await batch.json()).shifts.length,2);
 assert.equal((await f.req('/api/team/'+other+'/schedule-range',range)).status,401);
 for(const action of ['schedule','schedule-range','update-plan','cancel'])
  assert.equal((await f.req(root+action,{})).status,401);
 for(const action of ['absence','save-template','invite-accountant'])
  assert.equal((await f.req(root+action,{})).status,401);
 assert.equal((await f.req('/api/team/'+other+'/context')).status,401);
 assert.equal((await f.req(root+'context',undefined,false)).status,401);
 assert.equal((await f.req(root+'message',message,true,'https://elsewhere.example')).status,403);
 assert.deepEqual(f.calls.map(a=>a[2]),['context','read','message']);
 assert.ok(f.calls.every(a=>a[0]===ISSUER&&a[1]===subject&&[JSON.parse(a[3])].flat().every(r=>r.organizationId===org)));
 assert.deepEqual(JSON.parse(foreman.calls.at(-1)[3]).map(x=>x.payload.localDate),['2026-12-09','2026-12-11']);
});
test('a direct factory worker needs current terms and cannot use factory chat to reach template/scheduling writes',async()=>{
 const allowed=await setup('worker',true),notAllowed=await setup('worker');
 assert.equal((await allowed.req(root+'context')).status,200);
 assert.equal((await allowed.req(root+'message',message)).status,200);
 assert.equal((await allowed.req(root+'save-template',{})).status,401);
 assert.equal((await allowed.req(root+'schedule',{})).status,401);
 assert.equal((await allowed.req(root+'schedule-range',{})).status,401);
 assert.equal((await notAllowed.req(root+'context')).status,401);
 assert.equal((await notAllowed.req(root+'message',message)).status,401);
 assert.deepEqual(notAllowed.calls,[]);
});
test('an agency worker with current terms can reach the connected cancellation handler in the exact workspace',async()=>{
 const authorized=await setup('worker',true,'agency'),unaccepted=await setup('worker',false,'agency'),notWorker=await setup('agency_admin',false,'agency');
 const action='/api/factory-timecards/'+org+'/worker-cancel',body={id:entry,revision:1,worksiteId:site,operationId:uuid(11),confirmed:true};
 const receipt=await authorized.req(action,body);
 assert.equal(receipt.status,200);assert.deepEqual(await receipt.json(),{id:entry,revision:2,cancelled:true});
 assert.deepEqual(JSON.parse(authorized.calls[0][3]),{...body,organizationId:org});
 assert.equal((await authorized.req('/api/factory-timecards/'+other+'/worker-cancel',body)).status,401);
 assert.equal((await unaccepted.req(action,body)).status,401);
 assert.equal((await notWorker.req(action,body)).status,401);
});

test('hosted foreman route reaches only the confirmed exact-site release and not admin approval',async()=>{
 const leader=await setup('team_leader'),worker=await setup('worker',true,'factory');
 const action='/api/factory-timecards/'+org+'/revoke-placement',body={id:entry,worksiteId:site,operationId:uuid(20),confirmed:true};
 const receipt=await leader.req(action,body);
 assert.equal(receipt.status,200);assert.deepEqual(await receipt.json(),{id:entry,state:'revoked'});
 assert.deepEqual(JSON.parse(leader.calls[0][3]),{...body,organizationId:org});
 assert.equal((await leader.req(action,{...body,confirmed:false})).status,400);
 assert.equal((await leader.req('/api/factory-timecards/'+other+'/revoke-placement',body)).status,401);
 assert.equal((await leader.req('/api/factory-timecards/'+org+'/approve-placement',body)).status,401);
 assert.equal((await worker.req(action,body)).status,401);
 assert.equal(leader.calls.length,1);
});

test('only the verified agency worker may request review of a completed NFC shift',async()=>{
 const authorized=await setup('worker',true,'agency'),unaccepted=await setup('worker',false,'agency'),notWorker=await setup('agency_admin',false,'agency');
 const action='/api/factory-timecards/'+org+'/worker-request-review',body={id:entry,revision:1,worksiteId:site,operationId:uuid(21),reason:'Actual end time'};
 const response=await authorized.req(action,body);
 assert.equal(response.status,200);assert.equal((await response.json()).state,'needs-review');
 assert.deepEqual(JSON.parse(authorized.calls[0][3]),{...body,organizationId:org});
 assert.equal((await unaccepted.req(action,body)).status,401);
 assert.equal((await notWorker.req(action,body)).status,401);
 assert.equal((await authorized.req('/api/factory-timecards/'+other+'/worker-request-review',body)).status,401);
});

test('the hosted dispatcher reaches authorized foreman presence and review routes',async()=>{
 const leader=await setup('team_leader'),factory=await setup('factory_admin'),worker=await setup('worker',true,'agency');
 const root='/api/factory-timecards/'+org+'/';
 const base={worksiteId:site,operationId:uuid(72)},ref={...base,id:entry,revision:1};
 const date={localDate:'2026-12-10',startTime:'06:00',endTime:'14:00',breakStatus:'not-taken',breakMinutes:0,breakTreatment:'unpaid',comment:''};
 const create={...base,...date,membershipId:uuid(8)},corr={...create,id:entry,revision:1,reason:'Correct recorded hours'};
 const operations={'presence-create':create,'review-request-correct':corr,'review-request-confirm':{...ref,confirmed:true},
  'review-request-reject':{...ref,reason:'Scan was correct'},'presence-observe':corr,'presence-select-nfc':ref,'presence-select-foreman':ref};
 for(const [action,body] of Object.entries(operations)){
  assert.equal((await leader.req(root+action,body)).status,200,action);
  assert.equal((await factory.req(root+action,body)).status,401,action);
  assert.equal((await worker.req(root+action,body)).status,401,action);
  assert.equal((await leader.req('/api/factory-timecards/'+other+'/'+action,body)).status,401,action);
 }
 assert.equal((await leader.req(root+'presence-create',{...create,foremanRecorded:true})).status,400);
 assert.deepEqual(leader.calls.map(a=>a[2]),Object.keys(operations));
 assert.ok(leader.calls.every(a=>JSON.parse(a[3]).organizationId===org));
});

test('only an agency administrator can return a timesheet through the integrated dispatcher',async()=>{
 const path='/api/factory-timecards/'+org+'/return-receipt', body={receiptId:entry,reason:'Verify the end time'};
 const agency=await setup('agency_admin',false,'agency');
 const response=await agency.req(path,body);
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,receiptId:entry,status:'returned'});
 assert.deepEqual(JSON.parse(agency.calls[0][3]),{...body,organizationId:org});
 assert.equal((await agency.req(path,body,false)).status,401);
 assert.equal((await agency.req('/api/factory-timecards/'+other+'/return-receipt',body)).status,401);
 for(const [role,kind] of [['team_leader','factory'],['factory_admin','factory'],['worker','agency']]){
  const otherRole=await setup(role,true,kind);
  assert.equal((await otherRole.req(path,body)).status,401);
  assert.deepEqual(otherRole.calls,[]);
 }
});
