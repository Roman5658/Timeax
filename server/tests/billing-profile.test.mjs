import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createBillingProfileHandler,BILLING_PROFILE_ROLE,BILLING_PROFILE_RPC,BILLING_PROFILE_SQL} from '../lib/billing-profile.server.mjs';
import {isApprovedRpcOwner} from '../lib/scoped-pg.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const origin='https://timeax.pl',uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const form={name:'Spółka Próbna',nip:'526-025-02-74',street:'ul. Przykładowa 10',postalCode:'00123',city:'Warszawa',email:'ksiegowosc@example.test'};
test('private billing settings persist exact buyer details without changing worker/profile data',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
 CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text DEFAULT 'active',nip text,name text);
 CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
 CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
 CREATE TABLE timeax_core.memberships(organization_id uuid,identity_id uuid,role text,state text DEFAULT 'active');
 INSERT INTO timeax_core.organizations(id,kind,nip,name) VALUES ('${uuid(1)}','agency','5260250274','Agency'),('${uuid(2)}','agency','5260250274','Sibling'),('${uuid(3)}','factory','5260250274','Factory');
 INSERT INTO timeax_core.identity_issuers VALUES('${ISSUER}',true);
 INSERT INTO timeax_core.identities(id,issuer,subject) VALUES ('${uuid(11)}','${ISSUER}','${uuid(11)}'),('${uuid(12)}','${ISSUER}','${uuid(12)}'),('${uuid(13)}','${ISSUER}','${uuid(13)}');
 INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES ('${uuid(1)}','${uuid(11)}','agency_admin'),('${uuid(1)}','${uuid(12)}','worker'),('${uuid(3)}','${uuid(13)}','factory_admin');
 `);
 await db.exec('BEGIN;'+await readFile(new URL('../operator/billing-profile.sql',import.meta.url),'utf8')+'COMMIT;');
 assert.equal(isApprovedRpcOwner(BILLING_PROFILE_RPC,'postgres',BILLING_PROFILE_ROLE),true);
 assert.equal(isApprovedRpcOwner(BILLING_PROFILE_RPC,'postgres','timeax_account_admin_login'),false);
 await db.exec('SET SESSION AUTHORIZATION timeax_billing_profile_login');
 await assert.rejects(db.query('SELECT profile FROM timeax_core.billing_profiles'),{code:'42501'});
 const make=(user,group=1,body,from=origin,headers={})=>createBillingProfileHandler({
  origin,lane:{query:(q,a)=>{assert.equal(q,BILLING_PROFILE_SQL);return db.query(q,a);}},
  resolveSession:async()=>user?{issuer:ISSUER,subject:uuid(user),state:'verified',isAnonymous:false,emailConfirmed:true,isActive:async()=>true,expiresAt:Date.now()+10000}:null,
 })(new Request(origin+'/api/billing-profile/'+uuid(group),body?{
  method:'POST',headers:{origin:from,'content-type':'application/json',...headers},body:JSON.stringify(body)
 }:{headers}));
 assert.equal((await make(0)).status,401);
 assert.equal((await make(12)).status,403);
 assert.equal((await make(11,2)).status,403);
 assert.equal((await make(13,1)).status,403);
 assert.deepEqual(await (await make(11)).json(),{organizationId:uuid(1),revision:0,profile:null});
 const body={revision:0,profile:form};
 assert.equal((await make(11,1,body,'https://different.test')).status,403);
 assert.equal((await make(11,1,body,origin,{'x-role':'agency_admin'})).status,403);
 assert.equal((await make(11,1,{...body,profile:{...form,nip:'1111111111'}})).status,400);
 const saved=await make(11,1,body);
 assert.equal(saved.status,200);
 assert.equal(saved.headers.get('cache-control'),'private, no-store');
 const p=await saved.json();
 assert.deepEqual(p,{organizationId:uuid(1),revision:1,profile:{...form,nip:'5260250274',postalCode:'00-123'}});
 assert.deepEqual(await (await make(11)).json(),p);
 assert.equal((await make(11,1,body)).status,409);
 assert.equal((await make(13,3,{revision:0,profile:{...form,email:''}})).status,200);
 assert.equal((await (await make(13,3)).json()).profile.email,'');
 assert.equal((await (await make(11)).json()).profile.email,form.email);
 await db.exec('SET SESSION AUTHORIZATION postgres');
 assert.equal((await db.query('SELECT name FROM timeax_core.organizations WHERE id=$1',[uuid(1)])).rows[0].name,'Agency');
 await db.exec('SET SESSION AUTHORIZATION authenticated');
 await assert.rejects(db.query(BILLING_PROFILE_SQL,[uuid(1),ISSUER,uuid(11),null,null]),{code:'42501'});
});
