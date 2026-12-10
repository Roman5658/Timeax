import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {assembleAgencyOperations} from '../lib/agency-operations.mjs';
import {INTEGRATED_LANES} from '../lib/integrated.contract.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {namedFactoryInput} from '../lib/factory-named-worker.server.mjs';

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const company=id(1),foreign=id(2),agency=id(3),site=id(4),remote=id(5),admin=id(6),external=id(7),receiver=id(8),stranger=id(9),legacy=id(10),unverified=id(11);
const origin='https://timeax.example.test',startsAt='2025-11-03T00:00:00Z';
const named={organizationId:company,worksiteId:site,startsAt,firstName:' Zoë ',lastName:' Żak ',email:' Worker@Example.test '};
const fixture=async invoke=>{
 const lane=INTEGRATED_LANES.find(l=>l.id==='registration');
 const bind=await assembleAgencyOperations({origin,selfService:true,workspaceReadPassword:'w'.repeat(43),agencyOperations:{
  registration:{password:'p'.repeat(43),hashes:Object.fromEntries(lane.functions.map(f=>[f.signature,'f'.repeat(64)]))}
 }},({role})=>({async preflight(){},async query(sql,args){assert.equal(role,lane.role);return invoke(sql,args)}}),{now:()=>1});
 const ops=bind(async req=>{const subject=req.headers.get('cookie')?.split('=')[1];return subject?{
  state:'verified',issuer:ISSUER,subject,emailConfirmed:true,isAnonymous:false,expiresAt:5000,isActive:async()=>true
 }:{state:'anonymous'}});
 return async (action,body,subject=admin,from=origin)=>{
  const path='/api/factory-registration/'+action;const route=ops.find(path);assert.equal(typeof route,'function',path);
  return route(new Request(origin+path,{method:'POST',headers:{origin:from,'content-type':'application/json',...(subject?{cookie:'fixture='+subject}:{})},body:JSON.stringify(body)}));
 };
};
test('named route exact shape, trusted session, same origin and no browser-controlled recipient on claim',async()=>{
 assert.deepEqual(namedFactoryInput('invite-named-worker',named),{...named,firstName:'Zoë',lastName:'Żak',email:'worker@example.test'});
 assert.equal(namedFactoryInput('claim-named-worker',{invitationId:id(15),confirmed:true,email:'worker@example.test'}),undefined);
 assert.equal(namedFactoryInput('claim-named-worker',{invitationId:id(15),confirmed:false}),undefined);
 const route=await fixture(async(_s,args)=>{
  assert.deepEqual(args.slice(0,3),[ISSUER,admin,'invite-named-worker']);
  assert.deepEqual(JSON.parse(args[3]),{...named,firstName:'Zoë',lastName:'Żak',email:'worker@example.test'});
  return {rows:[{value:{id:id(18),organizationId:company,worksiteId:site,expiresAt:startsAt,state:'pending'}}]};
 });
 assert.equal((await route('invite-named-worker',named)).status,200);
 assert.equal((await route('invite-named-worker',named,null)).status,401);
 assert.equal((await route('invite-named-worker',named,admin,'https://foreign.example.test')).status,403);
 assert.equal((await route('invite-named-worker',{...named,password:'no'})).status,400);
});
const pglite=process.env.TIMEAX_PGLITE_MODULE,before=process.env.TIMEAX_NAMED_FACTORY_PREDECESSOR;
const migration=readFileSync(new URL('../operator/factory-named-worker-invites.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const ddl=migration.slice(migration.indexOf('-- Only a keyed digest'),migration.indexOf('CREATE TEMP TABLE factory_named_worker_role_lease'));
const claim={confirmed:true};
test('disposable PostgreSQL via live gateway shape: exact verified recipient, terms, eligible direct worker, unrelated bearer path', {skip:!pglite},async()=>{
 const {PGlite}=await import(pathToFileURL(pglite).href);const db=new PGlite();
 try{
  await db.exec([
   'CREATE ROLE anon','CREATE ROLE authenticated','CREATE ROLE service_role','CREATE ROLE timeax_factory_registration_login','CREATE ROLE timeax_factory_registration_owner',
   'CREATE SCHEMA timeax_core','CREATE SCHEMA timeax_api','CREATE SCHEMA auth',
   'CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,is_anonymous boolean DEFAULT false,deleted_at timestamptz,banned_until timestamptz)',
   'CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text,name text)',
   'CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),active boolean DEFAULT true,issuer text,subject text,UNIQUE(issuer,subject))',
   'CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean)',
   "CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,identity_id uuid,role text,state text DEFAULT 'active',organization_kind text,UNIQUE(organization_id,identity_id))",
   'CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean,name text)',
   "CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid,organization_id uuid,membership_id uuid,state text DEFAULT 'active',valid_from timestamptz,valid_until timestamptz,UNIQUE(organization_id,worksite_id,membership_id))",
   'CREATE TABLE timeax_core.member_display_names(organization_id uuid,membership_id uuid,display_name text,reference_no integer,revision int DEFAULT 0,checked_by uuid,checked_at timestamptz)',
   'CREATE TABLE timeax_core.worker_terms_fixture(subject text PRIMARY KEY)',
   'CREATE TABLE timeax_core.factory_authority_reviewers(identity_id uuid,active boolean)',
   'CREATE TABLE timeax_core.factory_registration_requests(id uuid PRIMARY KEY)',
   'CREATE TABLE timeax_core.agency_factory_connection_invitations(id uuid PRIMARY KEY)',
   'CREATE TABLE timeax_core.factory_connection_requests(id uuid PRIMARY KEY)',
   'CREATE TABLE timeax_core.factory_owned_worker_invitations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),factory_id uuid,worksite_id uuid,issued_by uuid,code_digest bytea UNIQUE,expires_at timestamptz,starts_at timestamptz,revoked boolean DEFAULT false,claimed_identity uuid,membership_id uuid,claimed_at timestamptz)',
   "CREATE FUNCTION timeax_core.worker_terms_current(text,text) RETURNS boolean LANGUAGE sql AS 'SELECT EXISTS(SELECT 1 FROM timeax_core.worker_terms_fixture WHERE subject=$2)'",
   "CREATE FUNCTION timeax_core.check_worker_principal(text,text) RETURNS void LANGUAGE plpgsql AS 'BEGIN RETURN; END'",
   "CREATE FUNCTION timeax_core.allocate_worker_reference() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.role='worker' THEN INSERT INTO timeax_core.member_display_names(organization_id,membership_id,reference_no) VALUES(NEW.organization_id,NEW.id,1);END IF; RETURN NEW;END $f$",
   'CREATE TRIGGER worker_reference AFTER INSERT ON timeax_core.memberships FOR EACH ROW EXECUTE FUNCTION timeax_core.allocate_worker_reference()',
   'GRANT USAGE ON SCHEMA timeax_core,timeax_api TO timeax_factory_registration_login,timeax_factory_registration_owner',
   'GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA timeax_core TO timeax_factory_registration_owner'
  ].join(';\n')+';');
  for(const [x,kind,name] of [[company,'factory','Factory One'],[foreign,'factory','Factory Two'],[agency,'agency','Agency separate']])
   await db.query("INSERT INTO timeax_core.organizations VALUES($1,$2,'active',$3)",[x,kind,name]);
  for(const [x,org,name] of [[site,company,'Plant 1'],[remote,foreign,'Other plant']])
   await db.query("INSERT INTO timeax_core.worksites VALUES($1,$2,true,$3)",[x,org,name]);
  await db.query("INSERT INTO timeax_core.identity_issuers VALUES($1,true)",[ISSUER]);
  for(const [x,email,isVerified] of [[admin,'admin@example.test',true],[external,'otheradmin@example.test',true],[receiver,'worker@example.test',true],[stranger,'otherworker@example.test',true],[legacy,'old@example.test',true],[unverified,'unverified@example.test',false]])
   await db.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,CASE WHEN $3::bool THEN clock_timestamp() END)",[x,email,isVerified]);
  for(const [x,org,role,kind] of [[admin,company,'factory_admin','factory'],[external,foreign,'factory_admin','factory'],[receiver,agency,'worker','agency']]){
   const person=(await db.query("INSERT INTO timeax_core.identities(issuer,subject) VALUES($1,$2) RETURNING id",[ISSUER,x])).rows[0].id;
   await db.query("INSERT INTO timeax_core.memberships(organization_id,identity_id,role,organization_kind) VALUES($1,$2,$3,$4)",[org,person,role,kind]);
  }
  if(before){
   await db.exec(readFileSync(before,'utf8'));
   await db.exec('ALTER FUNCTION timeax_api.factory_registration(text,text,text,jsonb) OWNER TO timeax_factory_registration_owner; REVOKE ALL ON FUNCTION timeax_api.factory_registration(text,text,text,jsonb) FROM PUBLIC; GRANT EXECUTE ON FUNCTION timeax_api.factory_registration(text,text,text,jsonb) TO timeax_factory_registration_login;');
   await db.exec(migration);
  }else{
   await db.exec(ddl);
   await db.exec("CREATE FUNCTION timeax_api.factory_registration(text,text,text,jsonb) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS 'SELECT timeax_core.factory_named_worker_action($1,$2,(SELECT i.id FROM timeax_core.identities i WHERE i.issuer=$1 AND i.subject=$2),$3,$4)'");
   await db.exec('GRANT EXECUTE ON FUNCTION timeax_api.factory_registration(text,text,text,jsonb) TO timeax_factory_registration_login;');
  }
  const route=await fixture(async(sql,args)=>{
   try{return await db.transaction(async tx=>{await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_factory_registration_login');return tx.query(sql,args)})}
   finally{await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;')}
  });
  const result=async(...args)=>{const r=await route(...args),body=await r.json();assert.equal(r.status,200,JSON.stringify({action:args[0],body}));return body};
  const invented=await result('invite-named-worker',named);
  assert.equal(invented.state,'pending');
  assert.equal((await route('invite-named-worker',named)).status,409);
  assert.equal((await route('invite-named-worker',{...named,worksiteId:remote})).status,403);
  assert.equal((await route('list-named-worker-invites',{organizationId:company},external)).status,403);
  const adminList=await result('list-named-worker-invites',{organizationId:company});
  assert.equal(adminList.items[0].emailMasked,'w***@example.test');assert.equal(adminList.items[0].firstName,'Zoë');
  assert.equal(JSON.stringify(adminList).includes('worker@example.test'),false);
  assert.deepEqual(await result('self-named-worker-invites',{},stranger),{items:[]});
  assert.equal((await route('self-named-worker-invites',{},unverified)).status,403);
  const expected=await result('self-named-worker-invites',{},receiver);
  assert.deepEqual(expected.items.map(x=>[x.id,x.organizationName,x.worksiteName]),[[invented.id,'Factory One','Plant 1']]);
  assert.equal((await route('claim-named-worker',{...claim,invitationId:invented.id},stranger)).status,403);
  assert.equal((await route('claim-named-worker',{...claim,invitationId:invented.id},receiver)).status,403);
  await db.query('INSERT INTO timeax_core.worker_terms_fixture VALUES($1),($2)',[receiver,stranger]);
  assert.equal((await route('claim-named-worker',{...claim,invitationId:invented.id},stranger)).status,403);
  const joined=await result('claim-named-worker',{...claim,invitationId:invented.id},receiver);
  assert.equal(joined.organizationId,company);assert.equal(joined.worksiteId,site);
  assert.deepEqual(await result('claim-named-worker',{...claim,invitationId:invented.id},receiver),joined);
  assert.deepEqual(await result('self-named-worker-invites',{},receiver),{items:[]});
  assert.equal((await route('invite-named-worker',named)).status,409);
  assert.equal((await route('revoke-named-worker-invite',{organizationId:company,invitationId:invented.id})).status,403);
  const name=(await db.query('SELECT display_name FROM timeax_core.member_display_names WHERE membership_id=$1',[joined.membershipId])).rows[0];
  assert.deepEqual(name,{display_name:'Zoë Żak'});
  const legacyProof=(await db.query('SELECT membership_id FROM timeax_core.factory_owned_worker_invitations WHERE id=$1',[invented.id])).rows[0];
  assert.equal(legacyProof.membership_id,joined.membershipId);
  assert.deepEqual((await db.query('SELECT first_name,last_name,email_masked FROM timeax_core.factory_named_worker_invites WHERE id=$1',[invented.id])).rows[0],
   {first_name:null,last_name:null,email_masked:null});
  const revoke=await result('invite-named-worker',{...named,email:'otherworker@example.test'});
  assert.equal((await result('revoke-named-worker-invite',{organizationId:company,invitationId:revoke.id})).state,'revoked');
  assert.equal((await route('claim-named-worker',{...claim,invitationId:revoke.id},stranger)).status,403);
  for(let n=0;n<12;n++)await result('invite-named-worker',{...named,email:'test'+n+'@example.test'});
  const first=await result('list-named-worker-invites',{organizationId:company});
  assert.equal(first.items.length,10);
  const next=await result('list-named-worker-invites',{organizationId:company,before:first.next});
  assert.equal(next.items.length,2);assert.equal(next.next,null);assert.equal(new Set([...first.items,...next.items].map(x=>x.id)).size,12);
  if(before){
   const code='a'.repeat(64);
   await db.query("INSERT INTO timeax_core.factory_owned_worker_invitations(factory_id,worksite_id,issued_by,code_digest,expires_at,starts_at) SELECT $1,$2,m.id,sha256(convert_to($3,'UTF8')),clock_timestamp()+interval '1 hour',$4 FROM timeax_core.memberships m WHERE m.organization_id=$1 AND m.role='factory_admin'",[company,site,code,startsAt]);
   const old=await result('claim-worker',{code},legacy);assert.equal(old.organizationId,company);assert.equal(old.worksiteId,site);
  }
 }finally{await db.close()}
});
