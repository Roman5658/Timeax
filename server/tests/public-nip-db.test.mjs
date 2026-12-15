import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
const iid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=iid(1),branch=iid(2),fake=iid(3),hidden=iid(4),main=iid(11),extra=iid(12),unverified=iid(13),privateSite=iid(14);
const nip='1234563218';
test('public directory requires explicit publication and trusted branch provenance',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,state text DEFAULT 'active',kind text DEFAULT 'agency');
   CREATE TABLE timeax_core.company_nip_registry(nip text PRIMARY KEY,organization_id uuid NOT NULL);
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean DEFAULT true,UNIQUE(owner_organization_id,id));
   CREATE TABLE timeax_core.company_location_cabinets(organization_id uuid,owner_organization_id uuid,worksite_id uuid,archived_at timestamptz,
    directory_visible boolean DEFAULT true,worker_applications_enabled boolean DEFAULT true);
   CREATE TABLE timeax_core.company_location_invites(cabinet_id uuid,owner_organization_id uuid,claimed_at timestamptz,revoked_at timestamptz);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),issuer text,subject text,active boolean DEFAULT true,UNIQUE(issuer,subject));
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identity_id uuid,organization_id uuid);
   CREATE TABLE timeax_core.factory_worker_applications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identity_id uuid,factory_id uuid,first_name text,last_name text,state text DEFAULT 'pending',created_at timestamptz DEFAULT statement_timestamp(),selected_worksite_id uuid);
   CREATE TABLE timeax_core.agency_worker_applications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),agency_id uuid,issuer text,subject text,approved_at timestamptz,
    claimed_at timestamptz,source_kind text,applicant_first_name text,applicant_last_name text,selected_worksite_id uuid);
   CREATE FUNCTION timeax_core.worker_nip_search_enabled(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT COALESCE((SELECT l.directory_visible AND l.worker_applications_enabled FROM timeax_core.company_location_cabinets l WHERE l.organization_id=$1),true)$$;
   CREATE FUNCTION timeax_core.worker_terms_current(text,text) RETURNS boolean LANGUAGE sql AS $$ SELECT $2='worker-one' $$;
   INSERT INTO timeax_core.organizations(id) VALUES('${org}'),('${branch}'),('${fake}'),('${hidden}');
   INSERT INTO timeax_core.company_nip_registry VALUES('${nip}','${org}');
   INSERT INTO timeax_core.worksites(id,owner_organization_id) VALUES('${main}','${org}'),('${extra}','${branch}'),('${unverified}','${fake}'),('${privateSite}','${hidden}');
   INSERT INTO timeax_core.company_location_cabinets(organization_id,owner_organization_id,worksite_id,directory_visible) VALUES
    ('${branch}','${org}','${extra}',true),('${fake}','${org}','${unverified}',true),('${hidden}','${org}','${privateSite}',false);
   INSERT INTO timeax_core.company_location_invites(cabinet_id,owner_organization_id,claimed_at)
    VALUES('${branch}','${org}',statement_timestamp()),('${hidden}','${org}',statement_timestamp());
  `);
  const app=await readFile(new URL('../operator/company-location-applications.sql',import.meta.url),'utf8');
  await db.exec(app.slice(app.indexOf('CREATE FUNCTION timeax_core.submit_selected_location_application'),app.lastIndexOf('COMMIT;')));
  await db.exec(await readFile(new URL('../operator/public-worker-nip.sql',import.meta.url),'utf8'));
  const live=(await db.query("SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_core.submit_selected_location_application(text,text,jsonb)'::regprocedure),'UTF8')),'hex') AS sha")).rows[0];console.log(live.sha);
  await db.exec(`INSERT INTO timeax_core.public_worker_nip_locations(organization_id,worksite_id,label,public_address) VALUES
   ('${org}','${main}','Main','Street 1'),('${branch}','${extra}','Branch','Street 2'),
   ('${fake}','${unverified}','Not proven','Street 3'),('${hidden}','${privateSite}','Hidden','Street 4');`);
  const call=(organizationId,worksiteId,user='worker-one')=>db.query("SELECT timeax_core.submit_selected_location_application('test',$1,$2::jsonb) result",[user,JSON.stringify({organizationId,worksiteId,nip,firstName:'Test',lastName:'Person'})]);
  await assert.rejects(call(org,extra),e=>e.code==='42501');
  await assert.rejects(call(org,main,'worker-without-terms'),e=>e.code==='42501');
  assert.equal((await call(org,main)).rows[0].result.state,'pending');
  assert.equal((await call(branch,extra)).rows[0].result.state,'pending');
  const bound=(await db.query('SELECT agency_id AS "organizationId",selected_worksite_id AS "worksiteId" FROM timeax_core.agency_worker_applications ORDER BY agency_id')).rows;
  assert.deepEqual(bound,[{organizationId:org,worksiteId:main},{organizationId:branch,worksiteId:extra}]);
  const rights=(await db.query("SELECT has_table_privilege('timeax_public_nip_login','timeax_core.public_worker_nip_locations','SELECT') AS read, has_function_privilege('anon','timeax_api.public_worker_nip(text)','EXECUTE') AS direct")).rows[0];
  assert.deepEqual(rights,{read:false,direct:false});
  await db.exec('SET SESSION AUTHORIZATION timeax_public_nip_login');
  const load=async(q)=> (await db.query('SELECT timeax_api.public_worker_nip($1) result',[q])).rows[0].result;
  const shown=(await load(nip)).map(x=>x.worksiteId);assert.equal(shown.length,3);assert.deepEqual(new Set(shown),new Set([extra,main,privateSite]));
  assert.equal((await load(nip)).find(x=>x.worksiteId===privateSite).acceptsWorkerApplications,false);
  assert.deepEqual(await load('123456321'),[]);
  assert.deepEqual(await load('1231231231'),[]);
 }finally{await db.close()}
});
