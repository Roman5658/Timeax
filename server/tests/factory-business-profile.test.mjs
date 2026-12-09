import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createFactoryProfileHandler,FACTORY_PROFILE_SQL,FACTORY_PROFILE_ROLE,FACTORY_PROFILE_OWNER,FACTORY_PROFILE_RPC} from '../lib/factory-profile.server.mjs';
import {isApprovedRpcOwner} from '../lib/scoped-pg.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const origin='https://timeax.pl';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(20), factory=id(1);
const url=origin+'/api/factory-profile/'+factory;

test('factory profile HTTP binds exact URL workspace, requires active verified session and preserves only safe fields',async()=>{
 const actions=[];
 const lane={async query(sql,[issuer,subject,action,input]){
   assert.equal(sql,FACTORY_PROFILE_SQL);assert.equal(issuer,ISSUER);assert.equal(subject,actor);
   const p=JSON.parse(input);assert.equal(p.organizationId,factory);
   actions.push({action,p});
   return {rows:[{value:{organizationId:p.organizationId,name:'Fikcyjna Fabryka',nip:'5260250274',
    businessAddress:p.businessAddress??'',directoryVisible:p.directoryVisible??false,privateRecord:'must-not-return'}}]};
 }};
 let allowed=true;
 const setup=createFactoryProfileHandler({origin,lane,now:()=>1,resolveSession:async()=>({
  subject:actor,issuer:ISSUER,state:'verified',isAnonymous:false,emailConfirmed:true,
  expiresAt:1000,isActive:async()=>allowed
 })});
 const save=(value,headers={})=>setup(new Request(url,{method:'POST',
  headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(value)}));
 const read=await setup(new Request(url));
 assert.equal(read.status,200);assert.equal(read.headers.get('cache-control'),'private, no-store');
 assert.equal((await read.json()).privateRecord,undefined);
 assert.equal((await save({businessAddress:' ul. Stalowa 1 ',directoryVisible:true})).status,200);
 assert.equal(actions[1].p.businessAddress,'ul. Stalowa 1');
 assert.equal((await save({businessAddress:'',directoryVisible:true})).status,400);
 assert.equal((await save({businessAddress:'private@example.test',directoryVisible:true})).status,400);
 assert.equal((await save({businessAddress:'ul. Stalowa 1',directoryVisible:false,organizationId:id(2)})).status,400);
 assert.equal((await save({businessAddress:'ul. Stalowa 1',directoryVisible:false},{origin:'https://elsewhere.test'})).status,403);
 assert.equal((await save({businessAddress:'ul. Stalowa 1',directoryVisible:false},{'X-Role':'factory_admin'})).status,403);
 allowed=false;assert.equal((await setup(new Request(url))).status,401);
 assert.equal(actions.length,2);
 assert.equal(isApprovedRpcOwner(FACTORY_PROFILE_RPC,FACTORY_PROFILE_OWNER,FACTORY_PROFILE_ROLE),true);
 assert.equal(isApprovedRpcOwner(FACTORY_PROFILE_RPC,FACTORY_PROFILE_OWNER,'timeax_factory_setup_login'),false);
});

