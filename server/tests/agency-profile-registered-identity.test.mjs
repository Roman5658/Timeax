import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
const make=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const root=make(1),branch=make(2),privateBranch=make(3),noNip=make(4);
const rootAdmin=make(21),branchAdmin=make(22),privateAdmin=make(23),worker=make(24),noNipAdmin=make(25);
const issuer='https://rohgpgogsdtiltbocdao.supabase.co/auth/v1', nip='1234563218';
test('agency settings show exact canonical and inherited identifiers and preserve scoped address writes',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN; CREATE ROLE timeax_agency_profile_login NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
   CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identity_id uuid,organization_id uuid,role text,state text DEFAULT 'active');
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,name text DEFAULT 'Agency',state text DEFAULT 'active',kind text DEFAULT 'agency',self_reported_nip text);
   CREATE TABLE timeax_core.company_nip_registry(nip text PRIMARY KEY,organization_id uuid NOT NULL);
   CREATE TABLE timeax_core.company_location_cabinets(organization_id uuid,owner_organization_id uuid,archived_at timestamptz,
    city text DEFAULT 'Toruń',postal_code text DEFAULT '87-100',street_address text DEFAULT 'Adres 2');
   CREATE TABLE timeax_core.company_private_location_signups(organization_id uuid,nip text,superseded_at timestamptz,
    city text DEFAULT 'Chełmża',postal_code text DEFAULT '87-140',street_address text DEFAULT 'Adres 3');
   CREATE TABLE timeax_core.agency_verified_nips(agency_id uuid,nip text,active boolean,verified_at timestamptz);
   CREATE TABLE timeax_core.self_service_agencies(organization_id uuid,nip_claim text);
   CREATE TABLE timeax_core.agency_contact_settings(organization_id uuid PRIMARY KEY,address text,contact_email text);
   INSERT INTO timeax_core.organizations(id) VALUES('${root}'),('${branch}'),('${privateBranch}'),('${noNip}');
   INSERT INTO timeax_core.company_nip_registry VALUES('${nip}','${root}');
   INSERT INTO timeax_core.company_location_cabinets(organization_id,owner_organization_id) VALUES('${branch}','${root}');
   INSERT INTO timeax_core.company_private_location_signups(organization_id,nip) VALUES('${privateBranch}','${nip}');
   INSERT INTO timeax_core.agency_contact_settings VALUES('${root}','Company address','billing@example.test');
   INSERT INTO timeax_core.identity_issuers(issuer) VALUES('${issuer}');
   INSERT INTO timeax_core.identities(id,issuer,subject) SELECT x,'${issuer}',x::text FROM unnest(ARRAY['${rootAdmin}'::uuid,'${branchAdmin}'::uuid,'${privateAdmin}'::uuid,'${worker}'::uuid,'${noNipAdmin}'::uuid]) x;
   INSERT INTO timeax_core.memberships(identity_id,organization_id,role) VALUES
    ('${rootAdmin}','${root}','agency_admin'),('${branchAdmin}','${branch}','agency_admin'),('${privateAdmin}','${privateBranch}','agency_admin'),
    ('${noNipAdmin}','${noNip}','agency_admin'),('${worker}','${root}','worker');
  `);
  const base=await readFile(new URL('../operator/agency-settings.sql',import.meta.url),'utf8');
  await db.exec(base.slice(base.indexOf('CREATE OR REPLACE FUNCTION'),base.indexOf('REVOKE ALL ON FUNCTION')));
  await db.exec('REVOKE ALL ON FUNCTION timeax_api.agency_profile(text,text,uuid,text) FROM PUBLIC; GRANT USAGE ON SCHEMA timeax_api TO timeax_agency_profile_login; GRANT EXECUTE ON FUNCTION timeax_api.agency_profile(text,text,uuid,text) TO timeax_agency_profile_login;');
  await db.exec(await readFile(new URL('../operator/agency-profile-registered-identity.sql',import.meta.url),'utf8'));
  const sha=(await db.query("SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_api.agency_profile(text,text,uuid,text)'::regprocedure),'UTF8')),'hex') AS sha")).rows[0].sha;
  console.log('candidate agency profile SHA-256:',sha);
  await db.exec('SET SESSION AUTHORIZATION timeax_agency_profile_login');
  const get=async (subject,org,draft=null)=>(await db.query('SELECT timeax_api.agency_profile($1,$2,$3,$4) result',[issuer,subject,org,draft===null?null:JSON.stringify(draft)])).rows[0].result;
  assert.equal((await get(rootAdmin,root)).nip,nip);
  assert.equal((await get(rootAdmin,root)).address,'Company address');
  const invited=await get(branchAdmin,branch);
  assert.equal(invited.nip,nip);
  assert.equal(invited.registeredAddress,'Adres 2, 87-100 Toruń');
  assert.equal(invited.address,'');
  const self=await get(privateAdmin,privateBranch);
  assert.equal(self.nip,nip);assert.equal(self.registeredAddress,'Adres 3, 87-140 Chełmża');
  assert.equal((await get(noNipAdmin,noNip)).nip,null);
  await assert.rejects(get(worker,root),e=>e.code==='42501');
  await assert.rejects(get(rootAdmin,branch),e=>e.code==='42501');
  const saved=await get(branchAdmin,branch,{action:'save-profile',name:'Branch Agency',address:'Business address',contactEmail:'branch@example.test'});
  assert.equal(saved.nip,nip);assert.equal(saved.address,'Business address');
  assert.equal(saved.registeredAddress,'Adres 2, 87-100 Toruń');
  for(const address of ['', '   ']) await assert.rejects(get(branchAdmin,branch,{action:'save-profile',name:'Branch Agency',address,contactEmail:'branch@example.test'}),e=>e.code==='22023');
  const current=await get(branchAdmin,branch);
  assert.equal(current.address,'Business address');assert.equal(current.registeredAddress,'Adres 2, 87-100 Toruń');
  const renamed=await get(noNipAdmin,noNip,{action:'save-name',name:'Old client'});
  assert.equal(renamed.name,'Old client');assert.equal(renamed.address,'');
 }finally{await db.close()}
});
