import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
const iid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=iid(1),branch=iid(2),fake=iid(3),hidden=iid(4),main=iid(11),extra=iid(12),unverified=iid(13),privateSite=iid(14);
const nip='1234563218', factory=iid(7),factorySite=iid(17), testUser=iid(30);
test('switches govern ordinary and exact-site worker routes including previously published locations',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api; CREATE SCHEMA auth;
   CREATE ROLE timeax_factory_setup_login LOGIN;
   CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz NOT NULL,email text,is_anonymous boolean DEFAULT false,deleted_at timestamptz,banned_until timestamptz);
   CREATE TABLE timeax_core.worker_hidden_agencies(agency_id uuid PRIMARY KEY);
   CREATE TABLE timeax_core.factory_connection_profiles(organization_id uuid,business_address text,directory_visible boolean);
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,state text DEFAULT 'active',kind text DEFAULT 'agency',name text DEFAULT 'Test company');
   CREATE TABLE timeax_core.company_nip_registry(nip text PRIMARY KEY,organization_id uuid NOT NULL);
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean DEFAULT true,UNIQUE(owner_organization_id,id));
   CREATE TABLE timeax_core.company_location_cabinets(organization_id uuid,owner_organization_id uuid,worksite_id uuid,archived_at timestamptz,
    directory_visible boolean DEFAULT true,worker_applications_enabled boolean DEFAULT true,organization_kind text DEFAULT 'agency',label text DEFAULT 'Branch',city text DEFAULT 'Toruń',postal_code text DEFAULT '87-100',street_address text DEFAULT 'Street 2');
   CREATE TABLE timeax_core.company_location_invites(cabinet_id uuid,owner_organization_id uuid,claimed_at timestamptz,revoked_at timestamptz);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),issuer text,subject text,active boolean DEFAULT true,UNIQUE(issuer,subject));
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identity_id uuid,organization_id uuid,role text,state text DEFAULT 'active');
   CREATE TABLE timeax_core.factory_worker_applications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identity_id uuid,factory_id uuid,first_name text,last_name text,state text DEFAULT 'pending',created_at timestamptz DEFAULT statement_timestamp(),selected_worksite_id uuid);
   CREATE TABLE timeax_core.agency_worker_applications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),agency_id uuid,issuer text,subject text,approved_at timestamptz,
    claimed_at timestamptz,source_kind text,applicant_first_name text,applicant_last_name text,selected_worksite_id uuid);
   CREATE FUNCTION timeax_core.worker_terms_current(text,text) RETURNS boolean LANGUAGE sql AS $$ SELECT $2 IN ('worker-one','${testUser}') $$;
   INSERT INTO timeax_core.organizations(id) VALUES('${org}'),('${branch}'),('${fake}'),('${hidden}');
   INSERT INTO timeax_core.company_nip_registry VALUES('${nip}','${org}');
   INSERT INTO timeax_core.worksites(id,owner_organization_id) VALUES('${main}','${org}'),('${extra}','${branch}'),('${unverified}','${fake}'),('${privateSite}','${hidden}');
   INSERT INTO timeax_core.company_location_cabinets(organization_id,owner_organization_id,worksite_id,directory_visible) VALUES
    ('${branch}','${org}','${extra}',true),('${fake}','${org}','${unverified}',true),('${hidden}','${org}','${privateSite}',false);
   INSERT INTO timeax_core.company_location_invites(cabinet_id,owner_organization_id,claimed_at)
    VALUES('${branch}','${org}',statement_timestamp()),('${hidden}','${org}',statement_timestamp());
   INSERT INTO timeax_core.organizations(id,kind) VALUES('${factory}','factory');
   INSERT INTO timeax_core.company_nip_registry VALUES('9876543210','${factory}');
   INSERT INTO timeax_core.worksites(id,owner_organization_id) VALUES('${factorySite}','${factory}');
   INSERT INTO timeax_core.identities(id,issuer,subject) VALUES('${iid(32)}','test','factory-admin');
   INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES('${factory}','${iid(32)}','factory_admin');
   INSERT INTO auth.users(id,email_confirmed_at,email) VALUES('${testUser}',now(),'synthetic@example.test');
  `);
  const read=path=>readFile(new URL(path,import.meta.url),'utf8');
  const app=await read('../operator/company-location-applications.sql');
  await db.exec(app.slice(app.indexOf('CREATE FUNCTION timeax_core.submit_selected_location_application'),app.lastIndexOf('COMMIT;')));
  await db.exec(await read('../operator/company-location-directory.sql'));
  const d=await read('../operator/direct-factory-worker-applications.sql');
  await db.exec(d.slice(d.indexOf('CREATE FUNCTION timeax_core.factory_worker_application'),d.indexOf('ALTER FUNCTION timeax_core.factory_worker_application')));
  await db.exec(await read('../operator/worker-nip-search-settings.sql'));
  await db.exec(await read('../operator/public-worker-nip.sql'));
  await db.exec(await read('../operator/worker-nip-routing.sql'));
  await db.exec(`
   GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_setup_login;
   CREATE FUNCTION timeax_api.fixture_factory_request(text,text,text,jsonb) RETURNS jsonb
   LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$SELECT timeax_core.factory_worker_application($1,$2,$3,$4)$$;
   GRANT EXECUTE ON FUNCTION timeax_api.fixture_factory_request(text,text,text,jsonb) TO timeax_factory_setup_login;
  `);
  const set=(org,on)=>db.query('SELECT timeax_core.set_worker_nip_search($1,$2)',[org,on]);
  const dirs=async(forWorker)=>(await db.query('SELECT cabinet_id FROM timeax_core.company_location_candidates($1,$2)',[nip,forWorker])).rows.map(r=>r.cabinet_id);
  const call=(organizationId,worksiteId,user='worker-one')=>db.query("SELECT timeax_core.submit_selected_location_application('test',$1,$2::jsonb) result",[user,JSON.stringify({organizationId,worksiteId,nip,firstName:'Test',lastName:'Person'})]);
  assert.ok((await dirs(true)).includes(branch));
  await set(branch,false);
  assert.ok(!(await dirs(true)).includes(branch));
  await assert.rejects(call(branch,extra),e=>e.code==='42501');
  await set(branch,true);
  assert.equal((await call(branch,extra)).rows[0].result.state,'pending');
  await set(org,false);
  await db.exec(`INSERT INTO timeax_core.public_worker_nip_locations(organization_id,worksite_id,label,public_address) VALUES('${org}','${main}','Main','Street 1')`);
  await assert.rejects(call(org,main),e=>e.code==='42501');
  const factorySearch=()=>db.transaction(async tx=>{
   await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_factory_setup_login');
   const r=(await tx.query("SELECT timeax_api.fixture_factory_request('test',$1,'worker-factory-search',$2::jsonb) v",[testUser,JSON.stringify({nip:'9876543210'})])).rows[0].v;
   await tx.exec('SET SESSION AUTHORIZATION postgres');
   return r.matches;
  });
  assert.deepEqual(await factorySearch(),[{id:factory,name:'Test company',address:''}]);
  await set(factory,false);
  assert.deepEqual(await factorySearch(),[]);
 }finally{await db.close()}
});
