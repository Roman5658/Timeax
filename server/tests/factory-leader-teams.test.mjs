import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createFactorySetupHandler} from '../lib/factory-enrollment.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const uid=n=>('00000000-0000-4000-8000-'+String(n).padStart(12,'0'));
const factory=uid(1),agency=uid(2),spareAgency=uid(3),otherFactory=uid(4),site=uid(10),remote=uid(11);
const admin=uid(20),leadA=uid(21),leadB=uid(22),stranger=uid(23),workerA=uid(31),workerB=uid(32),workerForeign=uid(33),workerLegacy=uid(34),workerBlocked=uid(35);
const org={organizationId:factory}, at={...org,worksiteId:site};
const sha=s=>createHash('sha256').update(s).digest('hex');

test('strict factory route routes team requests only to verified production runtime',async()=>{
 const origin='https://timeax.pl',seen=[];
 const handler=(productionRoles,ok)=>createFactorySetupHandler({origin,productionRoles,now:()=>1,
  resolveSession:async()=>ok?{state:'verified',issuer:ISSUER,subject:'leader-a',emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true}:null,
  store:{invoke:async(actor,action,body)=>{seen.push({actor,action,body});return {state:'accepted'}}}});
 const call=(handle,action,body,from=origin)=>handle(new Request(origin+'/api/factory-setup/'+action,{method:'POST',headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 assert.equal((await call(handler(false,true),'leader-team-roster',at)).status,404);
 assert.equal((await call(handler(true,false),'leader-team-roster',at)).status,401);
 assert.equal((await call(handler(true,true),'leader-team-claim',{...at,workerId:workerA,folderId:null},'https://cross-site.invalid')).status,403);
 assert.equal((await call(handler(true,true),'leader-team-claim',{...at,leaderId:leadB,workerId:workerA,folderId:null})).status,400);
 assert.equal((await call(handler(true,true),'leader-team-disable',{...org,leaderId:leadA,confirmed:false})).status,400);
 assert.equal((await call(handler(true,true),'leader-team-name',{...org,leaderId:leadA,firstName:'A\u202e',lastName:'B'})).status,400);
 assert.equal((await call(handler(true,true),'leader-team-claim',{...at,workerId:workerA,folderId:null})).status,200);
 assert.deepEqual(seen,[{actor:{issuer:ISSUER,subject:'leader-a'},action:'leader-team-claim',body:{...at,workerId:workerA,folderId:null}}]);
});

test('factory roster isolates two leaders, two agencies and another factory, persists status, revokes without deleting worker data',async()=>{
 const db=new PGlite();await db.waitReady;
 try{
  await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE ROLE timeax_factory_setup_login LOGIN NOINHERIT; CREATE ROLE timeax_factory_setup_owner NOLOGIN;
CREATE ROLE timeax_team_owner NOLOGIN; CREATE ROLE timeax_factory_timecards_owner NOLOGIN; CREATE ROLE timeax_member_names_owner NOLOGIN;
CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_team; CREATE SCHEMA timeax_api;
GRANT USAGE ON SCHEMA timeax_core,timeax_team TO timeax_factory_setup_owner,timeax_team_owner,timeax_factory_timecards_owner,timeax_member_names_owner;
GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_setup_login; GRANT USAGE,CREATE ON SCHEMA timeax_api TO timeax_factory_setup_owner,timeax_member_names_owner;
CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text,name text);
CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,organization_kind text,identity_id uuid,role text,state text DEFAULT ''active'');
CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean);
CREATE TABLE timeax_core.worksite_membership_grants(organization_id uuid,worksite_id uuid,membership_id uuid,valid_from timestamptz,state text DEFAULT ''active'');
CREATE TABLE timeax_core.factory_roster_units(id uuid PRIMARY KEY,worksite_id uuid,kind text,leader_id uuid,archived_at timestamptz);
CREATE TABLE timeax_core.factory_roster_links(unit_id uuid,worksite_id uuid,membership_id uuid);
CREATE TABLE timeax_core.factory_leader_access_pending(id uuid PRIMARY KEY, factory_id uuid,worksite_id uuid,expires_at timestamptz,email_tag text,access_tag text);
CREATE TABLE timeax_core.preserved_shifts(id uuid PRIMARY KEY,worker_id uuid);
CREATE TABLE timeax_core.preserved_placements(id uuid PRIMARY KEY,worker_id uuid,state text);
GRANT SELECT ON ALL TABLES IN SCHEMA timeax_core TO timeax_factory_setup_owner;
GRANT UPDATE(state) ON timeax_core.worksite_membership_grants TO timeax_factory_setup_owner;
GRANT UPDATE(active) ON timeax_core.worksites TO timeax_factory_setup_owner;
ALTER TABLE timeax_core.memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY memberships_read ON timeax_core.memberships FOR SELECT TO timeax_factory_setup_owner USING(true);
CREATE FUNCTION timeax_team.assigned(p uuid,s uuid,t timestamptz DEFAULT clock_timestamp(),e timestamptz DEFAULT clock_timestamp()) RETURNS boolean LANGUAGE sql AS $$
 SELECT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g JOIN timeax_core.memberships m ON m.id=g.membership_id
 JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
 WHERE g.worksite_id=s AND g.membership_id=p AND g.state=''active'' AND m.state=''active'' AND g.valid_from<=t);
$$;
CREATE FUNCTION timeax_core.setup_admin(text,text,uuid,text) RETURNS uuid LANGUAGE sql AS $$
 SELECT m.id FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id WHERE i.issuer=$1 AND i.subject=$2
 AND m.organization_id=$3 AND m.organization_kind=$4 AND m.role=''factory_admin'' AND m.state=''active'';
$$;
CREATE FUNCTION timeax_api.factory_setup(p_issuer text,p_subject text,p_action text,p_input jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ BEGIN
 IF p_action=''context'' THEN RETURN ''{"state":"original context"}''::jsonb; END IF;
 RETURN ''{}''::jsonb;
END $$;
ALTER FUNCTION timeax_api.factory_setup(text,text,text,jsonb) OWNER TO timeax_factory_setup_owner;
GRANT EXECUTE ON FUNCTION timeax_api.factory_setup(text,text,text,jsonb) TO timeax_factory_setup_login;
CREATE FUNCTION timeax_api.member_names(p_issuer text,p_subject text,p_action text,p_input jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ BEGIN
   OR (actor.role IN (''factory_admin'',''team_leader'') AND w.state=''active'' AND EXISTS(
 RETURN ''{}''::jsonb;
 END $$;
ALTER FUNCTION timeax_api.member_names(text,text,text,jsonb) OWNER TO timeax_member_names_owner;
`.replaceAll("''","'").replace("CREATE FUNCTION timeax_api.member_names", "SET check_function_bodies=off;\nCREATE FUNCTION timeax_api.member_names"));
  await db.exec([
   'INSERT INTO timeax_core.organizations VALUES '+[[factory,'factory','Factory'],[otherFactory,'factory','Other factory'],[agency,'agency','Agency A'],[spareAgency,'agency','Agency B']].map(([id,k,n])=>"('"+id+"','"+k+"','active','"+n+"')").join(',')+';',
   'INSERT INTO timeax_core.worksites VALUES '+[[site,factory],[remote,otherFactory]].map(([s,o])=>"('"+s+"','"+o+"',true)").join(',')+';',
   ...[[admin,factory,'factory','factory_admin','admin'],[leadA,factory,'factory','team_leader','leader-a'],[leadB,factory,'factory','team_leader','leader-b'],
     [stranger,otherFactory,'factory','factory_admin','stranger'],[workerA,agency,'agency','worker','worker-a'],[workerB,spareAgency,'agency','worker','worker-b'],
     [workerForeign,agency,'agency','worker','worker-out'],[workerLegacy,agency,'agency','worker','worker-legacy'],
     [workerBlocked,agency,'agency','worker','worker-blocked']].map(([m,o,k,r,sub],i)=>{
      const ident=uid(100+i);
      return "INSERT INTO timeax_core.identities VALUES ('"+ident+"','"+ISSUER+"','"+sub+"',true);"+
       "INSERT INTO timeax_core.memberships VALUES ('"+m+"','"+o+"','"+k+"','"+ident+"','"+r+"','active');"+
       (r==='factory_admin'?'':"INSERT INTO timeax_core.worksite_membership_grants VALUES ('"+o+"','"+(m===workerForeign?remote:site)+"','"+m+"',clock_timestamp()-interval '1 day','"+(m===workerBlocked?'revoked':'active')+"');");
     }),
   "INSERT INTO timeax_core.factory_roster_units VALUES ('"+uid(201)+"','"+site+"','group','"+leadA+"',NULL);"+
   "INSERT INTO timeax_core.factory_roster_links VALUES ('"+uid(201)+"','"+site+"','"+workerLegacy+"');",
   "INSERT INTO timeax_core.factory_leader_access_pending VALUES ('"+uid(300)+"','"+factory+"','"+site+"',clock_timestamp()+interval '1 hour','secret email tag','secret access tag');",
   "INSERT INTO timeax_core.preserved_shifts VALUES ('"+uid(400)+"','"+workerA+"');"+
   "INSERT INTO timeax_core.preserved_placements VALUES ('"+uid(401)+"','"+workerA+"','approved');"
  ].join('\n'));
  const def=async n=>(await db.query('SELECT pg_get_functiondef($1::regprocedure) AS d',['timeax_api.'+n+'(text,text,text,jsonb)'])).rows[0].d;
  const [old,oldNames]=await Promise.all([def('factory_setup'),def('member_names')]);
  const migration=await readFile(new URL('../operator/factory-leader-teams.sql',import.meta.url),'utf8');
  const get=(part,tag)=>part.match(new RegExp(tag+' constant text:=\\$'+tag+'\\$([\\s\\S]*?)\\$'+tag+'\\$;'))[1];
  const dispatcher=migration.split('DO $dispatch$')[1],names=migration.split('DO $names$')[1];
  const next=old.replace(get(dispatcher,'a'),get(dispatcher,'p')+get(dispatcher,'a')),nextNames=oldNames.replace(get(names,'a'),get(names,'p'));
  await db.exec(migration.replace('a1f0d65f155398458e0995c035f1457a406d9eb5ed434daa42a24e0e92ff032c',sha(old))
   .replace('e9381890305eeddb50e64328c6fcde6257e4af4062ca7ef123fbf12e598fd946',sha(next))
   .replace('74fc8bdbc54f7ecfe6441b118f4143263b66259a4e4d9906a68bb7a7ef512253',sha(oldNames))
   .replace('08306549b2446401a93846149d170cfc9557d6dbd0404f7f28f7696b306026cd',sha(nextNames)));
  await db.exec(`
   CREATE FUNCTION timeax_api.fixture_team_scope(p_leader uuid,p_worker uuid,p_worksite uuid)
    RETURNS jsonb SECURITY DEFINER LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $fixture$
    SELECT jsonb_build_object('has',timeax_core.leader_team_has_worker(p_leader,p_worker,p_worksite),
     'visible',timeax_core.leader_team_can_list_worker(p_leader,p_worker),
     'leader',timeax_core.leader_team_for_worker(p_worker,p_worksite),
     'name',timeax_core.leader_team_display_name(p_leader),
     'placements',(SELECT state FROM timeax_core.preserved_placements WHERE worker_id=p_worker),
     'shifts',(SELECT count(*) FROM timeax_core.preserved_shifts WHERE worker_id=p_worker),
     'assignments',(SELECT count(*) FROM timeax_core.leader_team_assignments WHERE leader_id=p_leader));
   $fixture$;
  `);
  const run=(principal,action,input)=>db.transaction(async tx=>{
   await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_factory_setup_login');
   return (await tx.query('SELECT timeax_api.factory_setup($1,$2,$3,$4) AS v',[ISSUER,principal,action,input])).rows[0].v;
  });
  const workerIds=v=>v.workers.map(w=>w.membershipId).sort();
  const checks=async (sql,args)=>{await db.exec('RESET SESSION AUTHORIZATION; RESET ROLE;');return (await db.query(sql,args)).rows[0].v;};
  assert.equal(await checks("SELECT has_schema_privilege('timeax_factory_setup_owner','timeax_core','CREATE') AS v",[]),false);
  assert.equal(await checks("SELECT has_function_privilege('authenticated','timeax_core.leader_team_has_worker(uuid,uuid,uuid)','EXECUTE') AS v",[]),false);
  assert.equal(await checks("SELECT has_table_privilege('timeax_factory_setup_login','timeax_core.leader_team_assignments','SELECT') AS v",[]),false);
  const scope=async (l=leadA,w=workerA,s=site)=>checks('SELECT timeax_api.fixture_team_scope($1,$2,$3) AS v',[l,w,s]);
  assert.deepEqual(await run('leader-a','context',{}),{state:'original context'});
  assert.deepEqual(workerIds(await run('leader-a','leader-team-roster',at)),[workerA,workerB,workerLegacy]);
  assert.deepEqual(workerIds(await run('leader-b','leader-team-roster',at)),[workerA,workerB]);
  assert.deepEqual((await run('leader-a','leader-team-roster',at)).workers.find(w=>w.membershipId===workerLegacy)?.accepted,true);
  await assert.rejects(run('leader-a','leader-team-roster',{...org,worksiteId:remote}),{code:'42501'});
  await assert.rejects(run('leader-a','leader-team-admin',org),{code:'42501'});
  await assert.rejects(run('stranger','leader-team-admin',org),{code:'42501'});
  const p=await run('admin','leader-team-admin',org);
  assert.deepEqual(Object.keys(p.pending[0]).sort(),['expiresAt','id','worksiteId']);
  const f=await run('leader-a','leader-team-folder',{...at,name:'Morning'});
  await assert.rejects(run('leader-b','leader-team-claim',{...at,workerId:workerA,folderId:f.folderId}),{code:'42501'});
  await assert.rejects(run('leader-a','leader-team-claim',{...at,workerId:workerForeign,folderId:null}),{code:'42501'});
  await assert.rejects(run('leader-a','leader-team-claim',{...at,workerId:workerBlocked,folderId:null}),{code:'42501'});
  assert.deepEqual(await run('leader-a','leader-team-claim',{...at,workerId:workerA,folderId:f.folderId}),{state:'accepted'});
  assert.deepEqual(await run('leader-b','leader-team-claim',{...at,workerId:workerB,folderId:null}),{state:'accepted'});
  await assert.rejects(run('leader-b','leader-team-claim',{...at,workerId:workerA,folderId:null}),{code:'23505'});
  await assert.rejects(run('leader-b','leader-team-remove',{...at,workerId:workerA}),{code:'42501'});
  assert.equal((await scope(leadB,workerA)).visible,false);
  assert.equal((await scope()).has,true);
  assert.deepEqual(await run('admin','leader-team-name',{...org,leaderId:leadA,firstName:'Alex',lastName:'A'}),{state:'renamed'});
  assert.equal((await scope()).name,'Alex A');
  await assert.rejects(run('leader-b','leader-team-disable',{...org,leaderId:leadA,confirmed:true}),{code:'42501'});
  await assert.rejects(run('admin','leader-team-transfer',{...at,leaderId:leadA,replacementId:workerA,confirmed:true}),{code:'42501'});
  await assert.rejects(run('leader-b','leader-team-transfer',{...at,leaderId:leadA,replacementId:leadB,confirmed:true}),{code:'42501'});
  assert.deepEqual(await run('admin','leader-team-transfer',{...at,leaderId:leadA,replacementId:leadB,confirmed:true}),{state:'transferred'});
  assert.equal((await scope()).has,false);
  assert.equal((await scope()).leader,leadB);
  await assert.rejects(run('leader-a','leader-team-roster',at),{code:'42501'});
  const replacement=await run('leader-b','leader-team-roster',at);
  assert.deepEqual(workerIds(replacement),[workerA,workerB,workerLegacy]);
  assert.equal(replacement.folders.find(f=>f.id===replacement.workers.find(w=>w.membershipId===workerA)?.folderId)?.name,'Morning');
  assert.deepEqual(await run('admin','leader-team-disable',{...org,leaderId:leadB,confirmed:true}),{state:'revoked'});
  assert.equal((await scope()).leader,null);
  assert.equal((await scope()).placements,'approved');
  assert.equal((await scope()).shifts,1);
  assert.equal((await scope()).assignments,0);
 }finally{await db.close();}
});
