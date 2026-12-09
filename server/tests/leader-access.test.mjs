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

function firstLoginFixture(){
 let time=1,matchEmail=true,canActivate=true,canSave=true;
 const events=[],calls=[];
 const service=createLeaderAccess({origin,pepper:Buffer.alloc(32,21),lane:{async query(_,args){
  calls.push(args);
  if(args[2]==='check')return {rows:[{value:{pending:calls.length!==1}}]};
  assert.equal(args[1],leader);
  events.push('activate');
  if(!canActivate)throw Object.assign(Error('no longer eligible'),{code:'42501'});
  return {rows:[{value:{membershipId:leader,worksiteId:site}}]};
 }}});
 const handler=createPublicEmailRoutes({origin,otpLength:6,tagKey:Buffer.alloc(32,12),now:()=>time,admitSend:()=>true,
  issueIdentitySession:identity=>{assert.equal(identity.subject,leader);assert.equal(identity.email,email);assert.equal(identity.flow,'password');events.push('session');return {id:'x'.repeat(43),maxAge:900}},
  prepareLeaderFirstLogin:service.prepareFirstLogin,
  provider:{async requestCode(){assert.fail('Must use leader setup email')},async requestLeaderSetupCode(a){assert.equal(a,email);events.push('send');return true},
   async verifyCode(a,code){return code==='111222'?actor(leader,matchEmail?a:'other@example.test'):null},
   async setPassword(_,p,options){assert.equal(p,privatePassword);assert.deepEqual(options,{verifyLogin:true});events.push('password');return canSave}}});
 return {handler,events,calls,advance(){time+=61_000},denyActivation(){canActivate=false},denyPassword(){canSave=false},substituteAddress(){matchEmail=false}};
}
const post=(handler,action,input,response)=>handler(req(reset+action,input,response?{Cookie:cookie(response)}:{}));
async function startFirstLogin(fixture){
 const {handler,events}=fixture;
 const bad=await post(handler,'start',{email,initialPassword:'incorrect-initial-password'});
 assert.equal(bad.status,202);assert.deepEqual(events,[]);
 assert.equal((await post(handler,'verify',{code:'111222'},bad)).status,401);
 fixture.advance();
 return post(handler,'start',{email,initialPassword});
}
test('first login activates the exact factory scope and opens a session after a single verified setup',async()=>{
 const fixture=firstLoginFixture(),{handler,events,calls}=fixture;
 const start=await startFirstLogin(fixture);assert.equal(start.status,202);
 assert.deepEqual(events,['send']);
 assert.equal((await post(handler,'complete',{password:privatePassword},start)).status,401);
 fixture.substituteAddress();
 assert.equal((await post(handler,'verify',{code:'111222'},start)).status,401);
 // After a new valid challenge, verify the mailbox, then submit only the personal password.
 fixture.advance();
 const replacement=await post(handler,'start',{email,initialPassword});
 // Use the fixture's independent happy-path mailbox (without changing the original challenge).
 assert.equal(replacement.status,202);
 const happy=firstLoginFixture(),h=happy.handler;
 const sent=await startFirstLogin(happy);
 const proof=await post(h,'verify',{code:'111222'},sent);assert.equal(proof.status,200);
 assert.equal((await post(h,'complete',{password:initialPassword},proof)).status,400);
 assert.deepEqual(happy.events,['send']);
 const activated=await post(h,'complete',{password:privatePassword},proof);
 assert.equal(activated.status,200);
 assert.deepEqual(await activated.json(),{status:'password-reset',leaderActivated:{membershipId:leader,worksiteId:site}});
 assert.ok(activated.headers.getSetCookie().some(c=>c.startsWith('__Host-timeax-email-identity=')&&c.includes('HttpOnly')&&c.includes('Secure')));
 assert.deepEqual(happy.events,['send','password','activate','session']);
 assert.equal(happy.calls[1][3],happy.calls[2][3]);
 assert.doesNotMatch(JSON.stringify([...calls,...happy.calls]),/fixture-only|example\.test/);
 assert.equal((await post(h,'complete',{password:privatePassword},proof)).status,401);
});
test('failed password verification and revoked activation never issue a leader session',async()=>{
 for(const failure of ['password','activation']){
  const f=firstLoginFixture(),h=f.handler;
  const start=await startFirstLogin(f);
  const proof=await post(h,'verify',{code:'111222'},start);
  if(failure==='password')f.denyPassword();else f.denyActivation();
  const result=await post(h,'complete',{password:privatePassword},proof);
  assert.equal(result.status,409);
  assert.equal((await result.json()).error,failure==='password'?'password-not-set':'leader-activation-incomplete');
  assert.equal(result.headers.getSetCookie().some(c=>c.startsWith('__Host-timeax-email-identity=')),false);
  assert.deepEqual(f.events,failure==='password'?['send','password']:['send','password','activate']);
  assert.equal((await post(h,'complete',{password:privatePassword},proof)).status,401);
 }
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