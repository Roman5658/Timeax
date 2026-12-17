import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createLeaderContactHandler,LEADER_CONTACT_ROLE,LEADER_CONTACT_SQL,LEADER_CONTACT_RPC} from '../lib/leader-contact.server.mjs';
import {isApprovedRpcOwner} from '../lib/scoped-pg.mjs';

const origin='https://timeax.pl',u=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('factory administrator sees the confirmed email only for their exact active leader and owned site',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api; CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,is_anonymous boolean DEFAULT false);
 CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text DEFAULT 'active');
 CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean DEFAULT true);
 CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
 CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
 CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,organization_kind text,identity_id uuid,role text,state text DEFAULT 'active');
 CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid,membership_id uuid,organization_id uuid,state text DEFAULT 'active',valid_from timestamptz DEFAULT now()-interval '1 day',valid_until timestamptz);
 INSERT INTO timeax_core.organizations(id,kind) VALUES ('${u(1)}','factory'),('${u(2)}','factory'),('${u(3)}','agency');
 INSERT INTO timeax_core.worksites(id,owner_organization_id) VALUES('${u(4)}','${u(1)}'),('${u(5)}','${u(2)}'),('${u(6)}','${u(1)}');
 INSERT INTO timeax_core.identity_issuers VALUES('${ISSUER}',true);
 INSERT INTO timeax_core.identities(id,issuer,subject) VALUES ('${u(11)}','${ISSUER}','${u(11)}'),('${u(12)}','${ISSUER}','${u(12)}'),('${u(13)}','${ISSUER}','${u(13)}'),('${u(14)}','${ISSUER}','${u(14)}');
 INSERT INTO timeax_core.memberships(id,organization_id,organization_kind,identity_id,role) VALUES
  ('${u(21)}','${u(1)}','factory','${u(11)}','factory_admin'),
  ('${u(22)}','${u(1)}','factory','${u(12)}','team_leader'),
  ('${u(23)}','${u(2)}','factory','${u(13)}','factory_admin'),
  ('${u(24)}','${u(3)}','agency','${u(14)}','agency_admin');
 INSERT INTO timeax_core.worksite_membership_grants(worksite_id,membership_id,organization_id) VALUES ('${u(4)}','${u(22)}','${u(1)}');
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('${u(12)}','leader@example.test',now());
 `);
 await db.exec('BEGIN;'+await readFile(new URL('../operator/factory-leader-contact.sql',import.meta.url),'utf8')+'COMMIT;');
 assert.equal(isApprovedRpcOwner(LEADER_CONTACT_RPC,'postgres',LEADER_CONTACT_ROLE),true);
 assert.equal(isApprovedRpcOwner(LEADER_CONTACT_RPC,'postgres','timeax_billing_profile_login'),false);
 await db.exec('SET SESSION AUTHORIZATION timeax_leader_contact_login');
 const call=(actor,parts=[1,4,22],headers={},method='GET')=>createLeaderContactHandler({
  origin, lane:{query:(q,a)=>{assert.equal(q,LEADER_CONTACT_SQL);return db.query(q,a);}},
  resolveSession:async()=>actor?{issuer:ISSUER,subject:u(actor),state:'verified',isAnonymous:false,emailConfirmed:true,isActive:async()=>true,expiresAt:Date.now()+10000}:null,
 })(new Request(origin+'/api/leader-contact/'+parts.map(u).join('/'),{headers,method}));
 assert.equal((await call(0)).status,401);
 for(const actor of [12,13,14])assert.equal((await call(actor)).status,403);
 assert.equal((await call(11,[1,5,22])).status,403);
 assert.equal((await call(11,[1,6,22])).status,403);
 assert.equal((await call(11,[1,4,21])).status,403);
 assert.equal((await call(11,[1,4,22],{'x-role':'factory_admin'})).status,403);
 assert.equal((await call(11,[1,4,22],{},'POST')).status,405);
 const good=await call(11);assert.equal(good.status,200);assert.equal(good.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(await good.json(),{organizationId:u(1),siteId:u(4),leaderId:u(22),email:'leader@example.test'});
 await assert.rejects(db.query('SELECT email FROM auth.users'),{code:'42501'});
 await db.exec('SET SESSION AUTHORIZATION postgres');
 await db.query('UPDATE auth.users SET email_confirmed_at=NULL WHERE id=$1',[u(12)]);
 await db.exec('SET SESSION AUTHORIZATION timeax_leader_contact_login');
 assert.equal((await (await call(11)).json()).email,null);
 await db.exec('SET SESSION AUTHORIZATION postgres');
 await db.query("UPDATE timeax_core.worksite_membership_grants SET valid_until=now()-interval '1 second'");
 await db.exec('SET SESSION AUTHORIZATION timeax_leader_contact_login');
 assert.equal((await call(11)).status,403);
});
