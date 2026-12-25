import test from 'node:test';
import assert from 'node:assert/strict';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';
import {workerNoticesResult} from '../lib/factory-worker-notices.server.mjs';
import {pendingFactoryWorkerNotices,validWorkerNoticeContext} from '../../src/hosted/factory-worker-notice-domain.ts';
const id=n=>'73000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),member=id(2),other=id(3),origin='https://timeax.example.test',url=origin+'/api/factory-timecards/'+org+'/context';
const session={state:'verified',issuer:ISSUER,subject:'fixture',emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+1e6,isActive:async()=>true,workspaceRole:'worker',workspaceMembershipId:member};
const shift=(n,extra={})=>({id:id(n+10),membership_id:member,agency_id:org,state:'needs-confirmation',sent:false,revision:1,needsConfirmationAt:'2026-12-01T10:00:00Z',data:{localDate:'2026-10-10',startTime:'06:00',endTime:'14:00',private:'excluded'},...extra});
const full={organizationId:org,membershipId:member,role:'worker',scopeMonth:null,archiveOmitted:false,shifts:[shift(1),shift(2,{sent:true}),shift(3,{state:'ready'}),shift(4,{agency_id:other}),shift(5,{membership_id:other})],presenceNotices:[{id:id(6),day:'2026-10-10',action:'review-request-reject',at:'2026-12-01T10:00:00Z',reason:'Fixture reason',tentative:false}],sites:[{secret:'excluded'}]};
test('old full context and compact route produce exact same visible notices, including overdue and review history',()=>{
 const projected=workerNoticesResult(full,org,member);
 assert.equal(validWorkerNoticeContext(projected,org,member),true);
 assert.equal(projected.shifts.length,1);assert.equal(projected.shifts[0].data.localDate,'2026-10-10');assert.equal(projected.shifts[0].data.private,undefined);assert.equal(projected.sites,undefined);
 const titles={new:'new',corrected:'corrected',language:'en'};
 assert.deepEqual(pendingFactoryWorkerNotices(full,org,member,titles),pendingFactoryWorkerNotices(projected,org,member,titles));
 assert.deepEqual(workerNoticesResult(projected,org,member),projected);
 assert.equal(workerNoticesResult({...full,scopeMonth:'2026-12'},org,member),undefined);
 assert.equal(workerNoticesResult({...projected,shifts:[shift(10,{membership_id:other})]},org,member),undefined);
});
test('worker-only notice query is read-only, scoped, legacy-compatible and fails closed on revoked session',async()=>{
 const calls=[];const handler=createFactoryTimecardsHandler({origin,resolveSession:async()=>session,store:{invoke:async(_actor,action,input)=>{calls.push([action,input]);return full}}});
 const response=await handler(new Request(url+'?workerNotices=1'));assert.equal(response.status,200);assert.deepEqual(await response.json(),JSON.parse(JSON.stringify(workerNoticesResult(full,org,member))));
 assert.deepEqual(calls,[['context',{organizationId:org,workerNotices:true}]]);
 for(const suffix of ['?workerNotices=0','?workerNotices=1&month=2026-12','?workerNotices=1&workerNotices=1'])assert.equal((await handler(new Request(url+suffix))).status,400);
 assert.equal(calls.length,1);
 for(const role of ['agency_admin','team_leader','factory_admin','accountant']){
  const denied=createFactoryTimecardsHandler({origin,resolveSession:async()=>({...session,workspaceRole:role}),store:{invoke:async()=>assert.fail('wrong role must not query')}});
  assert.equal((await denied(new Request(url+'?workerNotices=1'))).status,403);
 }
 const wrong=createFactoryTimecardsHandler({origin,resolveSession:async()=>session,store:{invoke:async()=>({...full,organizationId:other})}});assert.equal((await wrong(new Request(url+'?workerNotices=1'))).status,503);
 let checks=0;const revoked=createFactoryTimecardsHandler({origin,resolveSession:async()=>({...session,isActive:async()=>++checks===1}),store:{invoke:async()=>full}});assert.equal((await revoked(new Request(url+'?workerNotices=1'))).status,401);
});

test('factory-owned workers cannot query the agency worker notice lane',async()=>{
 const handler=createFactoryTimecardsHandler({origin,resolveSession:async()=>({...session,workspaceOrganizationKind:'factory'}),store:{invoke:async()=>assert.fail('wrong organization kind must not query')}});
 assert.equal((await handler(new Request(url+'?workerNotices=1'))).status,403);
});
