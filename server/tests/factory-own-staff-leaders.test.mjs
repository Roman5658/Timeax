import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createLeaderAccess} from '../lib/leader-access.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const factory=uid(1),agency=uid(2),foreign=uid(3),site=uid(10),remote=uid(11);
const admin=uid(20),leadA=uid(21),leadB=uid(22),ownWorker=uid(30),agencyWorker=uid(31),foreignWorker=uid(32);
const org={organizationId:factory,worksiteId:site};
const origin='https://timeax.pl';
const tags=n=>({emailTag:String(n).repeat(64),accessTag:String(n+1).repeat(64)});

test('own prepare is explicitly routed, cannot accidentally prepare an agency invite, never sends secrets or writable scope in activation',async()=>{
 const calls=[];let ownResponse=false;
 const service=createLeaderAccess({origin,pepper:Buffer.alloc(32,12),now:()=>1,lane:{async query(_,args){calls.push(args);return {rows:[{value:{state:'prepared',...(ownResponse?{workerScope:'own'}:{})}}]}}}});
 const handle=service.handler(async()=>({state:'verified',issuer:ISSUER,subject:admin,email:'factory@example.test',
  emailConfirmed:true,isAnonymous:false,expiresAt:100,leaderPasswordFresh:true,isActive:async()=>true}));
 const send=(action,body)=>handle(new Request(origin+'/api/leader-access/'+action,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 const prepared={...org,email:'leader@example.test',initialPassword:'fixture-only-long-password',startsOn:'2026-03-09'};
 assert.equal((await send('prepare',{...prepared,workerScope:'both'})).status,400);
 assert.equal((await send('activate',{initialPassword:prepared.initialPassword,workerScope:'own'})).status,400);
 assert.equal((await send('prepare',{...prepared,workerScope:'own'})).status,503);
 ownResponse=true;
 assert.deepEqual(await (await send('prepare',{...prepared,workerScope:'own'})).json(),{state:'prepared',workerScope:'own'});
 assert.deepEqual(await (await send('prepare',{...prepared,workerScope:'agency'})).json(),{state:'prepared'});
 assert.deepEqual(calls.map(q=>q[2]),['prepare-own','prepare-own','prepare']);
 assert.doesNotMatch(JSON.stringify(calls),/fixture-only|example\.test|workerScope/);
});

test('canonical own foreman SQL activates without agency link, isolates teams and follows roster permission for schedules',async()=>{
 const db=new PGlite();await db.waitReady;
 try{
  await db.exec([
   'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE timeax_factory_setup_login LOGIN NOINHERIT;',
   'CREATE ROLE timeax_leader_access_login LOGIN NOINHERIT; CREATE ROLE timeax_factory_setup_owner NOLOGIN;',
   'CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api; CREATE SCHEMA timeax_team;',
   'GRANT USAGE ON SCHEMA timeax_core,timeax_team TO timeax_factory_setup_owner; GRANT USAGE,CREATE ON SCHEMA timeax_api TO timeax_factory_setup_owner;',
   'CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),issuer text,subject text,active boolean DEFAULT true,UNIQUE(issuer,subject));',
   'CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);',
   'CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text,name text);',
   "CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,organization_kind text,identity_id uuid,role text,state text DEFAULT ''active'',UNIQUE(organization_id,identity_id));",
   'CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean);',
   'CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,owner_organization_id uuid,organization_id uuid,state text);',
   "CREATE TABLE timeax_core.worksite_membership_grants(organization_id uuid,worksite_id uuid,membership_id uuid,valid_from timestamptz,valid_until timestamptz,state text DEFAULT ''active'');",
   'CREATE TABLE timeax_core.factory_worker_placements(worksite_id uuid,membership_id uuid,agency_id uuid,starts_at timestamptz,state text);',
   'CREATE TABLE timeax_core.leader_team_folders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),worksite_id uuid,leader_id uuid,name text,UNIQUE(worksite_id,leader_id,name));',
   'CREATE TABLE timeax_core.leader_team_assignments(worksite_id uuid,worker_id uuid,leader_id uuid,folder_id uuid,accepted_at timestamptz DEFAULT now(),PRIMARY KEY(worksite_id,worker_id));',
   'CREATE TABLE timeax_core.leader_display_names(membership_id uuid PRIMARY KEY,first_name text,last_name text);',
   'GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA timeax_core TO timeax_factory_setup_owner;',
   'CREATE FUNCTION timeax_core.check_worker_principal(text,text) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;',
   "CREATE FUNCTION timeax_core.setup_admin(text,text,uuid,text) RETURNS uuid LANGUAGE sql AS $$ SELECT m.id FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id WHERE i.issuer=$1 AND i.subject=$2 AND m.organization_id=$3 AND m.organization_kind=$4 AND m.role=''factory_admin'' AND m.state=''active'' AND i.active $$;",
  ].join('\n').replaceAll("''","'"));
  const file=async name=>(await readFile(new URL('../operator/'+name,import.meta.url),'utf8')).replaceAll('\r\n','\n');
  await db.exec(await file('factory-leader-access.sql'));
  const commands=await file('team-workflow.sql'),leaders=await file('factory-leader-teams.sql');
  const definition=(s,name,delimiter)=>s.match(new RegExp('CREATE FUNCTION '+name.replaceAll('.','\\.')+'\\([\\s\\S]*?\\$'+delimiter+'\\$;'))[0];
  for(const name of ['assigned','can_contact'])await db.exec(definition(commands,'timeax_team.'+name,''));
  for(const name of ['leader_team_has_worker','leader_team_can_list_worker','leader_team_operation']){
   await db.exec(definition(leaders,'timeax_core.'+name,'body')+
    leaders.match(new RegExp('ALTER FUNCTION timeax_core\\.'+name+'\\([^;]+;'))[0]);
  }
  // Existing contact implementation uses this exact team guard for messages, schedule creation and update.
  const baseline=(await db.query("SELECT pg_get_functiondef('timeax_team.can_contact(uuid,uuid,uuid)'::regprocedure) AS d")).rows[0].d;
  const contact=baseline
   .replace('AND timeax_team.assigned(b.id,p_site))','AND timeax_team.assigned(b.id,p_site) AND timeax_core.leader_team_has_worker(b.id,a.id,p_site))')
   .replace('AND timeax_team.assigned(b.id,p_site))','AND timeax_team.assigned(b.id,p_site) AND timeax_core.leader_team_has_worker(a.id,b.id,p_site))');
  await db.exec(contact);
  const migration=await file('factory-own-staff-leaders.sql');await db.exec(migration);
  assert.equal((await db.query("SELECT has_function_privilege('authenticated','timeax_core.leader_is_own_staff(uuid)','EXECUTE') AS yes")).rows[0].yes,false);
  assert.equal((await db.query("SELECT has_table_privilege('timeax_leader_access_login','timeax_core.factory_own_staff_leaders','SELECT') AS yes")).rows[0].yes,false);
  for(const [id,kind,name] of [[factory,'factory','Factory'],[agency,'agency','Agency'],[foreign,'factory','Foreign']])
   await db.query("INSERT INTO timeax_core.organizations VALUES ($1,$2,'active',$3)",[id,kind,name]);
  await db.query('INSERT INTO timeax_core.identity_issuers VALUES ($1)',[ISSUER]);
  await db.query('INSERT INTO timeax_core.worksites VALUES ($1,$2,true),($3,$4,true)',[site,factory,remote,foreign]);
  async function add(m,tenant,kind,role,location){
   const identity=await db.query('INSERT INTO timeax_core.identities(issuer,subject) VALUES($1,$2) RETURNING id',[ISSUER,m]);
   await db.query('INSERT INTO timeax_core.memberships(id,organization_id,organization_kind,identity_id,role) VALUES($1,$2,$3,$4,$5)',[m,tenant,kind,identity.rows[0].id,role]);
   if(location)await db.query("INSERT INTO timeax_core.worksite_membership_grants(organization_id,worksite_id,membership_id,valid_from) VALUES($1,$2,$3,'2026-01-01')",[tenant,location,m]);
  }
  await add(admin,factory,'factory','factory_admin');
  await add(ownWorker,factory,'factory','worker',site);
  await add(agencyWorker,agency,'agency','worker',site);
  await add(foreignWorker,foreign,'factory','worker',remote);
  const call=async (role,proc,subject,action,body)=>{
   await db.exec('SET SESSION AUTHORIZATION '+role);
   try{return (await db.query('SELECT '+proc+'($1,$2,$3,$4) AS v',[ISSUER,subject,action,body])).rows[0].v}
   finally{await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;')}
  };
  const access=(subject,action,body)=>call('timeax_leader_access_login','timeax_api.leader_access',subject,action,body);
  const params={...org,...tags(1),startsAt:'2026-01-01'};
  await assert.rejects(access(admin,'prepare',params),/confirmed factory connection/);
  await assert.rejects(access(admin,'prepare-own',{...params,worksiteId:remote}),/factory authority/);
  assert.deepEqual(await access(admin,'prepare-own',params),{state:'prepared',workerScope:'own'});
  const own=await access(leadA,'activate',tags(1));
  assert.equal(own.worksiteId,site);

  assert.equal((await db.query('SELECT timeax_core.leader_is_own_staff($1) AS yes',[own.membershipId])).rows[0].yes,true);
  await assert.rejects(access(leadA,'activate',tags(1)),/access unavailable/);
  await add(leadB,factory,'factory','team_leader',site);
  await db.query("INSERT INTO timeax_core.worksite_organization_grants VALUES ($1,$2,$3,'active')",[site,factory,agency]);
  await db.query("INSERT INTO timeax_core.factory_worker_placements VALUES ($1,$2,$3,'2026-01-01','approved')",[site,agencyWorker,agency]);
  await db.exec(
   "CREATE FUNCTION timeax_api.fixture_leader_team(issuer text,subject text,action text,body jsonb) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT timeax_core.leader_team_operation(issuer,subject,action,body) $$;"+
   "ALTER FUNCTION timeax_api.fixture_leader_team(text,text,text,jsonb) OWNER TO timeax_factory_setup_owner;"+
   "GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_setup_login;");
  const roster=(actor,action,body=org)=>call('timeax_factory_setup_login','timeax_api.fixture_leader_team',actor,action,body);
  const a=await roster(leadA,'leader-team-roster'),b=await roster(leadB,'leader-team-roster');
  assert.equal(a.workerScope,'own');assert.equal(b.workerScope,'agency');
  assert.deepEqual(a.workers.map(w=>w.membershipId),[ownWorker]);
  assert.deepEqual(b.workers.map(w=>w.membershipId),[agencyWorker]);
  const claim=(leader,workerId)=>roster(leader,'leader-team-claim',{...org,workerId});
  for(const [leader,worker] of [[leadA,agencyWorker],[leadA,foreignWorker],[leadB,ownWorker]])
   await assert.rejects(claim(leader,worker),/Worker unavailable/);
  assert.deepEqual(await claim(leadA,ownWorker),{state:'accepted'});
  assert.deepEqual(await claim(leadB,agencyWorker),{state:'accepted'});
  await assert.rejects(roster(admin,'leader-team-transfer',{...org,leaderId:own.membershipId,replacementId:leadB,confirmed:true}),/Two active verified foremen at this worksite required/);
  const canSchedule=async (leader,worker)=>{
   return (await db.query('SELECT timeax_team.can_contact($1,$2,$3) AS v',[leader,worker,site])).rows[0].v;
  };
  assert.equal(await canSchedule(own.membershipId,ownWorker),true);
  assert.equal(await canSchedule(own.membershipId,agencyWorker),false);
  assert.equal(await canSchedule(leadB,agencyWorker),true);
  assert.equal(await canSchedule(leadB,ownWorker),false);
  assert.equal(await canSchedule(own.membershipId,foreignWorker),false);
  await db.query("UPDATE timeax_core.worksite_membership_grants SET state='revoked' WHERE membership_id=$1",[ownWorker]);
  assert.equal(await canSchedule(own.membershipId,ownWorker),false);
 }finally{await db.close()}
});
