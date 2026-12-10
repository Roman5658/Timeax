import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createFactoryTimecardsHandler,createFactoryTimecardsStore} from '../lib/factory-timecards.server.mjs';
import {factoryReceiptHistoryResult} from '../lib/factory-receipt-history.server.mjs';

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1), otherOrg=id(2), factory=id(3), site=id(4), foreman=id(5), actor=id(6), worker=id(7), foremanIdentity=id(8), shift=id(9), otherForeman=id(10);
const origin='https://timeax.example.test',url=origin+'/api/factory-timecards/'+org+'/return-receipt';
const verified={state:'verified',issuer:ISSUER,subject:'fixture',emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+60000,isActive:async()=>true};
const req=(body,from=origin)=>new Request(url,{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)});
test('agency return endpoint accepts only verified scoped action and a validated reason',async()=>{
 const receiptId=id(20);
 const route=(session,invoke)=>createFactoryTimecardsHandler({origin,resolveSession:async()=>session,store:{invoke}});
 const denied=()=>assert.fail('invalid request reached the DB lane');
 const allowed=route({...verified,workspaceRole:'agency_admin'},async(session,action,body)=>{
  assert.deepEqual(session,{issuer:ISSUER,subject:'fixture'});
  assert.equal(action,'return-receipt');
  assert.deepEqual(body,{receiptId,reason:'Check the missing break',organizationId:org});
  return {ok:true,receiptId,status:'returned',private:'masked'};
 });
 const result=await allowed(req({receiptId,reason:' Check the missing break '}));assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{ok:true,receiptId,status:'returned'});
 assert.equal((await route(verified,denied)(req({receiptId,reason:' '}))).status,400);
 assert.equal((await route(verified,denied)(req({receiptId,reason:'x'.repeat(501)}))).status,400);
 assert.equal((await route(verified,denied)(req({receiptId,reason:'A\u202eB'}))).status,400);
 assert.equal((await route(verified,denied)(req({receiptId,reason:'Required',organizationId:otherOrg}))).status,400);
 assert.equal((await route({...verified,workspaceRole:'team_leader'},denied)(req({receiptId,reason:'Required'}))).status,403);
 assert.equal((await route(verified,denied)(req({receiptId,reason:'Required'},'https://cross.example.test'))).status,403);
 assert.equal((await route(verified,async()=>({ok:true,receiptId:id(21),status:'returned'}))(req({receiptId,reason:'Required'}))).status,503);
 assert.equal((await route(verified,async()=>{throw Object.assign(Error('Month already issued'),{code:'23505'})})(req({receiptId,reason:'Required'}))).status,409);
});
test('receipt history projects return reason only for verified scoped returned records',()=>{
 const createdAt='2026-12-01T10:00:00+00:00';
 const r={id:id(20),worksiteId:site,agencyId:org,factoryId:factory,dateFrom:'2026-12-01',dateTo:'2026-12-02',createdAt,agencyName:'Test',factoryName:'Test',worksiteName:'Test',paidMinutes:480,agencyApproval:'returned',needsReconciliation:false,returnReason:'Missing break',returnedAt:createdAt};
 const page={membershipId:foreman,role:'team_leader',organizationId:factory,items:[r],next:null};
 assert.deepEqual(factoryReceiptHistoryResult(page,factory,{workspaceRole:'team_leader',workspaceMembershipId:foreman},{}),page);
 assert.equal(factoryReceiptHistoryResult({...page,items:[{...r,factoryId:otherOrg}]},factory,{workspaceRole:'team_leader',workspaceMembershipId:foreman},{}),undefined);
 assert.equal(factoryReceiptHistoryResult({...page,items:[{...r,needsReconciliation:true}]},factory,{workspaceRole:'team_leader',workspaceMembershipId:foreman},{}),undefined);
 assert.equal(factoryReceiptHistoryResult({...page,items:[{...r,agencyApproval:null}]},factory,{workspaceRole:'team_leader',workspaceMembershipId:foreman},{}),undefined);
});

