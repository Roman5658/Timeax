import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {assembleAgencyOperations} from '../lib/agency-operations.mjs';
import {INTEGRATED_LANES} from '../lib/integrated.contract.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
const uuid=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=uuid(1), other=uuid(2), company=uuid(3), site=uuid(4), siteB=uuid(5), worker=uuid(6), workerB=uuid(7), foreman=uuid(8), agencyMember=uuid(9), otherMember=uuid(10);
const origin='https://timeax.example.test',month='2026-12',duration=480;
const scope={worksiteId:site,month};
const selectA={type:'selected',workerIds:[worker]};
const roster={...scope,selection:{type:'all'}};
const report={...scope,selection:selectA};
const pglite=process.env.TIMEAX_PGLITE_MODULE, before=process.env.TIMEAX_RETURN_SQL_PREDECESSOR;
const dbSql=file=>readFileSync(new URL('../operator/'+file,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const lane=INTEGRATED_LANES.find(l=>l.id==='factoryTimecards');
async function gateway(invoke){
 const binder=await assembleAgencyOperations({origin,selfService:true,workspaceReadPassword:'w'.repeat(43),agencyOperations:{
  factoryTimecards:{password:'f'.repeat(43),hashes:Object.fromEntries(lane.functions.map(f=>[f.signature,'f'.repeat(64)]))}
 }},({role})=>({async preflight(){},async query(sql,args){
   if(role==='timeax_workspace_read_login'){
    const actor=args[1], asked=args[2];
    const tenant=actor==='agency'?org:actor==='other'?other:company;
    if(asked!==tenant)return {rows:[]};
    return {rows:[{organization_id:tenant,membership_id:actor==='agency'?agencyMember:actor==='other'?otherMember:foreman,
     organization_kind:actor==='foreman'?'factory':'agency',role:actor==='foreman'?'team_leader':'agency_admin',worksites:[]}]};
   }
   assert.equal(role,lane.role);assert.equal(args[0],ISSUER);
   return invoke(sql,args);
 }}),{now:()=>1});
 const ops=binder(async r=>r.headers.has('cookie')?{state:'verified',issuer:ISSUER,subject:r.headers.get('cookie').split('=')[1],
  email:'fixture@example.test',emailConfirmed:true,isAnonymous:false,expiresAt:5000,isActive:async()=>true}:{state:'anonymous'});
 return async(action,body,actor='agency',tenant=org,from=origin)=>{
  const path='/api/factory-timecards/'+tenant+'/'+action;
  const route=ops.find(path);assert.equal(typeof route,'function',path);
  return route(new Request(origin+path,{method:body?'POST':'GET',headers:{origin:from,...(actor?{cookie:'fixture='+actor}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}));
 };
}
test('agency site sheets are mounted for verified agency scope, not other roles or origins',async()=>{
 const route=await gateway(async(_sql,args)=>{
  assert.deepEqual(JSON.parse(args[3]),{organizationId:org,...scope});
  return {rows:[{value:{organizationId:org,items:[],next:null}}]};
 });
 assert.equal((await route('agency-site-sheet-list',scope)).status,200);
 assert.equal((await route('agency-site-sheet-list',scope,'foreman',company)).status,401);
 assert.equal((await route('agency-site-sheet-list',scope,'')).status,401);
 assert.equal((await route('agency-site-sheet-list',{...scope,limit:100})).status,400);
 assert.equal((await route('agency-site-sheet-list',scope,'agency',org,'https://foreign.example.test')).status,403);
 assert.equal((await route('agency-site-sheet-save',{...report,expectedDigest:'a'.repeat(64),operationId:uuid(11),hours:90})).status,400);
});

test('disposable PostgreSQL via agency gateway: chosen worksite approvals, returns, frozen/idempotent saves, private 10+2 history',{skip:!pglite},async()=>{
 const {PGlite}=await import(pathToFileURL(pglite).href);const db=new PGlite();
 try{
  await db.exec(
   'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE timeax_factory_timecards_login; CREATE ROLE timeax_factory_timecards_owner; CREATE ROLE timeax_payroll_login;'
   +' CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api; CREATE SCHEMA timeax_push;'
   +' CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text);'
   +' CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean,name text);'
   +' CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,active boolean,issuer text,subject text);'
   +' CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean);'
   +' CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,identity_id uuid,role text,state text,organization_kind text);'
   +' CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,organization_id uuid,state text);'
   +' CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid,organization_id uuid,membership_id uuid,state text,valid_from timestamptz,valid_until timestamptz);'
   +' CREATE TABLE timeax_core.received_factory_timecards(id uuid PRIMARY KEY,agency_id uuid,worksite_id uuid,leader_membership_id uuid,date_from date,date_to date,created_at timestamptz,snapshot jsonb);'
   +' CREATE TABLE timeax_core.factory_receipt_agency_approvals(receipt_id uuid PRIMARY KEY,agency_id uuid,approved_at timestamptz,approved_by uuid,reconciled_snapshot jsonb);'
   +' CREATE TABLE timeax_core.factory_timecard_events(id uuid PRIMARY KEY);'
   +' CREATE TABLE timeax_core.factory_timecard_shifts(id uuid PRIMARY KEY,worksite_id uuid,agency_id uuid,membership_id uuid,local_date date,cancelled_at timestamptz);'
   +' CREATE TABLE timeax_core.factory_timecard_modes(id uuid PRIMARY KEY);'
   +' CREATE TABLE timeax_core.factory_worker_placements(id uuid PRIMARY KEY);'
   +' CREATE TABLE timeax_core.payroll_drafts(id uuid PRIMARY KEY,agency_id uuid,kind text,member_id uuid,source jsonb);'
   +' CREATE TABLE timeax_core.payroll_publications(id uuid PRIMARY KEY,document jsonb);'
   +' GRANT USAGE ON SCHEMA timeax_core,timeax_api TO timeax_factory_timecards_owner,timeax_factory_timecards_login;'
   +' GRANT SELECT,UPDATE ON ALL TABLES IN SCHEMA timeax_core TO timeax_factory_timecards_owner;'
  );
  for(const [id,kind] of [[org,'agency'],[other,'agency'],[company,'factory']])
   await db.query("INSERT INTO timeax_core.organizations VALUES($1,$2,'active')",[id,kind]);
  for(const [id,n] of [[site,'Factory one'],[siteB,'Factory two']]){
   await db.query("INSERT INTO timeax_core.worksites VALUES($1,$2,true,$3)",[id,company,n]);
   await db.query("INSERT INTO timeax_core.worksite_organization_grants VALUES($1,$2,'active')",[id,org]);
  }
  await db.exec("INSERT INTO timeax_core.identity_issuers VALUES('fixture',true)");
  for(const [id,ident,subject,role,tenant,owner] of [[agencyMember,uuid(100),'agency','agency_admin',org,'agency'],[otherMember,uuid(101),'other','agency_admin',other,'agency'],[foreman,uuid(102),'foreman','team_leader',company,'factory'],[worker,uuid(103),'worker','worker',org,'agency'],[workerB,uuid(104),'workerB','worker',org,'agency']]){
   await db.query("INSERT INTO timeax_core.identities VALUES($1,true,'fixture',$2)",[ident,subject]);
   await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,$4,'active',$5)",[id,tenant,ident,role,owner]);
  }
  const recheck=dbSql('agency-returns-factory-receipt.sql'), migration=dbSql('agency-site-sheets.sql');
  if(before){
   for(const definition of JSON.parse(readFileSync(before,'utf8')))await db.exec(definition);
   const shiftPredecessor=dbSql('factory-foreman-timesheets.sql').split('CREATE FUNCTION timeax_core.factory_receipt_locks_shift')[1].split('ALTER FUNCTION')[0];
   await db.exec('CREATE FUNCTION timeax_core.factory_receipt_locks_shift'+shiftPredecessor);
   await db.exec(
    'ALTER FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) OWNER TO timeax_factory_timecards_owner;'
    +' ALTER FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid) OWNER TO timeax_factory_timecards_owner;'
    +' REVOKE ALL ON FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) FROM PUBLIC;'
    +' GRANT EXECUTE ON FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) TO timeax_factory_timecards_login;');
   await db.exec(recheck);
   await db.exec(migration);
  }else{
   await db.exec(recheck.slice(recheck.indexOf('-- Return only pending deliveries'),recheck.indexOf('CREATE TEMP TABLE receipt_return_role_lease')));
   await db.exec(migration.slice(migration.indexOf('-- Filing an agency-owned worksite report'),migration.indexOf('CREATE TEMP TABLE agency_site_sheet_lease')));
   await db.exec("CREATE FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) RETURNS jsonb LANGUAGE sql AS 'SELECT timeax_core.agency_site_sheet_action(($4->>''organizationId'')::uuid,''"+uuid(100)+"''::uuid,$3,$4)'");
  }
  const route=await gateway(async(sql,args)=>{
   if(!before)return db.query(sql,['fixture',...args.slice(1)]);
   try{return await db.transaction(async tx=>{
    await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_factory_timecards_login');
    return tx.query(sql,['fixture',...args.slice(1)]);
   });}finally{await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;')}
  });
  const row=(id,person,mins,localDate='2026-12-03',revision=1)=>({id:uuid(id),membershipId:person,revision,data:{
   localDate,paidMinutes:mins,grossMinutes:mins+30,startAt:localDate+'T06:00:00Z',endAt:localDate+'T14:30:00Z'}});
  const section=(where,rows)=>JSON.stringify({status:'received',organizationId:org,worksiteId:where,rows});
  const archive=async(n,where,rows,approved,reconciled=null)=>{
   await db.query("INSERT INTO timeax_core.received_factory_timecards VALUES($1,$2,$3,$4,'2026-11-29','2026-12-30',statement_timestamp(),$5)",[uuid(n),org,where,foreman,section(where,rows)]);
   await db.query("INSERT INTO timeax_core.factory_receipt_agency_approvals VALUES($1,$2,CASE WHEN $3::bool THEN statement_timestamp() END,CASE WHEN $3::bool THEN $4::uuid END,$5)",[uuid(n),org,approved,uuid(100),reconciled===null?null:section(where,reconciled)]);
  };
  await archive(20,site,[row(21,worker,390),row(22,worker,300,'2026-11-29')],true,[row(21,worker,480),row(22,worker,300,'2026-11-29')]);
  await archive(24,siteB,[row(25,worker,360)],true);
  await archive(28,site,[row(29,workerB,240)],false);
  await db.query("INSERT INTO timeax_core.factory_receipt_returns(receipt_id,agency_id,worksite_id,foreman_membership_id,returned_by,reason) VALUES($1,$2,$3,$4,$5,'Review')",[uuid(28),org,site,foreman,uuid(100)]);
  await db.query("INSERT INTO timeax_core.factory_timecard_shifts VALUES($1,$2,$3,$4,'2026-12-03',NULL)",[uuid(29),site,org,workerB]);
  const all=await route('agency-site-sheet-preview',roster);assert.equal(all.status,200);const allData=await all.json();
  assert.equal(allData.pendingCount,1);assert.deepEqual(allData.rows.map(r=>r.id),[uuid(21)]);
  assert.equal((await route('agency-site-sheet-save',{...roster,expectedDigest:allData.digest,operationId:uuid(30)})).status,409);
  const a=await route('agency-site-sheet-preview',report);assert.equal(a.status,200);const preview=await a.json();
  assert.equal(preview.organizationId,org);assert.equal(preview.workerCount,1);assert.equal(preview.paidMinutes,duration);
  assert.equal(preview.grossMinutes,510);assert.equal(preview.pendingCount,0);
  assert.equal((await route('agency-site-sheet-preview',report,'other',other)).status,403);
  const a2=await route('agency-site-sheet-preview',{...report,worksiteId:siteB});assert.equal(a2.status,200);assert.equal((await a2.json()).paidMinutes,360);
  assert.equal((await route('agency-site-sheet-save',{...report,expectedDigest:'a'.repeat(64),operationId:uuid(32)})).status,409);
  const save={...report,expectedDigest:preview.digest,operationId:uuid(31)};
  const result=await route('agency-site-sheet-save',save);assert.equal(result.status,200);
  const saved=await result.json();assert.equal(saved.state,'saved');
  assert.deepEqual(await (await route('agency-site-sheet-save',save)).json(),saved);
  assert.deepEqual(await (await route('agency-site-sheet-save',{...save,operationId:uuid(35)})).json(),saved);
  const exact=()=>route('agency-site-sheet-read/'+saved.id);
  const opened=await exact();assert.equal(opened.status,200);assert.deepEqual((await opened.json()).snapshot,preview);
  assert.equal((await route('agency-site-sheet-read/'+saved.id,undefined,'other',other)).status,403);
  // A later validated delivery can change the live preview, never the saved copy.
  await archive(39,site,[row(40,worker,30)],true);
  assert.equal((await (await route('agency-site-sheet-preview',report)).json()).paidMinutes,510);
  assert.deepEqual((await (await exact()).json()).snapshot,preview);
  // Populate historical revisions with stable duplicate timestamps for the keyset boundary.
  for(let n=100;n<111;n++)await db.query("INSERT INTO timeax_core.agency_site_sheets(id,agency_id,worksite_id,month,created_by,operation_id,digest,snapshot,created_at) VALUES($1,$2,$3,'2026-12-01',$4,$1,$5,$6,'2026-12-02T04:05:06.123456Z')",
   [uuid(n+100),org,site,uuid(100),String(n).padStart(64,'0'),JSON.stringify(preview)]);
  const page=await (await route('agency-site-sheet-list',scope)).json();assert.equal(page.items.length,10);
  assert.match(page.next.createdAt,/\.123456/);
  const next=await (await route('agency-site-sheet-list',{...scope,before:page.next})).json();
  assert.equal(next.items.length,2);assert.equal(new Set([...page.items,...next.items].map(x=>x.id)).size,12);assert.equal(next.next,null);
  assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM timeax_core.payroll_drafts')).rows,[{n:0}]);
  assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM timeax_core.payroll_publications')).rows,[{n:0}]);
 }finally{await db.close()}
});
