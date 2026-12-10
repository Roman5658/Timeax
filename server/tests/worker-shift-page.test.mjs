import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {validWorkerShiftPageInput,validWorkerShiftPage} from '../lib/worker-shift-page.server.mjs';

const id=n=>'73000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),worker=id(2),person=id(3),other=id(4),foreign=id(5),direct=id(6),site=id(7),blocked=id(8);
const input={organizationId:org,month:'2026-12',page:1,includeInternal:true,includeFactory:true};
test('SQL pages both worker sources at exactly ten, keeps month totals, and prevents direct and cross-worker reads',async()=>{
 const db=new PGlite({username:'postgres'});
 try{
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
   CREATE ROLE timeax_factory_timecards_login LOGIN; CREATE ROLE timeax_factory_timecards_owner NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
   GRANT USAGE ON SCHEMA timeax_core TO timeax_factory_timecards_login,timeax_factory_timecards_owner;
   GRANT USAGE,CREATE ON SCHEMA timeax_api TO timeax_factory_timecards_owner;
   GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_timecards_login;
   CREATE TABLE timeax_core.organizations(id uuid,kind text,state text);
   CREATE TABLE timeax_core.memberships(id uuid,organization_id uuid,identity_id uuid,role text,state text,organization_kind text);
   CREATE TABLE timeax_core.identities(id uuid,issuer text,subject text,active boolean);
   CREATE TABLE timeax_core.identity_issuers(issuer text,active boolean);
   CREATE TABLE timeax_core.worksites(id uuid,name text,owner_organization_id uuid,active boolean);
   CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,organization_id uuid,state text);
   CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid,organization_id uuid,membership_id uuid,state text,valid_from timestamptz,valid_until timestamptz);
   CREATE TABLE timeax_core.timecard_shifts(id uuid primary key,organization_id uuid,membership_id uuid,worksite_id uuid,revision integer,
    local_date date,start_at timestamptz,end_at timestamptz,data jsonb,cancelled_at timestamptz);
   CREATE TABLE timeax_core.factory_timecard_shifts(id uuid primary key,agency_id uuid,membership_id uuid,worksite_id uuid,revision integer,
    local_date date,start_at timestamptz,end_at timestamptz,data jsonb,cancelled_at timestamptz,state text,source text);
   CREATE TABLE timeax_core.received_factory_timecards(worksite_id uuid,agency_id uuid,date_from date,date_to date,leader_membership_id uuid,snapshot jsonb);
   CREATE TABLE timeax_core.internal_timecards(id uuid,organization_id uuid,worksite_id uuid,date_from date,date_to date);
   CREATE TABLE timeax_core.timecard_revisions(shift_id uuid,revision integer,actor_identity uuid,reason text,input jsonb);
   CREATE TABLE timeax_core.factory_timecard_events(id uuid,shift_id uuid,worksite_id uuid,created_at timestamptz,action text,actor_identity uuid,input jsonb,result jsonb);
   CREATE TABLE timeax_core.earlier_shift_requests(id uuid,agency_id uuid,worker_id uuid,worksite_id uuid,state text,submitted_at timestamptz,
    shift_id uuid,input jsonb,worker_response text,proposal_revision integer,proposal jsonb,review_comment text,dispute_comment text);
   CREATE FUNCTION timeax_api.my_worksites(text,text,uuid) RETURNS TABLE(worksite_id uuid) LANGUAGE sql AS
     'SELECT id FROM timeax_core.worksites WHERE active AND name IN (''internal'',''factory'')';
   CREATE FUNCTION timeax_core.internal_worker_manual_entry(uuid,uuid,boolean) RETURNS boolean LANGUAGE sql AS 'SELECT true';
   CREATE FUNCTION timeax_core.worker_shift_in_payroll(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
   CREATE FUNCTION timeax_core.factory_manual_shift_in_payroll(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
   INSERT INTO timeax_core.identity_issuers VALUES('fixture',true);
  `);
  await db.query("INSERT INTO timeax_core.organizations VALUES ($1,'agency','active'),($2,'agency','active'),($3,'factory','active')",[org,foreign,id(15)]);
  await db.query("INSERT INTO timeax_core.identities VALUES($1,'fixture','person',true),($2,'fixture','other',true)",[person,other]);
  await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,'worker','active','agency'),($4,$2,$5,'worker','active','agency')",[worker,org,person,id(12),other]);
  await db.query("INSERT INTO timeax_core.worksites VALUES($1,'internal',$2,true),($3,'factory',$5,true),($4,'not visible',$5,true)",[direct,org,site,blocked,id(15)]);
  await db.query("INSERT INTO timeax_core.worksite_organization_grants VALUES($1,$2,'active'),($3,$2,'active')",[site,org,blocked]);
  await db.query("INSERT INTO timeax_core.worksite_membership_grants VALUES($1,$2,$3,'active','2000-01-01',NULL),($4,$2,$3,'active','2000-01-01',NULL)",[site,org,worker,direct]);
  await db.exec(await readFile(new URL('../operator/worker-shift-history-page.sql',import.meta.url),'utf8'));
  const ready=async i=>{
   const factory=i%2===0, shiftId=id(100+i), worksite=factory?site:direct;
   const localDate=i<11?'2026-12-09':'2026-12-01',minute=String(i).padStart(2,'0');
   const startAt=localDate+'T06:'+minute+':00Z',endAt=localDate+'T07:'+minute+':00Z';
   const shift={localDate,startAt,endAt,startTime:'07:'+minute,endTime:'08:'+minute,paidMinutes:60};
   const row=[shiftId,org,worker,worksite,localDate,startAt,endAt,shift];
   if(factory){
    await db.query("INSERT INTO timeax_core.factory_timecard_shifts VALUES($1,$2,$3,$4,1,$5,$6,$7,$8,NULL,'ready','self')",row);
    await db.query("INSERT INTO timeax_core.factory_timecard_events VALUES($1,$2,$3,now(),'create',$4,'{}','{}')",[id(250+i),shiftId,worksite,person]);
   }else{
    await db.query("INSERT INTO timeax_core.timecard_shifts VALUES($1,$2,$3,$4,1,$5,$6,$7,$8,NULL)",row);
    await db.query("INSERT INTO timeax_core.timecard_revisions VALUES($1,1,$2,'created','{}')",[shiftId,person]);
   }
  };
  for(let i=0;i<21;i++)await ready(i);
  await db.query("INSERT INTO timeax_core.timecard_shifts SELECT $1,organization_id,$2,worksite_id,revision,local_date,start_at,end_at,data,NULL FROM timeax_core.timecard_shifts LIMIT 1",[id(999),id(12)]);
  await db.query("INSERT INTO timeax_core.factory_timecard_shifts SELECT $1,agency_id,membership_id,$2,revision,local_date,start_at,end_at,data,NULL,state,source FROM timeax_core.factory_timecard_shifts LIMIT 1",[id(998),blocked]);
  // Seed the real predicates while retaining restrictive login privileges. Neither private utility is installed in this fixture.
  await db.query("INSERT INTO timeax_core.received_factory_timecards VALUES($1,$2,'2026-12-09','2026-12-09',$3,$4),($1,$5,'2026-12-01','2026-12-31',NULL,'{}'),($6,$2,'2026-12-01','2026-12-31',NULL,'{}'),($1,$2,'2026-12-01','2026-12-01',NULL,'{}')",[site,org,id(16),{rows:[{id:id(100)}]},foreign,blocked]);
  await db.query("INSERT INTO timeax_core.worksite_membership_grants VALUES($1,$2,$3,'active','2090-01-01',NULL)",[site,org,id(12)]);
  await db.query("INSERT INTO timeax_core.factory_timecard_shifts SELECT $1,agency_id,$2,worksite_id,revision,local_date,start_at,end_at,data,NULL,state,source FROM timeax_core.factory_timecard_shifts WHERE id=$3",[id(997),id(12),id(102)]);
  await db.query("INSERT INTO timeax_core.factory_timecard_events VALUES($1,$2,$3,now(),'create',$4,'{}','{}')",[id(996),id(997),site,other]);
  await db.exec(`CREATE FUNCTION timeax_api.worker_page_fixture(text,text,uuid,uuid,jsonb) RETURNS jsonb
   LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS
    'SELECT timeax_core.read_worker_shift_page($1,$2,$3,$4,$5)';
   ALTER FUNCTION timeax_api.worker_page_fixture(text,text,uuid,uuid,jsonb) OWNER TO timeax_factory_timecards_owner;
   REVOKE ALL ON FUNCTION timeax_api.worker_page_fixture(text,text,uuid,uuid,jsonb) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION timeax_api.worker_page_fixture(text,text,uuid,uuid,jsonb) TO timeax_factory_timecards_login;
   SET SESSION AUTHORIZATION timeax_factory_timecards_login;`);
  const read=(body={},member=worker,agency=org,subject='person')=>db.query("SELECT timeax_api.worker_page_fixture('fixture',$1,$2,$3,$4) value",[subject,agency,member,{...input,...body}]).then(r=>r.rows[0].value);
  await assert.rejects(db.query("SELECT timeax_core.read_worker_shift_page('fixture','person',$1,$2,$3)",[org,worker,input]),{code:'42501'});
  await assert.rejects(read({},id(12)),{code:'42501'});
  await assert.rejects(read({},worker,foreign),{code:'42501'});
  await assert.rejects(read({},worker,org,'other'),{code:'42501'});
  await assert.rejects(read({membershipId:id(12)}),{code:'22023'});
  const next=await read({page:2}),first=await read(),last=await read({page:9999});
  assert.equal(first.shifts.length,10); assert.equal(next.shifts.length,10); assert.equal(last.shifts.length,1);
  assert.equal(first.total,21); assert.equal(first.pageCount,3); assert.equal(last.page,3);
  assert.equal(next.shifts[0].data.localDate,'2026-12-09');assert.equal(next.shifts[0].dayMark.total,11);
  assert.equal(next.shifts[0].dayMark.kind,'overlap');assert.equal(first.shifts[0].dayMark.total,11);
  assert.deepEqual(first.totals,{confirmed:1260,recorded:1260,estimated:0});
  assert.deepEqual(next.totals,first.totals);
  assert.equal(new Set([...first.shifts,...next.shifts,...last.shifts].map(s=>s.id)).size,21);
  assert.ok(first.shifts.some(s=>s.source==='factory'&&s.status==='ready'&&s.canRequestReview));
  assert.equal((await read({page:1,focusShift:id(110)})).page,2);
  assert.equal((await read({page:1,focusShift:id(999)})).page,1);
  assert.equal((await read({page:1,includeFactory:false})).total,10);
  assert.equal((await read({page:1,month:'2026-11'})).total,0);
  const locked=first, dayLocked=next;
  assert.equal(locked.shifts.find(s=>s.id===id(100)).status,'sent');
  assert.equal(locked.shifts.find(s=>s.id===id(100)).canRequestReview,false);
  assert.equal(locked.shifts.find(s=>s.id===id(102)).status,'ready');
  assert.equal(dayLocked.shifts.find(s=>s.id===id(112)).status,'sent');
  const futurePlacement=await read({},id(12),org,'other');
  assert.equal(futurePlacement.shifts.find(s=>s.id===id(997)).canRequestReview,false);
  assert.equal(futurePlacement.shifts.find(s=>s.id===id(997)).validFrom,null);
  assert.equal(validWorkerShiftPage(first,org,worker,input.month),true);
  assert.equal(validWorkerShiftPage({...first,membershipId:id(99)},org,worker,input.month),false);
  assert.equal(validWorkerShiftPage({...first,shifts:[...first.shifts,next.shifts[0]]},org,worker,input.month),false);
 }finally{await db.close()}
});
test('worker history request rejects forged identities, bad calendar days and limit overrides',()=>{
 const {organizationId,...body}=input;
 assert.equal(validWorkerShiftPageInput(body),true);
 assert.equal(validWorkerShiftPageInput({...body,focusDay:'2026-12-10',focusShift:site}),true);
 for(const invalid of [{...body,organizationId},{...body,membershipId:worker},{...body,limit:100},{...body,month:'2026-13'},
  {...body,focusDay:'2026-12-32'},{...body,focusDay:'2025-12-05'},{...body,page:0},{...body,page:1.5},
  {...body,includeInternal:false,includeFactory:false}])assert.equal(validWorkerShiftPageInput(invalid),false);
});
