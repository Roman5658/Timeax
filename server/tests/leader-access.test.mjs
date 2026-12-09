import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createLeaderAccess} from '../lib/leader-access.server.mjs';
import {createPublicEmailRoutes} from '../lib/public-email-routes.mjs';

const origin='https://timeax.pl';
const leader='11111111-1111-4111-8111-111111111111',admin='22222222-2222-4222-8222-222222222222',
 factory='33333333-3333-4333-8333-333333333333',site='44444444-4444-4444-8444-444444444444',
 agency='55555555-5555-4555-8555-555555555555',outside='66666666-6666-4666-8666-666666666666',
 adminIdentity='77777777-7777-4777-8777-777777777777',adminMembership='88888888-8888-4888-8888-888888888888';
const email='foreman@example.test',initialPassword='fixture-only-initial-password',privatePassword='fixture-only-distinct-password';
const prepared={email,initialPassword,organizationId:factory,worksiteId:site,startsOn:'2026-12-09'};
const actor=(subject=leader,address=email)=>({state:'verified',issuer:ISSUER,subject,email:address,emailConfirmed:true,isAnonymous:false,expiresAt:100,leaderPasswordFresh:true,isActive:async()=>true});
const req=(route,body,headers={})=>new Request(origin+route,{method:body===undefined?'GET':'POST',
 headers:{Origin:origin,...headers,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
const api='/api/leader-access/',reset='/api/timeax/auth/public/password-reset/';
const cookie=r=>r.headers.getSetCookie().find(s=>s.includes('reset-challenge=')).split(';')[0];

test('preparation and activation require the appropriate authenticated session and only send tagged secrets to the database',async()=>{
 const calls=[];let session=actor(admin,'factory@example.test');
 const lane={async query(_,args){calls.push(args);return {rows:[{value:args[2]==='prepare'?{state:'prepared'}:{membershipId:leader,worksiteId:site}}]}}};
 const svc=createLeaderAccess({origin,lane,pepper:Buffer.alloc(32,123),now:()=>1});
 const h=svc.handler(async()=>session);
 assert.equal((await h(req(api+'prepare',prepared,{Origin:'https://outside.invalid'}))).status,403);
 assert.equal((await h(req(api+'prepare',{...prepared,role:'factory_admin'}))).status,400);
 assert.equal((await h(req(api+'prepare',prepared))).status,200);
 session={...actor(),leaderPasswordFresh:false};
 assert.equal((await h(req(api+'activate',{initialPassword}))).status,428);
 session=actor(outside,'outsider@example.test');
 assert.equal((await h(req(api+'activate',{initialPassword}))).status,200); // fake DB returns success; compare binding.
 session=actor();
 assert.equal((await h(req(api+'activate',{initialPassword}))).status,200);
 const payloads=calls.map(a=>JSON.parse(a[3]));
 assert.equal(payloads[0].accessTag,payloads[2].accessTag);
 assert.notEqual(payloads[0].accessTag,payloads[1].accessTag);
 assert.equal(payloads[0].emailTag,payloads[2].emailTag);
 assert.doesNotMatch(JSON.stringify(calls),/fixture-only|example\.test/);
});

test('first password setup requires initial code and real email proof, prevents using initial as personal password',async()=>{
 let time=1;const sends=[],writes=[];
 const handler=createPublicEmailRoutes({origin,otpLength:6,tagKey:Buffer.alloc(32,12),now:()=>time,admitSend:()=>true,
  issueIdentitySession:()=>assert.fail('Reset should not sign in automatically'),allowNewLeaderIdentity:async(a,b)=>a===email&&b===initialPassword,
  provider:{async requestCode(a,flow){sends.push([a,flow]);return flow==='registration'},async requestLeaderSetupCode(a){sends.push([a,'login'],[a,'registration']);return true},async verifyCode(a,code){return code==='111222'?actor(leader,a):null},
   async setPassword(_,p){writes.push(p);return true}}});
 const bad=await handler(req(reset+'start',{email,initialPassword:'incorrect-initial-password'}));
 assert.equal(bad.status,202);assert.deepEqual(sends,[]);
 time+=61_000;
 const start=await handler(req(reset+'start',{email,initialPassword}));assert.equal(start.status,202);
 assert.deepEqual(sends,[[email,'login'],[email,'registration']]);
 assert.equal((await handler(req(reset+'complete',{password:privatePassword},{Cookie:cookie(start)}))).status,401);
 const proof=await handler(req(reset+'verify',{code:'111222'},{Cookie:cookie(start)}));assert.equal(proof.status,200);
 assert.equal((await handler(req(reset+'complete',{password:initialPassword},{Cookie:cookie(proof)}))).status,400);
 assert.equal(writes.length,0);
 assert.equal((await handler(req(reset+'complete',{password:privatePassword},{Cookie:cookie(proof)}))).status,200);
 assert.deepEqual(writes,[privatePassword]);
});

test('database creates one exact scoped role only after activation and revalidates original factory and agency scope',async()=>{
 const db=new PGlite();await db.waitReady;
 try{
  await db.exec([
   'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE timeax_factory_setup_login LOGIN NOINHERIT;',
   'CREATE ROLE timeax_leader_access_login LOGIN NOINHERIT; CREATE ROLE timeax_factory_setup_owner NOLOGIN;',
   'CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;',
   'GRANT USAGE ON SCHEMA timeax_core TO timeax_factory_setup_owner; GRANT USAGE,CREATE ON SCHEMA timeax_api TO timeax_factory_setup_owner;',
   'CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),issuer text,subject text,active boolean DEFAULT true,UNIQUE(issuer,subject));',
   'CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text);',
   'CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,organization_kind text,identity_id uuid,role text,state text DEFAULT \'active\',UNIQUE(organization_id,identity_id));',
   'CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean);',
   'CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,owner_organization_id uuid,organization_id uuid,state text);',
   'CREATE TABLE timeax_core.worksite_membership_grants(organization_id uuid,worksite_id uuid,membership_id uuid,valid_from timestamptz,state text DEFAULT \'active\');',
   'GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA timeax_core TO timeax_factory_setup_owner;',
   'CREATE FUNCTION timeax_core.check_worker_principal(text,text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF $1<>'+JSON.stringify(ISSUER).replaceAll('"',"'")+' OR $2 IS NULL THEN RAISE EXCEPTION \'denied\' USING ERRCODE=\'42501\'; END IF;END $$;',
   'CREATE FUNCTION timeax_core.setup_admin(text,text,uuid,text) RETURNS uuid LANGUAGE plpgsql AS $$ DECLARE result uuid; BEGIN SELECT m.id INTO result FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id WHERE i.issuer=$1 AND i.subject=$2 AND m.organization_id=$3 AND m.organization_kind=$4 AND m.role=\'factory_admin\' AND m.state=\'active\' AND i.active; IF NOT FOUND THEN RAISE EXCEPTION \'denied\' USING ERRCODE=\'42501\'; END IF; RETURN result; END $$;',
   'INSERT INTO timeax_core.identities VALUES ('+"'"+adminIdentity+"','"+ISSUER+"','"+admin+"',true);",
   'INSERT INTO timeax_core.organizations VALUES ('+"'"+factory+"','factory','active'),('"+agency+"','agency','active');",
   'INSERT INTO timeax_core.memberships VALUES ('+"'"+adminMembership+"','"+factory+"','factory','"+adminIdentity+"','factory_admin','active');",
   'INSERT INTO timeax_core.worksites VALUES ('+"'"+site+"','"+factory+"',true);",
   'INSERT INTO timeax_core.worksite_organization_grants VALUES ('+"'"+site+"','"+factory+"','"+agency+"','active');"
  ].join('\n'));
  await db.exec(await readFile(new URL('../operator/factory-leader-access.sql',import.meta.url),'utf8'));
  await db.exec(String.raw`CREATE FUNCTION timeax_api.fixture_leader_grants() RETURNS jsonb SECURITY DEFINER LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$
   SELECT COALESCE(jsonb_agg(jsonb_build_object('organization_id',g.organization_id,'worksite_id',g.worksite_id,'membership_id',g.membership_id,'role',m.role)), '[]')
   FROM timeax_core.worksite_membership_grants g JOIN timeax_core.memberships m ON m.id=g.membership_id WHERE m.role='team_leader'
  $$;
  CREATE FUNCTION timeax_api.fixture_link_state(p text) RETURNS void SECURITY DEFINER LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$
   UPDATE timeax_core.worksite_organization_grants SET state=p
  $$;`);
  const invoke=(subject,action,body)=>db.transaction(async transaction=>{
   await transaction.exec('SET LOCAL SESSION AUTHORIZATION timeax_leader_access_login');
   return (await transaction.query('SELECT timeax_api.leader_access($1,$2,$3,$4::jsonb) AS result',[subject?ISSUER:'',subject??'',action,JSON.stringify(body)])).rows[0].result;
  });
  const tags={emailTag:'a'.repeat(64),accessTag:'b'.repeat(64)},request={...tags,organizationId:factory,worksiteId:site,startsAt:'2026-12-09T00:00:00Z'};
  await assert.rejects(invoke(outside,'prepare',request),{code:'42501'});
  await assert.rejects(invoke(admin,'prepare',{...request,worksiteId:outside}),{code:'42501'});
  assert.deepEqual(await invoke(admin,'prepare',request),{state:'prepared'});
  assert.deepEqual((await db.query('SELECT timeax_api.fixture_leader_grants() AS result')).rows[0].result,[]);
  assert.deepEqual(await invoke(null,'check',tags),{pending:true});
  assert.deepEqual(await invoke(null,'check',{...tags,accessTag:'c'.repeat(64)}),{pending:false});
  await assert.rejects(invoke(outside,'activate',{...tags,emailTag:'c'.repeat(64)}),{code:'42501'});
  await assert.rejects(invoke(admin,'activate',tags),{code:'42501'});
  await db.exec("SELECT timeax_api.fixture_link_state('revoked')");
  await assert.rejects(invoke(leader,'activate',tags),{code:'42501'});
  await db.exec("SELECT timeax_api.fixture_link_state('active')");
  const grant=await invoke(leader,'activate',tags);
  assert.equal(grant.worksiteId,site);
  await assert.rejects(invoke(leader,'activate',tags),{code:'42501'});
  const selected=(await db.query('SELECT timeax_api.fixture_leader_grants() AS result')).rows[0].result;
  assert.deepEqual(selected,[{organization_id:factory,worksite_id:site,membership_id:grant.membershipId,role:'team_leader'}]);
  assert.deepEqual(await invoke(null,'check',tags),{pending:false});
 }finally{await db.close();}
});