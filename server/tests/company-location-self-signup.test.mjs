import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createAgencyOnboardingRoutes} from '../lib/agency-onboarding.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const org=i=>'08000000-0000-4000-8000-'+String(i).padStart(12,'0');
const nip='1234567883', factoryNip='9876543210', termsVersion='2026-11-27';
const detail={kind:'agency',name:'Private branch',siteName:'Branch site',nip,city:'Toruń',postalCode:'87-100',streetAddress:'ul. Szeroka 7/2',termsVersion};
test('self-registered address is private, isolated, repeatable and cannot block an authorized invitation',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
   CREATE SCHEMA timeax_core;CREATE SCHEMA timeax_api;
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text,name text,state text DEFAULT 'active',self_signup_terms_version text,self_signup_terms_accepted_at timestamptz);
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_organization_id uuid,name text,UNIQUE(owner_organization_id,id));
   CREATE TABLE timeax_core.company_nip_registry(nip text PRIMARY KEY,organization_id uuid);
   CREATE TABLE timeax_core.company_location_cabinets(organization_id uuid PRIMARY KEY,owner_organization_id uuid,city text,postal_code text,street_address text);
   CREATE TABLE timeax_core.agency_contact_settings(organization_id uuid,address text);
   CREATE TABLE timeax_core.factory_connection_profiles(organization_id uuid,business_address text);
   CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),issuer text,subject text,active boolean DEFAULT true,UNIQUE(issuer,subject));
   CREATE TABLE timeax_core.memberships(organization_id uuid,organization_kind text,identity_id uuid,role text,state text DEFAULT 'active');
   CREATE TABLE timeax_core.self_service_agencies(identity_id uuid,organization_id uuid,nip_claim text,terms_version text,terms_accepted_at timestamptz);
   INSERT INTO timeax_core.organizations(id,kind,name) VALUES('${org(1)}','agency','Existing agency'),('${org(2)}','factory','Existing factory');
   INSERT INTO timeax_core.company_nip_registry VALUES('${nip}','${org(1)}'),('${factoryNip}','${org(2)}');
   INSERT INTO timeax_core.agency_contact_settings VALUES('${org(1)}','ul. Szeroka 1, Toruń');
   INSERT INTO timeax_core.identity_issuers VALUES('${ISSUER}',true);
  `);
  await db.exec(await readFile(new URL('../operator/company-location-self-signup.sql',import.meta.url),'utf8'));
  const invoke=(subject,input)=>db.transaction(async tx=>{
   await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_location_self_signup_login');
   const r=(await tx.query("SELECT timeax_api.company_location_self_signup($1,$2,$3::jsonb) AS result",[ISSUER,subject,JSON.stringify(input)])).rows[0].result;
   await tx.exec('SET SESSION AUTHORIZATION postgres');
   return r;
  });
  const result=await invoke(org(3),detail);
  assert.notEqual(result.organizationId,org(1));
  assert.deepEqual(await invoke(org(3),{...detail,streetAddress:'  Ulica SZEROKA  7/2 '}),result);
  await assert.rejects(invoke(org(4),{...detail,city:'TORUŃ',streetAddress:'Szeroka 7/2'}),{code:'23505'});
  await assert.rejects(invoke(org(4),{...detail,streetAddress:'Szeroka 1'}),{code:'23505'});
  const another=await invoke(org(4),{...detail,streetAddress:'uL. Szeroka 7/3'});
  assert.notEqual(another.organizationId,result.organizationId);
  const production=await invoke(org(5),{...detail,kind:'factory',nip:factoryNip});
  assert.notEqual(production.organizationId,org(2));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM timeax_core.company_location_cabinets')).rows[0].n,0);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM timeax_core.memberships WHERE organization_id IN ($1,$2)",[org(1),org(2)])).rows[0].n,0);
  await db.query("INSERT INTO timeax_core.company_location_cabinets VALUES($1,$2,'TORUŃ','87-100','ulica Szeroka 7/2')",[org(6),org(1)]);
  assert.equal((await db.query("SELECT superseded_at IS NOT NULL AS replaced FROM timeax_core.company_private_location_signups WHERE organization_id=$1",[result.organizationId])).rows[0].replaced,true);
  await assert.rejects(invoke(org(7),detail),{code:'23505'});
 }finally{await db.close();}
});
test('existing signup requests a distinct address after duplicate NIP and finishes under ordinary onboarding',async()=>{
 const origin='https://timeax.pl';
 const session={issuer:ISSUER,subject:org(10),emailConfirmed:true,isAnonymous:false,flow:'registration',credential:{},passwordSet:false};
 let passwords=0, ordinary=0, creates=0, rotate=0;
 const err=Object.assign(Error('duplicate'),{code:'23505',constraint:'company_nip_registry_pkey'});
 const route=createAgencyOnboardingRoutes({origin,provider:{passwordLogin:async()=>null,setPassword:async()=>{passwords++;return true}},
  store:{get:async()=>null,create:async()=>{ordinary++;throw err}},branchSignupStore:async(actor,input)=>{
   creates++;assert.equal(actor.subject,session.subject);
   assert.deepEqual(input,{kind:'agency',name:'Private branch',siteName:'Private branch',nip,termsVersion,city:'Toruń',postalCode:'87-100',streetAddress:'Szeroka 7/2'});
   return org(10);
  },readSession:async()=>session,isActive:async()=>true,issueSession:async()=>{rotate++;return 'session=fixture'},rotateOnComplete:true});
 const request=body=>route.handler(new Request(origin+'/api/timeax/agency/setup',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 const base={agencyName:'Private branch',nip,termsVersion};
 const one=await request({...base,password:'fixture-only-Password77'});assert.equal(one.status,409);
 assert.deepEqual(await one.json(),{error:'location-address-required'});
 const two=await request({...base,locationAddress:{city:'Toruń',postalCode:'87100',streetAddress:'Szeroka 7/2'}});
 assert.equal(two.status,200);assert.deepEqual(await two.json(),{state:'ready',organizationId:org(10)});
 assert.deepEqual([passwords,ordinary,creates,rotate],[1,1,1,1]);
});
