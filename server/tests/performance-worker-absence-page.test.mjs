import test from 'node:test';
import assert from 'node:assert/strict';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createTeamHandler} from '../lib/team-workflow.server.mjs';
import {projectLegacyWorkerAbsencePage,validateWorkerAbsencePage} from '../lib/worker-absence-page.server.mjs';
const id=n=>'73000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),admin=id(2),worker=id(3),otherWorker=id(4),site=id(5),otherSite=id(6),foreignOrg=id(7);
const origin='https://timeax.example.test',filter={workerId:worker,siteId:null,before:null};
const actor={state:'verified',issuer:ISSUER,subject:'fixture',emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+1e6,isActive:async()=>true,workspaceRole:'agency_admin',workspaceMembershipId:admin};
const entries=Array.from({length:23},(_,i)=>({id:id(100+i),kind:'absence',outgoing:false,sender:worker,state:i===1?'cancelled':'active',siteId:i%2?site:otherSite,payload:{dateFrom:i<11?'2026-03-05':'2025-02-01',dateTo:i<11?'2026-03-05':'2025-02-01',comment:'hidden'}}));
const extra=[{...entries[0],id:id(200),sender:otherWorker},{...entries[0],id:id(201),kind:'message'},{...entries[0],id:id(202),outgoing:true}];
const full={organizationId:org,membershipId:admin,role:'agency_admin',entries:[...entries,...extra],recipients:[{id:worker,role:'worker',organizationId:org}],sites:[{id:site,name:'Site'}]};
const req=(body=filter)=>new Request(origin+'/api/team/'+org+'/worker-absence-page',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
test('bounded wire history: full old authorized rows page 10/10/3, exact worker+site, no payload/comments, scope and cursor guarded',async()=>{
 const calls=[];const handler=createTeamHandler({origin,resolveSession:async()=>actor,store:{invoke:async(_actor,action,b)=>{calls.push(action);assert.equal(b.organizationId,org);return projectLegacyWorkerAbsencePage(full,org,actor,{workerId:b.workerId,siteId:b.siteId,before:b.before})}}});
 const r0=await handler(req());assert.equal(r0.status,200);const p0=await r0.json();
 const p1=await (await handler(req({...filter,before:p0.next}))).json(),p2=await (await handler(req({...filter,before:p1.next}))).json();
 assert.deepEqual([p0,p1,p2].map(p=>p.items.length),[10,10,3]);assert.equal(p2.next,null);
 assert.deepEqual([p0,p1,p2].flatMap(p=>p.items.map(r=>r.id)),entries.map(r=>r.id));assert.equal(p0.items[1].state,'cancelled');
 assert.equal(JSON.stringify(p0).includes('hidden'),false);assert.equal(JSON.stringify(p0).includes('payload'),false);
 const scoped=await (await handler(req({...filter,siteId:site}))).json();assert.ok(scoped.items.every(r=>r.siteId===site));
 for(const b of [{...filter,organizationId:foreignOrg},{...filter,before:{id:id(9),dateFrom:'2026-02-31',dateTo:'2026-03-05'}},{...filter,siteId:'fake'}])assert.equal((await handler(req(b))).status,400);
 assert.deepEqual(calls,['worker-absence-page','worker-absence-page','worker-absence-page','worker-absence-page']);
});
test('role / session and output gates reject cross-cabinet and stale/forged scope',async()=>{
 for(const a of [{...actor,workspaceRole:'worker'},{...actor,workspaceRole:'team_leader'},{...actor,workspaceRole:'accountant'},{...actor,workspaceRole:'factory_admin'},{...actor,workspaceMembershipId:undefined}]){
  const h=createTeamHandler({origin,resolveSession:async()=>a,store:{invoke:async()=>assert.fail('wrong role reaches store')}});
  assert.equal((await h(req())).status,403);
 }
 const h=createTeamHandler({origin,resolveSession:async()=>({...actor,isActive:async()=>false}),store:{invoke:async()=>assert.fail('revoked reaches store')}});
 assert.equal((await h(req())).status,401);
 const p=projectLegacyWorkerAbsencePage(full,org,actor,filter);
 for(const v of [{...p,organizationId:foreignOrg},{...p,membershipId:otherWorker},{...p,workerId:otherWorker},{...p,items:[...p.items,p.items[0]]},{...p,items:[...p.items].reverse()},{...p,next:{...p.next,id:id(999)}}]){
  const h=createTeamHandler({origin,resolveSession:async()=>actor,store:{invoke:async()=>v}});assert.equal((await h(req())).status,503);
 }
 assert.equal(validateWorkerAbsencePage(p,org,actor,{...filter,before:p.next}),undefined);
});
test('exact old RPC compatibility; unrelated denial is never retried, other-org worker not projected from old context',async()=>{
 const calls=[];const h=createTeamHandler({origin,resolveSession:async()=>actor,store:{invoke:async(_s,a)=>{
  calls.push(a);if(a==='worker-absence-page')throw Object.assign(Error('Operation required'),{code:'22023'});return full;
 }}});
 const r=await h(req());assert.equal(r.status,200);assert.equal((await r.json()).items.length,10);
 assert.deepEqual(calls,['worker-absence-page','context']);
 const foreign=projectLegacyWorkerAbsencePage({...full,entries:[...entries,{...entries[0],sender:otherWorker}],recipients:[...full.recipients,{id:otherWorker,role:'worker',organizationId:foreignOrg}]},org,actor,{...filter,workerId:otherWorker});
 assert.equal(foreign.items.length,0);
 const d=createTeamHandler({origin,resolveSession:async()=>actor,store:{invoke:async(_s,a)=>{assert.equal(a,'worker-absence-page');throw Object.assign(Error('own membership required'),{code:'42501'})}}});
 assert.equal((await d(req())).status,403);
});
test('mounted route reaches Team lane only for exact agency administrator; other cabinet roles denied before RPC',async()=>{
 const {assembleAgencyOperations}=await import('../lib/agency-operations.mjs');
 for(const [role,kind,status] of [['agency_admin','agency',200],['worker','agency',401],['accountant','agency',401],['team_leader','factory',401],['factory_admin','factory',401],['worker','factory',401]]){
  const calls=[];
  const cfg={origin,selfService:true,workspaceReadPassword:'w'.repeat(43),agencyOperations:{team:{password:'t'.repeat(43),hashes:{'timeax_api.team_workflow(text,text,text,jsonb,jsonb)':'a'.repeat(64)},inviteKey:'i'.repeat(43)}}};
  const bind=await assembleAgencyOperations(cfg,({role:dbRole})=>({async preflight(){},async query(_sql,args){
   calls.push([dbRole,args[2]]);const b=JSON.parse(args[3]);return {rows:[{value:projectLegacyWorkerAbsencePage(full,org,actor,{workerId:b.workerId,siteId:b.siteId,before:b.before})}]};
  }}),{sharedWorkspaceStore:{async get(_s,organization){return organization===org?{organization:{kind},membership:{id:admin,role},worksites:[]}:undefined;}}});
  const operations=bind(async()=>({...actor,workspaceRole:undefined,workspaceMembershipId:undefined}));
  const dispatch=request=>operations.find(new URL(request.url).pathname)(request);
  assert.equal((await dispatch(req())).status,status,role+'/'+kind);
  assert.deepEqual(calls,status===200?[['timeax_team_login','worker-absence-page']]:[]);
  const wrong=new Request(origin+'/api/team/'+foreignOrg+'/worker-absence-page',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(filter)});
  assert.equal((await dispatch(wrong)).status,401);assert.equal(calls.length,status===200?1:0);
 }
});
