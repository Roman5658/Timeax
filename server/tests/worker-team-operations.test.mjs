import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assembleAgencyOperations} from '../lib/agency-operations.mjs';
import {INTEGRATED_LANES} from '../lib/integrated.contract.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {WORKER_TERMS_ROLE,WORKER_TERMS_VERSION,WORKER_TERMS_SHA256} from '../lib/worker-terms.mjs';

const origin='https://timeax.pl',org='12345678-1234-4123-8123-123456789012',foreign='12345678-1234-4123-8123-123456789013';
const member='22345678-1234-4123-8123-123456789012',id='32345678-1234-4123-8123-123456789012';
const site='42345678-1234-4123-8123-123456789012',op='52345678-1234-4123-8123-123456789012';
const subject='62345678-1234-4123-8123-123456789012',email='worker@example.test';
const root='/api/team/'+org+'/';
const absence={operationId:op,siteId:site,recipients:[id],payload:{dateFrom:'2026-11-27',dateTo:'2026-11-27'}};
const template={operationId:op,id:null,revision:null,name:'Morning',data:{startTime:'06:00',endTime:'14:00',breakMinutes:15,breakTreatment:'unpaid'}};
function req(path,body,from=origin){return new Request(origin+path,{method:body?'POST':'GET',headers:{origin:from,cookie:'identity=fixture',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}
async function setup({accepted=true,role='worker',kind='agency',misproject=false,manualEntry=true,worksites=[{id:site,name:'Site'}],enrollmentRoles=[role],termsPreflight,termsQuery,lanePreflight,laneQuery}={}){
 const calls=[];
 const configs=Object.fromEntries(INTEGRATED_LANES.filter(l=>['worker','timecards','factoryTimecards','account','names','payroll'].includes(l.id)).map((v,i)=>[v.id,{
  password:String(i).repeat(43),hashes:Object.fromEntries(v.functions.map(fn=>[fn.signature,'a'.repeat(64)]))
 }]));
 const config={origin,selfService:true,workspaceReadPassword:'w'.repeat(43),agencyOperations:{...configs,
  team:{password:'t'.repeat(43),hashes:{'timeax_api.team_workflow(text,text,text,jsonb,jsonb)':'a'.repeat(64)},inviteKey:'i'.repeat(43)},
  inbox:{password:'v'.repeat(43),hashes:{'timeax_api.inbox(text,text,text,jsonb)':'a'.repeat(64)}},
  workerTerms:{password:'z'.repeat(43),sha:'a'.repeat(64)}}};
 const bind=await assembleAgencyOperations(config,({role:dbRole})=>({async preflight(options){if(dbRole===WORKER_TERMS_ROLE)await termsPreflight?.();await lanePreflight?.(dbRole,options)},async query(sql,args){
  await laneQuery?.(dbRole,args);
  if(dbRole==='timeax_workspace_read_login')return {rows:args[2]===org?[{membership_id:member,organization_id:org,organization_kind:kind,role,worksites}]:[]};
  if(dbRole===WORKER_TERMS_ROLE){await termsQuery?.(args);return {rows:[{value:{accepted,version:WORKER_TERMS_VERSION,documentSha256:WORKER_TERMS_SHA256,acceptedAt:accepted?'2026-11-27T12:00:00Z':null}}]}}
  if(sql.startsWith('SELECT timeax_api.worker_enrollment_context('))
   return {rows:[{value:{memberships:enrollmentRoles.map(role=>({role})),applications:[]}}]};
  const action=args[2],input=JSON.parse(args[3]);calls.push({dbRole,actor:args.slice(0,2),action,input});
  if(dbRole==='timeax_inbox_login')return {rows:[{value:action==='context'?{membershipId:member,states:{},joins:[],requests:[],backdated:[]}:{state:input.state}}]};
  if(dbRole==='timeax_timecards_login'&&['context','context-live'].includes(action))return {rows:[{value:{organizationId:org,membershipId:member,role,worksites:[{id:site,manualEntry}]}}]};
  if(dbRole==='timeax_timecards_login'&&action==='create')return {rows:[{value:{id,revision:1,saved:true}}]};
  if(dbRole==='timeax_factory_timecards_login'&&action==='context')return {rows:[{value:{organizationId:org,membershipId:member,role,sites:[],agencies:[],workers:[],assignments:[],placements:[],shifts:[],archive:[]}}]};
  if(dbRole==='timeax_factory_timecards_login'&&action==='create')return {rows:[{value:{id,revision:1,state:'needs-review'}}]};
  if(dbRole==='timeax_member_names_login')return {rows:[{value:{organizationId:org,canEdit:false,workers:[{organizationId:org,membershipId:misproject?foreign:member}]}}]};
  if(dbRole==='timeax_payroll_login'){
   const publication={id,document:{source:{agencyId:org,workerKey:misproject?foreign:member}}};
   return {rows:[{value:action==='read'?publication:{organizationId:org,membershipId:member,role,settings:null,
    workers:[],accountants:[],groups:[],rates:[],groupAssignments:[],sources:[],drafts:[],published:[publication],workerPublicationPage:{next:null}}}]};
  }
  if(dbRole==='timeax_team_login'){
   if(action==='home')return {rows:[{value:{organizationId:org,membershipId:member,role,scopeMonth:input.month,badge:{organizationId:org,membershipId:member,role,unread:1,keys:['team-message-'+id]},sites:[],entries:[],templates:[],agencySchedule:[]}}]};
   if(action==='badge')return {rows:[{value:{organizationId:org,membershipId:member,role,unread:1,keys:['team-message-'+id]}}]};
   if(action==='set-absence-routing')return {rows:[{value:{mode:input.mode}}]};
   if(action==='context')return {rows:[{value:{organizationId:org,membershipId:member,role,sites:[],recipients:[],entries:[],unread:1,templates:[],invitations:[]}}]};
   if(action==='read'){
    if(input.id!==id)throw Object.assign(Error('not your delivery'),{code:'42501'});
    return {rows:[{value:{read:true}}]};
   }
   if(action==='delete-template')return {rows:[{value:{deleted:true}}]};
   if(action==='save-template')return {rows:[{value:{id,revision:1}}]};
   if(action==='absence'&&input.siteId!==site)throw Object.assign(Error('not your site'),{code:'42501'});
  }
  return {rows:[{value:{organizationId:org,id,revision:1,state:action==='cancel'?'cancelled':'active'}}]};
 }}),{now:()=>1});
 const ops=bind(async()=>({state:'verified',issuer:ISSUER,subject,email,emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true}));
 return {calls,ops,dispatch:async(path,body,from)=>ops.find(path)(req(path,body,from))};
}
test('worker terms recover in the same process after both startup probes timed out',async()=>{
 let probes=0,available=false;
 const operations=[];
 const terms='/api/worker-enrollment/terms';
 const {dispatch,ops}=await setup({termsPreflight:async()=>{probes++;throw Error('Query read timeout')},termsQuery:async args=>{
  operations.push(args[0]);if(!available)throw Error('Query read timeout');
 }});
 assert.equal(probes,2);
 assert.ok(ops.enabled.includes('workerTerms'));
 assert.equal((await dispatch(terms)).status,503);
 available=true;
 const response=await dispatch(terms);
 assert.equal(response.status,200);assert.equal((await response.json()).accepted,true);
 assert.deepEqual(operations,['status','status']);
});
test('worker entry and stored terms recover after Supavisor temporarily blocked authentication at startup',async()=>{
 const authTimeout=()=>Object.assign(Error('(EAUTHQUERY) auth_query secret check timed out'),{code:'XX000'});
 const circuitOpen=()=>Object.assign(Error('(ECIRCUITBREAKER) failed to retrieve database credentials after multiple attempts, new connections are temporarily blocked'),{code:'XX000'});
 const probes=new Map();
 let restored=false;
 const {dispatch,ops}=await setup({
  lanePreflight:async role=>{
   if(!['timeax_worker_enrollment_login',WORKER_TERMS_ROLE].includes(role))return;
   const n=(probes.get(role)??0)+1; probes.set(role,n);
   throw (n===1?authTimeout():circuitOpen());
  },
  laneQuery:async role=>{
   if(!restored&&['timeax_worker_enrollment_login',WORKER_TERMS_ROLE].includes(role))throw circuitOpen();
  },
 });
 assert.equal(probes.get('timeax_worker_enrollment_login'),2);
 assert.equal(probes.get(WORKER_TERMS_ROLE),2);
 assert.ok(ops.enabled.includes('workerTerms'));
 assert.equal((await dispatch('/api/worker-enrollment/terms')).status,503);
 restored=true;
 assert.equal((await (await dispatch('/api/worker-enrollment/terms')).json()).accepted,true);
 assert.equal(await ops.workerPassword({issuer:ISSUER,subject}),true);
});
test('wrong password or unclassified internal failure does not enable worker entry',async()=>{
 for(const error of [Object.assign(Error('authentication failed'),{code:'28P01'}),Object.assign(Error('internal error'),{code:'XX000'})]){
  const {ops}=await setup({lanePreflight:async role=>{if(role==='timeax_worker_enrollment_login')throw error}});
  assert.equal(ops.enabled.includes('worker'),false);
  assert.equal(ops.enabled.includes('workerTerms'),false);
  assert.equal(ops.workerPassword,undefined);
 }
});
test('worker account, terms and timekeeping are attested before office lanes; only the latter discard warm preflight sessions',async()=>{
 const critical=new Set(['timeax_worker_enrollment_login','timeax_account_login','timeax_timecards_login','timeax_factory_timecards_login',WORKER_TERMS_ROLE]);
 const offices=new Set(['timeax_member_names_login','timeax_payroll_login','timeax_inbox_login','timeax_team_login']);
 const seen=[],fin=new Set();
 let coreInFlight=0,officeInFlight=0,corePeak=0,officePeak=0;
 const {ops}=await setup({lanePreflight:async(role,options)=>{
  seen.push(role);
  if(offices.has(role)){
   assert.equal(fin.size,critical.size);
   assert.equal(options?.discard,true);
   officePeak=Math.max(officePeak,++officeInFlight);
   await new Promise(setImmediate);officeInFlight--;
  }else if(critical.has(role)){
   assert.notEqual(options?.discard,true);
   corePeak=Math.max(corePeak,++coreInFlight);
   await new Promise(setImmediate);coreInFlight--;fin.add(role);
  }
 }});
 assert.ok(ops.enabled.includes('workerTerms'));
 assert.ok(ops.enabled.includes('payroll'));
 assert.equal(seen.length,critical.size+offices.size);
 assert.equal(corePeak,3);
 assert.equal(officePeak,3);
});
const repairLanes={
 inbox:'timeax_inbox_login',timecards:'timeax_timecards_login',factoryTimecards:'timeax_factory_timecards_login',
};
const repairPaths={inbox:'/api/inbox/'+org+'/context',timecards:'/api/timecards/'+org+'/context-live',
 factoryTimecards:'/api/factory-timecards/'+org+'/context'};
test('configured inbox and both hours routes recover without a restart after startup contention',async()=>{
 const probes=new Map(),accessAttempts=[];
 const transient=()=>Object.assign(Error('Database busy'),{code:'53300'});
 let available=false;
 const {dispatch,ops,calls}=await setup({
  lanePreflight:async role=>{if(Object.values(repairLanes).includes(role)){probes.set(role,(probes.get(role)??0)+1);throw transient()}},
  laneQuery:async(role,args)=>{if(Object.values(repairLanes).includes(role)){accessAttempts.push([role,args[2]]);if(!available)throw transient()}},
 });
 assert.deepEqual(Object.fromEntries(probes),Object.fromEntries(Object.values(repairLanes).map(role=>[role,2])));
 for(const name of Object.keys(repairLanes)){
  assert.ok(ops.enabled.includes(name),name);
  assert.equal((await dispatch(repairPaths[name])).status,503,name);
 }
 assert.equal(calls.length,0);
 available=true;
 for(const name of Object.keys(repairLanes))assert.equal((await dispatch(repairPaths[name])).status,200,name);
 const path='/api/inbox/'+org+'/set';
 for(const state of ['archived','active','deleted']){
  const response=await dispatch(path,{id,kind:'team-notice',state});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{state});
 }
 assert.equal((await dispatch(path.replace(org,foreign),{id,kind:'team-notice',state:'deleted'})).status,401);
 assert.equal((await dispatch(path,{id,kind:'team-notice',state:'deleted'},'https://example.test')).status,403);
 assert.deepEqual(accessAttempts.filter(([,a])=>a==='set'),Array.from({length:3},()=>[repairLanes.inbox,'set']));
});
test('inbox and hours still stay closed after permanent startup attestation failures',async()=>{
 const {ops}=await setup({lanePreflight:async role=>{
  if(Object.values(repairLanes).includes(role))throw Error('RPC fingerprint preflight denied');
 }});
 for(const name of Object.keys(repairLanes)){
  assert.equal(ops.enabled.includes(name),false,name);
  assert.equal(ops.find(repairPaths[name]),undefined,name);
 }
});
test('a permanent worker terms boot attestation failure still fails closed',async()=>{
 const terms='/api/worker-enrollment/terms';
 let ran=false;
 const {dispatch,ops}=await setup({termsPreflight:async()=>{throw Error('RPC fingerprint preflight denied')},termsQuery:async()=>{ran=true}});
 assert.equal(ops.enabled.includes('workerTerms'),false);
 assert.deepEqual(await (await dispatch(terms)).json(),{error:'worker-terms-unavailable'});
 assert.equal(ran,false);
});
test('only current worker memberships with accepted terms qualify for durable signup-session promotion',async()=>{
 const actor={issuer:ISSUER,subject};
 assert.equal(await (await setup({worksites:[]})).ops.workerSession(actor),true);
 for(const options of [{enrollmentRoles:[]},{accepted:false},{role:'agency_admin'},{enrollmentRoles:['worker','agency_admin']}]){
  assert.equal(await (await setup(options)).ops.workerSession(actor),false);
 }
});
test('canonical worker team routes read own, persist valid actions, and validate date/identity boundaries',async()=>{
 const {calls,dispatch}=await setup();
 const result=await dispatch(root+'context');
 assert.equal(result.status,200);assert.equal((await result.json()).unread,1);
 assert.equal((await dispatch(root+'read',{id})).status,200);
 assert.equal((await dispatch(root+'read',{id:foreign})).status,403);
 assert.equal((await dispatch(root+'absence',absence)).status,200);
 assert.equal((await dispatch(root+'absence',{...absence,recipients:[id,id]})).status,400);
 assert.equal((await dispatch(root+'absence',{...absence,recipients:[]})).status,400);
 assert.equal((await dispatch(root+'absence',{...absence,recipients:undefined})).status,400);
 assert.equal((await dispatch(root+'absence',{...absence,siteId:foreign})).status,403);
 assert.equal((await dispatch(root+'absence',{...absence,payload:{dateFrom:'2026-02-30',dateTo:'2026-02-30'}})).status,400);
 assert.equal((await dispatch(root+'absence',{...absence,payload:{dateFrom:'2026-11-27',dateTo:'2026-10-27'}})).status,400);
 assert.equal((await dispatch(root+'save-template',template)).status,200);
 assert.equal((await dispatch(root+'delete-template',{operationId:op,id,revision:1})).status,200);
 assert.equal((await dispatch(root+'update-plan',{operationId:op,id,revision:1,payload:absence.payload})).status,200);
 assert.equal((await dispatch(root+'cancel',{operationId:op,id,revision:1})).status,200);
 assert.equal((await dispatch(root+'invite-accountant',{operationId:op,email})).status,401);
 assert.equal((await dispatch(root+'message',{},'https://other.example')).status,403);
 assert.equal((await dispatch('/api/team/'+foreign+'/context')).status,401);
 assert.ok(calls.every(x=>x.input.organizationId===org&&x.actor[0]===ISSUER&&x.actor[1]===subject));
});
test('worker terms and role-specific Team routes are required before invoking Team RPC',async()=>{
 const worker=await setup({accepted:false});
 assert.equal((await worker.dispatch(root+'context')).status,401);
 assert.equal((await worker.dispatch(root+'save-template',template)).status,401);
 assert.deepEqual(worker.calls,[]);
 const agency=await setup({role:'agency_admin'});
 assert.equal((await agency.dispatch(root+'context')).status,200);
 assert.equal((await agency.dispatch(root+'absence',absence)).status,401);
 assert.equal((await worker.dispatch(root+'set-absence-routing',{mode:'leader'})).status,401);
 assert.equal((await agency.dispatch(root+'set-absence-routing',{mode:'all'})).status,400);
 assert.equal((await agency.dispatch(root+'set-absence-routing',{mode:'agency'})).status,200);
 assert.equal((await agency.dispatch(root+'cancel',{operationId:op,id,revision:1})).status,200);
 assert.deepEqual(agency.calls.map(x=>x.action),['context','set-absence-routing','cancel']);
});

test('the approved worker read paths never disclose a misprojected label, payslip or draft',async()=>{
 const good=await setup(),bad=await setup({misproject:true});
 const name='/api/member-names/'+org+'/',pay='/api/payslips/'+org+'/';
 for(const path of [name+'context',pay+'context',pay+'read/'+id]){
  assert.equal((await good.dispatch(path)).status,200);
  const denied=await bad.dispatch(path);
  assert.equal(denied.status,503);assert.deepEqual(await denied.json(),{error:'unavailable'});
 }
 for(const path of [name+'set',pay+'issue'])assert.equal((await good.dispatch(path,{})).status,401);
 assert.equal((await good.dispatch('/api/member-names/'+foreign+'/context')).status,401);
 assert.equal((await good.dispatch('/api/payslips/'+foreign+'/read/'+id)).status,401);
});
test('worker entry is limited to the session scope and cannot claim another site or membership',async()=>{
 const worker=await setup(),agency=await setup({role:'agency_admin'});
 const route='/api/factory-timecards/'+org+'/';
 const draft={operationId:op,localDate:'2026-11-27',startTime:'06:00',endTime:'14:00',
  breakStatus:'not-taken',breakMinutes:0,breakTreatment:'unpaid',comment:''};
 const r=await worker.dispatch(route+'create',draft);assert.equal(r.status,200);assert.deepEqual(await r.json(),{id,revision:1,saved:true});
 assert.equal((await worker.dispatch(route+'create',{...draft,membershipId:foreign})).status,403);
 assert.equal((await worker.dispatch(route+'create',{...draft,worksiteId:foreign})).status,409);
 assert.equal((await worker.dispatch(route+'propose-placement',{})).status,401);
 assert.equal((await worker.dispatch(route+'correct',draft)).status,400);
 assert.equal((await agency.dispatch(route+'create',draft)).status,401);
 const internal='/api/timecards/'+org+'/create';
 assert.equal((await worker.dispatch(internal,draft)).status,200);
 assert.equal((await worker.dispatch(internal,{...draft,worksiteId:foreign})).status,409);
 assert.equal((await worker.dispatch(internal,{...draft,breakStatus:'not-reported',breakMinutes:15})).status,400);
 for(const worksites of [[],[{id:site,name:'Site'},{id:foreign,name:'Other'}]]){
  const blocked=await setup({worksites});assert.equal((await blocked.dispatch(route+'create',draft)).status,409);
  assert.equal((await blocked.dispatch(internal,draft)).status,409);assert.deepEqual(blocked.calls,[]);
 }
 assert.deepEqual(worker.calls.map(x=>[x.action,x.input.membershipId,x.input.worksiteId]),[['create',member,site],['context',undefined,undefined],['create',undefined,site]]);
 const oldDatabase=await setup({manualEntry:false});
 assert.equal((await oldDatabase.dispatch(internal,draft)).status,403);
 assert.deepEqual(oldDatabase.calls.map(x=>x.action),['context']);
 assert.deepEqual(agency.calls,[]);
});

test('the three worker break choices retain their meaning and calculate paid minutes on the server',async()=>{
 const worker=await setup();const route='/api/timecards/'+org+'/create';
 const base={operationId:op,localDate:'2026-11-26',startTime:'06:00',endTime:'14:00',comment:''};
 for(const data of [
  {breakStatus:'not-reported',breakMinutes:0,breakTreatment:'unpaid'},
  {breakStatus:'taken',breakMinutes:30,breakTreatment:'unpaid'},
  {breakStatus:'taken',breakMinutes:0,breakTreatment:'paid'},
 ])assert.equal((await worker.dispatch(route,{...base,...data})).status,200);
 assert.deepEqual(worker.calls.filter(x=>x.action==='create').map(({input:{data}})=>[data.breakStatus,data.breakTreatment,data.paidMinutes]),
  [['not-reported','unpaid',480],['taken','unpaid',450],['taken','paid',480]]);
});

test('the hosted production workspace only mounts known role-specific operations',async()=>{
 const manager=await setup({role:'factory_admin',kind:'factory'}),leader=await setup({role:'team_leader',kind:'factory'});
 const hours='/api/factory-timecards/'+org+'/';
 assert.equal((await manager.dispatch(hours+'context')).status,200);
 assert.equal((await manager.dispatch(hours+'approve-placement',{worksiteId:site,id,operationId:op,confirmed:true})).status,200);
 assert.equal((await manager.dispatch(hours+'send',{})).status,401);
 assert.equal((await manager.dispatch(root+'context')).status,200);
 const plan={operationId:op,siteId:site,recipients:[member],payload:{localDate:'2099-12-10',startTime:'06:00',endTime:'14:00'}};
 // Production policy reserves scheduling to the verified team leader.
 assert.equal((await manager.dispatch(root+'schedule',plan)).status,401);
 assert.equal((await manager.dispatch(root+'update-plan',{operationId:op,id,revision:1,payload:plan.payload})).status,401);
 assert.equal((await manager.dispatch(root+'cancel',{operationId:op,id,revision:1})).status,401);
 assert.equal((await leader.dispatch(root+'schedule',{})).status,400);
 assert.equal((await leader.dispatch(root+'schedule',plan)).status,200);
 assert.equal((await leader.dispatch(root+'update-plan',{operationId:op,id,revision:1,payload:plan.payload})).status,200);
 assert.equal((await leader.dispatch(root+'cancel',{operationId:op,id,revision:1})).status,200);
 assert.equal((await leader.dispatch('/api/team/'+foreign+'/schedule',plan)).status,401);
 const factoryWorker=await setup({role:'worker',kind:'factory'});
 assert.equal((await factoryWorker.dispatch(root+'schedule',plan)).status,401);
 assert.equal((await factoryWorker.dispatch(root+'absence',{operationId:op,siteId:site,recipients:[member],payload:{dateFrom:'2026-12-20',dateTo:'2026-12-21'}})).status,200);
 // Cancellation can reach Team, where the database only permits the exact sender's own entry.
 assert.equal((await factoryWorker.dispatch(root+'cancel',{operationId:op,id,revision:1})).status,200);
 assert.equal((await manager.dispatch(root+'invite-accountant',{})).status,401);
 assert.equal((await leader.dispatch(hours+'context')).status,200);
 assert.equal((await leader.dispatch(hours+'set-mode',{worksiteId:site,operationId:op,revision:0,mode:'attendance'})).status,200);
 assert.equal((await leader.dispatch(hours+'approve-placement',{})).status,401);
 assert.equal((await leader.dispatch(root+'context')).status,200);
 assert.equal((await leader.dispatch('/api/payslips/'+org+'/context')).status,401);
});

test('compact Team badge follows existing role and worker terms scope before invoking the RPC',async()=>{
 for(const [role,kind,accepted,expected] of [
  ['agency_admin','agency',true,200],['worker','agency',true,200],['worker','agency',false,401],
  ['factory_admin','factory',true,200],['team_leader','factory',true,200],['worker','factory',true,200],['worker','factory',false,401],
  ['accountant','agency',true,401],['factory_admin','agency',true,503],['agency_admin','factory',true,503],
 ]){
  const {dispatch,calls}=await setup({role,kind,accepted});
  const response=await dispatch(root+'badge');
  assert.equal(response.status,expected,role+'/'+kind+'/'+accepted);
  const hits=calls.filter(c=>c.dbRole==='timeax_team_login'&&c.action==='badge');
  assert.equal(hits.length,expected===200?1:0);
  if(expected===200)assert.deepEqual(await response.json(),{organizationId:org,membershipId:member,role,unread:1,keys:['team-message-'+id]});
 }
 const {dispatch,calls}=await setup();
 assert.equal((await dispatch('/api/team/'+foreign+'/badge')).status,401);
 assert.equal(calls.filter(c=>c.action==='badge').length,0);
});

test('home projection uses existing authenticated cabinet and worker terms scope before invoking Team',async()=>{
 for(const [role,kind,accepted,expected] of [
  ['agency_admin','agency',true,200],['worker','agency',true,200],['worker','agency',false,401],
  ['factory_admin','factory',true,401],['team_leader','factory',true,401],['worker','factory',true,200],['worker','factory',false,401],['accountant','agency',true,401],
 ]){
  const {ops,calls}=await setup({role,kind,accepted});
  const response=await ops.find(root+'home')(req(root+'home?month=2026-12'));
  assert.equal(response.status,expected,role+'/'+kind+'/'+accepted);
  const hits=calls.filter(c=>c.dbRole==='timeax_team_login'&&c.action==='home');
  assert.equal(hits.length,expected===200?1:0);
  if(expected===200){assert.deepEqual(hits[0].input,{organizationId:org,month:'2026-12'});assert.equal((await response.json()).badge.unread,1);}
 }
 const {ops,calls}=await setup();assert.equal((await ops.find('/api/team/'+foreign+'/home')(req('/api/team/'+foreign+'/home?month=2026-12'))).status,401);assert.equal(calls.filter(c=>c.action==='home').length,0);
});