const pglite=process.env.TIMEAX_PGLITE_MODULE;
const migration=readFileSync(new URL('../operator/agency-returns-factory-receipt.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const ddl=migration.slice(migration.indexOf('-- Return only pending deliveries'),migration.indexOf('CREATE TEMP TABLE receipt_return_role_lease'));
const before=process.env.TIMEAX_RETURN_SQL_PREDECESSOR;
test('disposable PostgreSQL: immutable return, original foreman reservation, notification and issued-period lock',{skip:!pglite},async()=>{
 const {PGlite}=await import(pathToFileURL(pglite).href);const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
   CREATE ROLE timeax_factory_timecards_login; CREATE ROLE timeax_factory_timecards_owner; CREATE ROLE timeax_payroll_login;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api; CREATE SCHEMA timeax_push;
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text);
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,active boolean,issuer text,subject text);
   CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean);
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY, organization_id uuid,identity_id uuid,role text,state text,organization_kind text);
   CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,organization_id uuid,state text);
   CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid, organization_id uuid,membership_id uuid,state text,valid_from timestamptz,valid_until timestamptz);
   CREATE TABLE timeax_core.received_factory_timecards(id uuid PRIMARY KEY, agency_id uuid, worksite_id uuid, leader_membership_id uuid,date_from date,date_to date,created_at timestamptz,snapshot jsonb);
   CREATE TABLE timeax_core.factory_receipt_agency_approvals(receipt_id uuid PRIMARY KEY,agency_id uuid,approved_at timestamptz,reconciled_snapshot jsonb);
   CREATE TABLE timeax_core.factory_timecard_events(id uuid PRIMARY KEY);
   CREATE TABLE timeax_core.factory_timecard_shifts(id uuid PRIMARY KEY);
   CREATE TABLE timeax_core.factory_timecard_modes(id uuid PRIMARY KEY);
   CREATE TABLE timeax_core.factory_worker_placements(id uuid PRIMARY KEY);
   CREATE TABLE timeax_core.payroll_drafts(id uuid PRIMARY KEY,agency_id uuid,kind text,member_id uuid,source jsonb);
   CREATE TABLE timeax_core.payroll_publications(id uuid PRIMARY KEY,document jsonb);
   CREATE FUNCTION timeax_api.my_worksites(text,text,uuid) RETURNS TABLE(worksite_id uuid) LANGUAGE sql AS 'SELECT NULL::uuid WHERE false';
   CREATE FUNCTION timeax_core.factory_receipt_reconcile_ids(jsonb,timestamptz,uuid) RETURNS jsonb LANGUAGE sql AS 'SELECT ''[]''::jsonb';
   CREATE TABLE timeax_push.fixture(member_id uuid);
   CREATE FUNCTION timeax_push.enqueue_notification(p_member uuid) RETURNS void LANGUAGE sql AS 'INSERT INTO timeax_push.fixture VALUES(p_member)';
   INSERT INTO timeax_core.organizations VALUES('${org}','agency','active'),('${otherOrg}','agency','active'),('${factory}','factory','active');
   INSERT INTO timeax_core.worksites VALUES('${site}','${factory}',true);
   INSERT INTO timeax_core.identity_issuers VALUES('fixture',true);
   INSERT INTO timeax_core.identities VALUES('${foremanIdentity}',true,'fixture','foreman'),('${actor}',true,'fixture','agency'),('${id(30)}',true,'fixture','other');
   INSERT INTO timeax_core.memberships VALUES('${foreman}','${factory}','${foremanIdentity}','team_leader','active','factory'),
      ('${id(31)}','${org}','${actor}','agency_admin','active','agency'),('${id(32)}','${otherOrg}','${id(30)}','agency_admin','active','agency');
   INSERT INTO timeax_core.worksite_organization_grants VALUES('${site}','${org}','active');
   INSERT INTO timeax_core.worksite_membership_grants VALUES('${site}','${factory}','${foreman}','active','2000-01-01',NULL);
   GRANT USAGE ON SCHEMA timeax_core,timeax_api TO timeax_factory_timecards_owner,timeax_factory_timecards_login;
   GRANT SELECT,UPDATE ON ALL TABLES IN SCHEMA timeax_core TO timeax_factory_timecards_owner;
  `);
  if(before){
   for(const definition of JSON.parse(readFileSync(before,'utf8')))await db.exec(definition);
   const shiftPredecessor=readFileSync(new URL('../operator/factory-foreman-timesheets.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n')
    .split("CREATE FUNCTION timeax_core.factory_receipt_locks_shift")[1].split('ALTER FUNCTION')[0];
   await db.exec("CREATE FUNCTION timeax_core.factory_receipt_locks_shift"+shiftPredecessor);
   await db.exec(`ALTER FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) OWNER TO timeax_factory_timecards_owner;
    ALTER FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid) OWNER TO timeax_factory_timecards_owner;
    REVOKE ALL ON FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) TO timeax_factory_timecards_login;`);
   await db.exec(migration);
  }else await db.exec(ddl);
  const doc=JSON.stringify({rows:[{id:shift,membershipId:worker,data:{localDate:'2026-12-02',paidMinutes:480}}]});
  const insert=async(n,f=foreman)=>{
   await db.query("INSERT INTO timeax_core.received_factory_timecards VALUES($1,$2,$3,$4,'2026-12-01','2026-12-07',clock_timestamp(),$5)",[id(n),org,site,f,doc]);
   await db.query("INSERT INTO timeax_core.factory_receipt_agency_approvals VALUES($1,$2,NULL,NULL)",[id(n),org]);
  };
  const submit=async(n,{tenant=org,reason='Missing break'}={})=>{
   if(!before)return (await db.query("SELECT timeax_core.return_pending_factory_receipt($1,$2,$3,$4) AS r",[tenant,actor,id(n),reason])).rows[0].r;
   try{return await db.transaction(async(tx)=>{
    await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_factory_timecards_login');
    return (await tx.query("SELECT timeax_api.factory_timecards('fixture',$1,'return-receipt',$2) AS r",[tenant===org?'agency':'other',JSON.stringify({organizationId:tenant,receiptId:id(n),reason})])).rows[0].r;
   });}finally{await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;')}
  };
  const check=async f=>(await db.query("SELECT timeax_core.factory_return_shift_available($1,$2,'2026-12-02',$3,$4) AS b",[site,org,shift,f])).rows[0].b;
  await insert(20);
  assert.equal(await check(foreman),false);
  await assert.rejects(submit(20,{tenant:otherOrg}),{code:'42501'});
  await assert.rejects(submit(20,{reason:' '}),{code:'22023'});
  await assert.rejects(submit(20,{reason:'A\u202eB'}),{code:'22023'});
  const expected={ok:true,receiptId:id(20),status:'returned'};
  assert.deepEqual(await submit(20),expected);
  assert.deepEqual(await submit(20),expected);
  await assert.rejects(submit(20,{reason:'Different'}),{code:'23505'});
  assert.equal(await check(foreman),true);assert.equal(await check(otherForeman),false);assert.equal(await check(null),true);
  assert.equal((await db.query('SELECT snapshot FROM timeax_core.received_factory_timecards WHERE id=$1',[id(20)])).rows[0].snapshot.rows[0].data.paidMinutes,480);
  assert.deepEqual((await db.query('SELECT * FROM timeax_push.fixture')).rows,[{member_id:foreman}]);
  if(before){
   const asLogin=async f=>{try{return await db.transaction(async tx=>{
    await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_factory_timecards_login');
    return f(tx);
   });}finally{await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;')}};
   const api=(action,body)=>asLogin(async tx=>(await tx.query("SELECT timeax_api.factory_timecards('fixture','agency',$1,$2) AS r",[action,JSON.stringify({organizationId:org,...body})])).rows[0].r);
   const browserAction=createFactoryTimecardsHandler({origin,
    resolveSession:async()=>({...verified,workspaceRole:'agency_admin',workspaceMembershipId:id(31),subject:'agency'}),
    store:createFactoryTimecardsStore({query:(sql,args)=>asLogin(async tx=>{
     assert.equal(args[0],ISSUER);
     return tx.query(sql,['fixture',...args.slice(1)]);
    })})});
   const fromBrowser=await browserAction(req({receiptId:id(20),reason:'Missing break'}));
   assert.equal(fromBrowser.status,200);assert.deepEqual(await fromBrowser.json(),expected);
   await assert.rejects(api('approve-receipt',{id:id(20),confirmed:true}),{code:'23505'});
   const exactDayLock=(await db.query("SELECT timeax_core.factory_receipt_locks_shift($1,$2,'2026-12-10',$3) AS locked",[site,org,shift])).rows[0];
   assert.deepEqual(exactDayLock,{locked:true});
   const result=await api('read',{id:id(20)});
   assert.equal(result.agencyApproval,'returned');assert.equal(result.returnReason,'Missing break');assert.deepEqual(result.reconcileRows,[]);
  }
  await insert(21); // A later actual send locks that same shift for everyone.
  assert.equal(await check(foreman),false);assert.equal(await check(otherForeman),false);
  await db.query("UPDATE timeax_core.factory_receipt_agency_approvals SET approved_at=clock_timestamp() WHERE receipt_id=$1",[id(21)]);
  await assert.rejects(submit(21),{code:'23505'});
  await insert(22,otherForeman);
  await assert.rejects(submit(22),{code:'23505'});
  await insert(23);
  await db.query("INSERT INTO timeax_core.payroll_drafts VALUES($1,$2,'factory',$3,$4)",[id(29),org,worker,JSON.stringify({dateFrom:'2026-12-01',dateTo:'2026-12-31'})]);
  await db.query("INSERT INTO timeax_core.payroll_publications(id) VALUES($1)",[id(29)]);
  await assert.rejects(submit(23),{code:'23505'});
  assert.deepEqual((await db.query('SELECT * FROM timeax_push.fixture')).rows,[{member_id:foreman}]);
 }finally{await db.close()}
});
