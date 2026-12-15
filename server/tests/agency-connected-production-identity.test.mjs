import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createAgencyProfileStore} from '../lib/agency-profile.mjs';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const issuer='https://rohgpgogsdtiltbocdao.supabase.co/auth/v1';
const exactProfileFixture=process.env.TIMEAX_CONNECTED_PROFILE_SQL;
test('exact connected location metadata: no cross-agency, hidden, multi-site or parent fallback',{skip:!exactProfileFixture},async()=>{
 const db=new PGlite(),a=id(1),b=id(2),r=id(3),branch=id(4),main=id(5),other=id(6),child=id(7),rootOther=id(8);
 try{
 await db.exec(`
 CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
 CREATE ROLE timeax_agency_profile_login NOLOGIN;
 CREATE SCHEMA timeax_core;CREATE SCHEMA timeax_api;GRANT USAGE ON SCHEMA timeax_api TO timeax_agency_profile_login;
 CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text DEFAULT 'active',name text,self_reported_nip text);
 CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,name text,active boolean DEFAULT true);
 CREATE TABLE timeax_core.factory_connection_requests(worksite_id uuid,factory_id uuid,agency_id uuid,state text DEFAULT 'active');
 CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,owner_organization_id uuid,organization_id uuid,state text DEFAULT 'active');
 CREATE TABLE timeax_core.company_nip_registry(organization_id uuid PRIMARY KEY,nip text);
 CREATE TABLE timeax_core.company_location_cabinets(organization_id uuid PRIMARY KEY,owner_organization_id uuid,worksite_id uuid,organization_kind text,city text,postal_code text,street_address text,archived_at timestamptz,directory_visible boolean);
 CREATE TABLE timeax_core.factory_connection_profiles(organization_id uuid PRIMARY KEY,directory_visible boolean,business_address text);
 CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
 CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
 CREATE TABLE timeax_core.memberships(organization_id uuid,identity_id uuid,role text,state text DEFAULT 'active');
 CREATE TABLE timeax_core.agency_worksite_preferences(organization_id uuid,worksite_id uuid,alias text,address text,description text,planned_time_mode text);
 INSERT INTO timeax_core.organizations(id,kind,name,self_reported_nip) VALUES ('${a}','agency','Agency A',NULL),('${b}','agency','Agency B',NULL),('${r}','factory','Root','1234567883'),('${branch}','factory','Branch',NULL),('${rootOther}','factory','Unrelated','4567890123');
 INSERT INTO timeax_core.worksites(id,owner_organization_id,name) VALUES ('${main}','${r}','Main site'),('${child}','${branch}','Child site');
 INSERT INTO timeax_core.factory_connection_requests(worksite_id,factory_id,agency_id) VALUES ('${main}','${r}','${a}'),('${child}','${branch}','${a}'),('${child}','${branch}','${b}');
 INSERT INTO timeax_core.worksite_organization_grants(worksite_id,owner_organization_id,organization_id) VALUES ('${main}','${r}','${a}'),('${child}','${branch}','${a}');
 INSERT INTO timeax_core.company_nip_registry VALUES ('${r}','1234567883');
 INSERT INTO timeax_core.factory_connection_profiles VALUES ('${r}',true,'Root address');
 INSERT INTO timeax_core.company_location_cabinets VALUES ('${branch}','${r}','${child}','factory','Child City','81-001','Child street 3',NULL,true);
 INSERT INTO timeax_core.identities(id,issuer,subject) VALUES ('${id(9)}','${issuer}','${id(10)}');
 INSERT INTO timeax_core.identity_issuers(issuer) VALUES ('${issuer}');
 INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES ('${a}','${id(9)}','agency_admin');
 INSERT INTO timeax_core.agency_worksite_preferences VALUES ('${a}','${child}','Alias','Note address','A note',NULL);
 `);
 await db.exec(await readFile(exactProfileFixture,'utf8'));
 await db.exec('GRANT EXECUTE ON FUNCTION timeax_api.agency_profile(text,text,uuid,text) TO timeax_agency_profile_login');
 await db.exec(await readFile(new URL('../operator/agency-connected-production-identity.sql',import.meta.url),'utf8'));
 const get=(agency,factory,site)=>db.query('SELECT timeax_core.agency_connected_production_identity($1,$2,$3) AS x',[agency,factory,site]).then(q=>q.rows[0].x);
 assert.deepEqual(await get(a,r,main),{nip:'1234567883',address:'Root address',addressKind:'organization'});
 assert.deepEqual(await get(a,branch,child),{nip:'1234567883',address:'Child street 3, 81-001 Child City',addressKind:'location'});
 const through=await db.transaction(async x=>{
  await x.exec('SET LOCAL SESSION AUTHORIZATION timeax_agency_profile_login');
  const v=(await x.query('SELECT timeax_api.agency_profile($1,$2,$3,$4) AS x',[issuer,id(10),a,JSON.stringify({action:'get-site',worksiteId:child})])).rows[0].x;
  await x.exec('SET SESSION AUTHORIZATION postgres');
  return v;
 });
 assert.equal(through.productionIdentity.address,'Child street 3, 81-001 Child City');
 assert.equal(through.address,'Note address');
 assert.equal(await get(a,r,child),null);
 assert.equal(await get(b,branch,child),null);
 await db.query('UPDATE timeax_core.company_location_cabinets SET directory_visible=false WHERE organization_id=$1',[branch]);
 assert.equal(await get(a,branch,child),null);
 await db.query('UPDATE timeax_core.factory_connection_profiles SET directory_visible=false WHERE organization_id=$1',[r]);
 assert.equal(await get(a,r,main),null);
 await db.query('UPDATE timeax_core.factory_connection_profiles SET directory_visible=true WHERE organization_id=$1',[r]);
 await db.query("INSERT INTO timeax_core.worksites(id,owner_organization_id,name) VALUES($1,$2,'Other')",[other,r]);
 assert.equal(await get(a,r,main),null);
 assert.equal(await get(a,r,other),null);
 assert.equal((await db.query("SELECT has_function_privilege('authenticated','timeax_core.agency_connected_production_identity(uuid,uuid,uuid)','EXECUTE') AS x")).rows[0].x,false);
 }finally{await db.close();}
});

test('wire shape preserves legacy output and never labels an agency note as production data',async()=>{
 const company={nip:'1234567883',address:'Site A',addressKind:'location'};
 const v={organizationId:id(1),worksiteId:id(2),connected:true,name:'Alias',address:'Agency note',description:'',plannedTimeMode:null};
 const read=value=>createAgencyProfileStore({query:async()=>({rows:[{value}]})}).get({},id(1),{worksiteId:id(2)});
 assert.deepEqual(await read(v),v);
 assert.deepEqual(await read({...v,productionIdentity:company}),{...v,productionIdentity:company});
 await assert.rejects(read({...v,connected:false,productionIdentity:company}));
 await assert.rejects(read({...v,productionIdentity:{...company,hidden:'should not pass'}}));
});
