import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
const make=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const root=make(1),branch=make(2),self=make(3),factory=make(4),rootSite=make(11),branchSite=make(12),selfSite=make(13),factorySite=make(14);
const rootAdmin=make(21),branchAdmin=make(22),selfAdmin=make(23),worker=make(24),factoryAdmin=make(25);
const issuer='https://rohgpgogsdtiltbocdao.supabase.co/auth/v1';
test('exact admins can separately set worker discovery and consent to public business addresses, with provenance',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api; CREATE SCHEMA auth;
   CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz NOT NULL DEFAULT statement_timestamp(),is_anonymous boolean DEFAULT false,banned_until timestamptz,deleted_at timestamptz);
   CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identity_id uuid,organization_id uuid,role text,state text DEFAULT 'active');
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,name text DEFAULT 'Workplace',state text DEFAULT 'active',kind text DEFAULT 'agency');
   CREATE TABLE timeax_core.company_nip_registry(nip text PRIMARY KEY,organization_id uuid NOT NULL);
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,name text DEFAULT 'Office',active boolean DEFAULT true,UNIQUE(owner_organization_id,id));
   CREATE TABLE timeax_core.company_location_cabinets(organization_id uuid,owner_organization_id uuid,worksite_id uuid,archived_at timestamptz,
    directory_visible boolean DEFAULT true,worker_applications_enabled boolean DEFAULT true,label text DEFAULT 'Branch',city text DEFAULT 'Torun',postal_code text DEFAULT '87-100',street_address text DEFAULT 'Street 2');
   CREATE TABLE timeax_core.company_location_invites(cabinet_id uuid,owner_organization_id uuid,claimed_at timestamptz,revoked_at timestamptz);
   CREATE TABLE timeax_core.public_worker_nip_locations(organization_id uuid,worksite_id uuid,label text,public_address text,published_at timestamptz DEFAULT statement_timestamp(),PRIMARY KEY(organization_id,worksite_id));
   CREATE TABLE timeax_core.worker_hidden_agencies(agency_id uuid PRIMARY KEY);
   CREATE TABLE timeax_core.factory_connection_profiles(organization_id uuid,business_address text,directory_visible boolean);
   INSERT INTO timeax_core.organizations(id,kind) VALUES('${root}','agency'),('${branch}','agency'),('${self}','agency'),('${factory}','factory');
   INSERT INTO timeax_core.company_nip_registry VALUES('1234563218','${root}'),('5260250274','${factory}');
   INSERT INTO timeax_core.worksites(id,owner_organization_id) VALUES('${rootSite}','${root}'),('${branchSite}','${branch}'),('${selfSite}','${self}'),('${factorySite}','${factory}');
   INSERT INTO timeax_core.company_location_cabinets(organization_id,owner_organization_id,worksite_id) VALUES('${branch}','${root}','${branchSite}'),('${self}','${root}','${selfSite}');
   INSERT INTO timeax_core.company_location_invites(cabinet_id,owner_organization_id,claimed_at) VALUES('${branch}','${root}',statement_timestamp());
   INSERT INTO timeax_core.identity_issuers(issuer) VALUES('${issuer}');
   INSERT INTO auth.users(id) VALUES('${rootAdmin}'),('${branchAdmin}'),('${selfAdmin}'),('${worker}'),('${factoryAdmin}');
   INSERT INTO timeax_core.identities(id,issuer,subject) SELECT id,'${issuer}',id::text FROM auth.users;
   INSERT INTO timeax_core.memberships(identity_id,organization_id,role) VALUES
    ('${rootAdmin}','${root}','agency_admin'),('${branchAdmin}','${branch}','agency_admin'),('${selfAdmin}','${self}','agency_admin'),('${worker}','${root}','worker'),('${factoryAdmin}','${factory}','factory_admin');
  `);
  await db.exec(await readFile(new URL('../operator/worker-nip-search-settings.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../operator/public-worker-nip-management.sql',import.meta.url),'utf8'));
  const acl=(await db.query("SELECT has_table_privilege('timeax_nip_management_login','timeax_core.public_worker_nip_locations','UPDATE') AS writer")).rows[0];assert.equal(acl.writer,false);
  await db.exec('SET SESSION AUTHORIZATION timeax_nip_management_login');
  const act=async (subject,action,input)=> (await db.query('SELECT timeax_api.public_worker_nip_manage($1,$2,$3,$4::jsonb) result',[issuer,subject,action,input])).rows[0].result;
  const get=(subject,organizationId)=>act(subject,'get',{organizationId});
  const publish=(subject,organizationId,worksiteId,address='Business Street 1',confirmed=true)=>act(subject,'publish',{organizationId,worksiteId,address,confirmed});
  assert.equal((await get(rootAdmin,root)).sites[0].published,false);
  assert.equal((await get(branchAdmin,branch)).sites[0].fixedAddress,true);
  assert.equal((await get(factoryAdmin,factory)).sites[0].published,false);
  assert.equal((await get(selfAdmin,self)).publicEligible,false);
  await assert.rejects(get(worker,root),e=>e.code==='42501');
  await assert.rejects(get(rootAdmin,branch),e=>e.code==='42501');
  await assert.rejects(publish(rootAdmin,root,branchSite),e=>e.code==='42501');
  await assert.rejects(publish(selfAdmin,self,selfSite),e=>e.code==='42501');
  await assert.rejects(publish(rootAdmin,root,rootSite,'Business Street 1',false),e=>e.code==='22023');
  await assert.rejects(publish(branchAdmin,branch,branchSite,'Made-up address'),e=>e.code==='22023');
  assert.equal((await publish(rootAdmin,root,rootSite)).sites[0].published,true);
  assert.equal((await publish(branchAdmin,branch,branchSite,'Street 2, 87-100 Torun')).sites[0].published,true);
  assert.equal((await publish(factoryAdmin,factory,factorySite)).sites[0].published,true);
  const hidden=await act(rootAdmin,'worker-search',{organizationId:root,enabled:false});
  assert.equal(hidden.workerSearchEnabled,false);assert.equal(hidden.sites[0].published,true);
  const removed=await act(rootAdmin,'unpublish',{organizationId:root,worksiteId:rootSite});
  assert.equal(removed.workerSearchEnabled,false);assert.equal(removed.sites[0].published,false);
 }finally{await db.close()}
});
