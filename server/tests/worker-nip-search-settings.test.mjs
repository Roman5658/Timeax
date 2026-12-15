import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [agency,factory,branch,hidden,privateOrg,archived,outsider]=[1,2,3,4,5,6,7].map(id);
const nip='8567346215';
test('worker opt-out independent of business visibility, hidden data and private claims',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
 CREATE SCHEMA timeax_core;
 CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,state text DEFAULT 'active',kind text,name text);
 CREATE TABLE timeax_core.company_nip_registry(organization_id uuid,nip text);
 CREATE TABLE timeax_core.company_location_cabinets(organization_id uuid,owner_organization_id uuid,archived_at timestamptz,directory_visible boolean,worker_applications_enabled boolean);
 CREATE TABLE timeax_core.company_location_invites(cabinet_id uuid,owner_organization_id uuid,claimed_at timestamptz,revoked_at timestamptz);
 CREATE TABLE timeax_core.worker_hidden_agencies(agency_id uuid PRIMARY KEY);
 CREATE TABLE timeax_core.factory_connection_profiles(organization_id uuid,directory_visible boolean,business_address text);
 CREATE TABLE timeax_core.memberships(organization_id uuid,role text,state text,identity_id uuid);
 CREATE TABLE timeax_core.identities(id uuid,active boolean);
 INSERT INTO timeax_core.organizations(id,kind,name) VALUES('${agency}','agency','Agency'),('${factory}','factory','Factory'),
 ('${branch}','agency','Branch'),('${hidden}','factory','Hidden branch'),('${privateOrg}','factory','Private unrecognized'),
 ('${archived}','agency','Closed branch');
 INSERT INTO timeax_core.company_location_cabinets VALUES
 ('${branch}','${agency}',NULL,true,true),('${hidden}','${factory}',NULL,false,false),('${archived}','${agency}',now(),true,true);
 INSERT INTO timeax_core.company_location_invites VALUES ('${branch}','${agency}',now(),NULL),('${hidden}','${factory}',now(),NULL),('${archived}','${agency}',now(),NULL);
 INSERT INTO timeax_core.company_nip_registry VALUES('${agency}','0854887919'),('${factory}','${nip}');
 INSERT INTO timeax_core.factory_connection_profiles VALUES('${factory}',false,'Fixture private address');
 INSERT INTO timeax_core.identities VALUES('${id(8)}',true);
 INSERT INTO timeax_core.memberships VALUES('${factory}','factory_admin','active','${id(8)}');
 `);
 await db.exec(await readFile(new URL('../operator/worker-nip-search-settings.sql',import.meta.url),'utf8'));
 const enabled=async(org)=>(await db.query('SELECT timeax_core.worker_nip_search_enabled($1) v',[org])).rows[0].v;
 const set=async(org,value)=>(await db.query('SELECT timeax_core.set_worker_nip_search($1,$2) v',[org,value])).rows[0].v;
 const factories=async()=>(await db.query('SELECT * FROM timeax_core.factory_worker_nip_candidates($1)',[nip])).rows;
 for(const x of [agency,factory,branch])assert.equal(await enabled(x),true);
 for(const x of [hidden,privateOrg,archived,outsider])assert.equal(await enabled(x),false);
 assert.deepEqual(await factories(),[{org_id:factory,org_name:'Factory',business_address:''}]);
 await set(factory,false);assert.deepEqual(await factories(),[]);
 await set(factory,true);assert.equal((await factories())[0].business_address,'');
 assert.equal(await set(agency,false),false);
 assert.equal((await db.query('SELECT * FROM timeax_core.worker_hidden_agencies')).rows.length,1);
 assert.equal(await set(agency,true),true);
 assert.equal((await db.query('SELECT * FROM timeax_core.worker_hidden_agencies')).rows.length,0);
 assert.equal(await set(hidden,true),true);
 assert.equal((await db.query('SELECT directory_visible v FROM timeax_core.company_location_cabinets WHERE organization_id=$1',[hidden])).rows[0].v,false);
 await set(branch,false);assert.equal(await enabled(branch),false);
 for(const x of [privateOrg,archived,outsider])await assert.rejects(set(x,true),e=>e.code==='42501');
 assert.equal((await db.query("SELECT has_function_privilege('authenticated','timeax_core.set_worker_nip_search(uuid,boolean)','EXECUTE') v")).rows[0].v,false);
 }finally{await db.close()}
});