const pglite=process.env.TIMEAX_PGLITE_MODULE;
test('disposable PG: private by default, verified admin can opt in, authorization and legacy NIP are preserved',{skip:!pglite},async()=>{
 const {PGlite}=await import(pathToFileURL(pglite).href);const db=new PGlite();
 try{
  await db.exec([
   'CREATE SCHEMA timeax_api; CREATE SCHEMA timeax_core',
   'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE timeax_factory_setup_login',
   'CREATE ROLE timeax_factory_profile_login LOGIN NOINHERIT; CREATE ROLE timeax_factory_setup_owner NOLOGIN',
   'GRANT USAGE ON SCHEMA timeax_core TO timeax_factory_setup_owner',
   'CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,name text,kind text,state text,self_reported_nip text)',
   'CREATE TABLE timeax_core.factory_registration_requests(organization_id uuid,nip text,state text)',
   'ALTER TABLE timeax_core.factory_registration_requests ENABLE ROW LEVEL SECURITY',
   'GRANT SELECT(id,name,kind,state) ON timeax_core.organizations TO timeax_factory_setup_owner',
   'CREATE TABLE timeax_core.profile_test_admins(organization_id uuid,subject text,role text,state text)',
   'GRANT SELECT ON timeax_core.profile_test_admins TO timeax_factory_setup_owner',
   "CREATE FUNCTION timeax_core.setup_admin(text,text,uuid,text) RETURNS uuid LANGUAGE SQL AS $$SELECT organization_id FROM timeax_core.profile_test_admins WHERE organization_id=$3 AND subject=$2 AND role='factory_admin' AND state='active' AND $4='factory'$$",
  ].join(';\n')+';');
  const sql=readFileSync(new URL('../operator/factory-business-profile.sql',import.meta.url),'utf8').replace(/\r/g,'');
  await db.exec(sql);
  await db.query("INSERT INTO timeax_core.organizations VALUES($1,'Fikcyjna Fabryka','factory','active','5260250274'),($2,'Legacy','factory','active',NULL)",[factory,id(2)]);
  await db.query("INSERT INTO timeax_core.factory_registration_requests VALUES ($1,'1112223334','approved'),($1,'2223334445','pending')",[id(2)]);
  await db.query("INSERT INTO timeax_core.profile_test_admins VALUES($1,$2,'factory_admin','active'),($1,$3,'team_leader','active'),($4,$2,'factory_admin','active')",[factory,actor,id(30),id(2)]);
  const def=(await db.query("SELECT pg_get_functiondef('timeax_api.factory_profile(text,text,text,jsonb)'::regprocedure) AS d")).rows[0].d;
  assert.equal(createHash('sha256').update(def).digest('hex').length,64);
  if(process.env.TIMEAX_FACTORY_PROFILE_PRINT_PIN==='1')console.log(createHash('sha256').update(def).digest('hex'));
  await db.exec('SET SESSION AUTHORIZATION timeax_factory_profile_login');
  const invoke=async(action,input,subject=actor)=>(await db.query(FACTORY_PROFILE_SQL,[ISSUER,subject,action,JSON.stringify(input)])).rows[0].value;
  const initial=await invoke('read',{organizationId:factory});
  assert.equal(initial.nip,'5260250274');assert.equal(initial.businessAddress,'');assert.equal(initial.directoryVisible,false);
  assert.equal((await invoke('read',{organizationId:id(2)})).nip,'1112223334');
  await assert.rejects(invoke('read',{organizationId:factory},id(30)),{code:'42501'});
  await assert.rejects(invoke('read',{organizationId:id(3)}),{code:'42501'});
  await assert.rejects(invoke('save',{organizationId:factory,businessAddress:'',directoryVisible:true}),{code:'22023'});
  await assert.rejects(invoke('save',{organizationId:factory,nip:'1112223334',businessAddress:'ul. Stalowa 1',directoryVisible:true}),{code:'22023'});
  await assert.rejects(db.query('SELECT business_address FROM timeax_core.factory_connection_profiles'),{code:'42501'});
  const saved=await invoke('save',{organizationId:factory,businessAddress:' ul. Stalowa 1 ',directoryVisible:true});
  assert.equal(saved.businessAddress,'ul. Stalowa 1');assert.equal(saved.directoryVisible,true);
  assert.equal((await invoke('read',{organizationId:factory})).directoryVisible,true);
  await invoke('save',{organizationId:factory,businessAddress:'',directoryVisible:false});
  assert.equal((await invoke('read',{organizationId:factory})).directoryVisible,false);
  await db.exec('RESET SESSION AUTHORIZATION; GRANT USAGE ON SCHEMA timeax_api TO authenticated; SET SESSION AUTHORIZATION authenticated');
  await assert.rejects(invoke('read',{organizationId:factory}),{code:'42501'});
 }finally{await db.close()}
});
