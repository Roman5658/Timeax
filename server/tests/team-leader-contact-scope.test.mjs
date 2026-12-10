import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createTeamHandler} from '../lib/team-workflow.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const id=n=>'12345678-1200-4200-8200-'+String(n).padStart(12,'0');
const factory=id(1),a=id(2),b=id(3),c=id(4),site=id(5),otherSite=id(6);
const leader=id(10),otherLeader=id(11),a1=id(12),b1=id(13),a2=id(14),c1=id(15),aAdmin=id(16),bAdmin=id(17),cAdmin=id(18),factoryAdmin=id(19);
const exactTeamHash='3e1de17cad9d2b41a0e18928d1fe76e12589034cffcc80eea06458c8404afdbc';
const exactLiveHash='2fd7b34a0f51def037689a63dd2cf46995658e358a32e0e7ff7448852fc5b5e6';
test('leader chat restricts shared-site workers and agencies to their actual assigned foreman',async()=>{
 const db=new PGlite();
 await db.waitReady;
 try {
  await db.exec(`
   CREATE SCHEMA timeax_core;
   CREATE SCHEMA timeax_api;
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY, name text NOT NULL, kind text NOT NULL, state text DEFAULT 'active');
   CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY, active boolean DEFAULT true);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY, issuer text NOT NULL, subject text NOT NULL, active boolean DEFAULT true);
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY, organization_id uuid NOT NULL, organization_kind text NOT NULL, identity_id uuid NOT NULL, role text NOT NULL, state text DEFAULT 'active');
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY, name text NOT NULL, owner_organization_id uuid NOT NULL, active boolean DEFAULT true);
   CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid, organization_id uuid, membership_id uuid, state text DEFAULT 'active', valid_from timestamptz DEFAULT '-infinity', valid_until timestamptz);
   CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid, organization_id uuid, state text DEFAULT 'active');
   CREATE TABLE timeax_core.factory_worker_placements(worksite_id uuid, agency_id uuid, membership_id uuid, state text DEFAULT 'approved', starts_at timestamptz DEFAULT '-infinity');
   CREATE TABLE timeax_core.fixture_leader_workers(leader uuid, worker uuid, site uuid, PRIMARY KEY (leader,worker,site));
   CREATE FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS
    $$SELECT EXISTS(SELECT 1 FROM timeax_core.fixture_leader_workers WHERE leader=$1 AND worker=$2 AND site=$3)$$;
   CREATE TABLE timeax_core.fixture_leader_labels(membership uuid PRIMARY KEY,label text);
   CREATE FUNCTION timeax_core.leader_team_display_name(uuid) RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS
    $$SELECT label FROM timeax_core.fixture_leader_labels WHERE membership=$1$$;
   REVOKE ALL ON FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid),timeax_core.leader_team_display_name(uuid) FROM PUBLIC;
   INSERT INTO timeax_core.identity_issuers(issuer) VALUES ('fixture');
  `);
  const baseline=await readFile(new URL('../operator/team-workflow.sql',import.meta.url),'utf8');
  // The installed Team RPC includes the newer factory-admin outbox guard.
  await db.exec(baseline.replace('WHERE e.sender=m.id OR d.recipient=m.id', "WHERE (e.sender=m.id AND (m.role<>'factory_admin' OR e.kind<>'schedule' OR EXISTS(SELECT 1 FROM timeax_core.worksites fw WHERE fw.id=e.site_id AND fw.active AND fw.owner_organization_id=org))) OR d.recipient=m.id"));
  await db.exec(`
   GRANT SELECT ON timeax_core.fixture_leader_workers,timeax_core.fixture_leader_labels TO timeax_team_owner;
   GRANT EXECUTE ON FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid),timeax_core.leader_team_display_name(uuid) TO timeax_team_owner;
   GRANT timeax_team_owner TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
   CREATE FUNCTION timeax_api.fixture_remove_leader_worker(uuid,uuid,uuid) RETURNS void SECURITY DEFINER LANGUAGE sql SET search_path=pg_catalog,pg_temp AS
    $$DELETE FROM timeax_core.fixture_leader_workers WHERE leader=$1 AND worker=$2 AND site=$3$$;
  `);
  const hash=async q=>(await db.query("SELECT encode(sha256(convert_to(pg_get_functiondef($1::regprocedure),'UTF8')),'hex') AS fp",[q])).rows[0].fp;
  const teamFn='timeax_api.team_workflow(text,text,text,jsonb,jsonb)', contactFn='timeax_team.can_contact(uuid,uuid,uuid)';
  const initialTeamHash=await hash(teamFn),fixtureHash=await hash(contactFn);
  const migration=await readFile(new URL('../operator/team-leader-contact-scope.sql',import.meta.url),'utf8');
  assert.ok(migration.includes(exactLiveHash));
  await db.exec(migration.replace(exactLiveHash,fixtureHash).replaceAll(exactTeamHash,initialTeamHash));
  assert.notEqual(await hash(teamFn),initialTeamHash,'the name projection changes the exact public RPC pin');
  assert.notEqual(await hash(contactFn),fixtureHash);
  const grouping=process.env.TIMEAX_TEST_TEAM_GROUPING_BASE;
  if(grouping){
   // Use the exact deployed code with its original line endings, but no real data.
   await db.exec(JSON.parse(await readFile(grouping,'utf8')));
   const migration=(await readFile(new URL('../operator/keep-schedule-save-batches.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
   const parts=migration.split('DO $schedule$');assert.equal(parts.length,3);
   await db.exec(parts[0]+'DO $schedule$'+parts[1]+'\nCOMMIT;');
   if(process.env.TIMEAX_TEST_FACTORY_GROUPING_BASE){
    await db.exec(`
     CREATE ROLE timeax_factory_setup_owner NOLOGIN;
     CREATE ROLE timeax_factory_setup_login LOGIN NOINHERIT;
     GRANT USAGE,CREATE ON SCHEMA timeax_api TO timeax_factory_setup_owner;
     GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_setup_login;
     GRANT USAGE ON SCHEMA timeax_core,timeax_team TO timeax_factory_setup_owner;
     GRANT SELECT ON timeax_team.entries,timeax_team.deliveries,timeax_core.memberships,timeax_core.identities,timeax_core.identity_issuers,timeax_core.organizations,timeax_core.worksite_membership_grants,timeax_core.worksite_organization_grants,timeax_core.factory_worker_placements TO timeax_factory_setup_owner;
     GRANT SELECT,UPDATE ON timeax_core.worksites TO timeax_factory_setup_owner;
     CREATE POLICY fixture_factory_entries ON timeax_team.entries FOR SELECT TO timeax_factory_setup_owner USING(true);
     CREATE POLICY fixture_factory_deliveries ON timeax_team.deliveries FOR SELECT TO timeax_factory_setup_owner USING(true);
     GRANT EXECUTE ON FUNCTION timeax_team.assigned(uuid,uuid,timestamptz,timestamptz) TO timeax_factory_setup_owner;
     CREATE FUNCTION timeax_api.fixture_factory_schedule_row(uuid,uuid,uuid,jsonb) RETURNS uuid SECURITY DEFINER LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $f$
     DECLARE created uuid;
     BEGIN
      INSERT INTO timeax_team.entries(sender,site_id,kind,payload) VALUES($1,$2,'schedule',$4) RETURNING id INTO created;
      INSERT INTO timeax_team.deliveries(entry_id,recipient) VALUES(created,$3);
      RETURN created;
     END $f$;
     CREATE TABLE timeax_core.factory_connection_requests(id uuid);
     CREATE TABLE timeax_core.factory_leader_invitations(id uuid);
     CREATE TABLE timeax_core.worksite_setup_operations(id uuid);
     CREATE TABLE timeax_core.factory_roster_units(id uuid);
     CREATE FUNCTION timeax_core.check_worker_principal(text,text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN RETURN; END $f$;
     CREATE FUNCTION timeax_core.setup_admin(text,text,uuid,text) RETURNS uuid LANGUAGE plpgsql AS $f$
     DECLARE selected uuid;
     BEGIN
      SELECT m.id INTO selected FROM timeax_core.memberships m WHERE m.identity_id=$2::uuid AND m.organization_id=$3 AND m.role='factory_admin';
      IF selected IS NULL THEN RAISE EXCEPTION 'wrong role' USING ERRCODE='42501';END IF;
      RETURN selected;
     END $f$;
    `);
    await db.exec(JSON.parse(await readFile(process.env.TIMEAX_TEST_FACTORY_GROUPING_BASE,'utf8')));
    await db.exec("ALTER FUNCTION timeax_api.factory_setup(text,text,text,jsonb) OWNER TO timeax_factory_setup_owner; GRANT EXECUTE ON FUNCTION timeax_api.factory_setup(text,text,text,jsonb) TO timeax_factory_setup_login;");
    await db.exec(parts[0]+'DO $schedule$'+parts[2]);
   }
  }
  for(const [org,name,kind] of [[factory,'Factory','factory'],[a,'Agency A','agency'],[b,'Agency B','agency'],[c,'Agency C','agency']]){
   await db.query('INSERT INTO timeax_core.organizations(id,name,kind) VALUES($1,$2,$3)',[org,name,kind]);
  }
  for(const w of [site,otherSite])await db.query("INSERT INTO timeax_core.worksites(id,name,owner_organization_id) VALUES($1,'Site',$2)",[w,factory]);
  for(const company of [a,b,c])await db.query('INSERT INTO timeax_core.worksite_organization_grants(worksite_id,organization_id) VALUES($1,$2)',[site,company]);
  for(const [who,org,kind,role,location] of [
   [leader,factory,'factory','team_leader',site],[otherLeader,factory,'factory','team_leader',site],
   [a1,a,'agency','worker',site],[a2,a,'agency','worker',site],[b1,b,'agency','worker',site],[c1,c,'agency','worker',site],
   [factoryAdmin,factory,'factory','factory_admin'],[aAdmin,a,'agency','agency_admin'],[bAdmin,b,'agency','agency_admin'],[cAdmin,c,'agency','agency_admin']]){
   await db.query("INSERT INTO timeax_core.identities(id,issuer,subject) VALUES($1,'fixture',$1::uuid::text)",[who]);
   await db.query('INSERT INTO timeax_core.memberships(id,organization_id,organization_kind,identity_id,role) VALUES($1,$2,$3,$1,$4)',[who,org,kind,role]);
   if(location)await db.query('INSERT INTO timeax_core.worksite_membership_grants(worksite_id,organization_id,membership_id) VALUES($1,$2,$3)',[location,org,who]);
   if(location&&kind==='agency')await db.query('INSERT INTO timeax_core.factory_worker_placements(worksite_id,agency_id,membership_id) VALUES($1,$2,$3)',[location,org,who]);
  }
  for(const [who,worker] of [[leader,a1],[leader,b1],[otherLeader,a2],[otherLeader,c1]])
    await db.query('INSERT INTO timeax_core.fixture_leader_workers VALUES($1,$2,$3)',[who,worker,site]);
  await db.query("INSERT INTO timeax_core.fixture_leader_labels VALUES($1,'Anna Foreman'),($2,'Bela Foreman')",[leader,otherLeader]);
  const handle=(actor,organizationId,action,data={})=>db.transaction(async transaction=>{
   await transaction.exec('SET LOCAL SESSION AUTHORIZATION timeax_team_login');
   const r=await transaction.query("SELECT timeax_api.team_workflow('fixture',$1,$2,$3::jsonb,'{}') AS r",[actor,action,JSON.stringify({organizationId,...data})]);
   return r.rows[0].r;
  });
  let n=100;
  const send=(actor,org,peer,siteId=site)=>handle(actor,org,'message',{operationId:id(++n),siteId,recipients:[peer],payload:{text:'Scoped fixture'}});
  const context=(actor,org)=>handle(actor,org,'context');
  // Exercise the real public HTTP handler with distinct verified, isolated test sessions.
  const call=(actor,org,action,data)=>{
   const origin='https://timeax.example.test';
   const dispatch=createTeamHandler({origin,
    resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:actor,email:'test@example.test',
      emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true}),
    now:()=>1,store:{invoke:(session,kind,input)=>handle(session.subject,input.organizationId,kind,input)}
   });
   return dispatch(new Request(origin+'/api/team/'+org+'/'+action,{method:data?'POST':'GET',
    headers:data?{Origin:origin,'Content-Type':'application/json'}:undefined,body:data?JSON.stringify(data):undefined}));
  };
  const routes=[
   [a1,a,aAdmin,a,null], [aAdmin,a,a1,a,null],
   [a1,a,leader,factory,site], [leader,factory,a1,a,site],
   [leader,factory,bAdmin,b,site], [bAdmin,b,leader,factory,site]
  ];
  for(const [sender,senderOrg,receiver,receiverOrg,messageSite] of routes){
   const sent=await call(sender,senderOrg,'message',{operationId:id(++n),siteId:messageSite,recipients:[receiver],payload:{text:'Role route fixture'}});
   assert.equal(sent.status,200);
   const item=await sent.json();
   const inbox=await call(receiver,receiverOrg,'context');
   assert.equal(inbox.status,200);
   assert.ok((await inbox.json()).entries.some(entry=>entry.id===item.id&&!entry.outgoing&&!entry.read));
   const read=await call(receiver,receiverOrg,'read',{id:item.id});
   assert.equal(read.status,200);
  }
  assert.equal((await call(a1,b,'context')).status,403);
  const disallowed=await call(leader,factory,'message',{operationId:id(++n),siteId:site,recipients:[a2],payload:{text:'No other team'}});
  assert.equal(disallowed.status,403);
  const recipients=value=>value.recipients.map(r=>r.id).sort();
  assert.deepEqual(recipients(await context(leader,factory)),[a1,b1,aAdmin,bAdmin].sort());
  assert.deepEqual(recipients(await context(a1,a)),[leader,aAdmin].sort());
  assert.deepEqual((await context(a1,a)).recipients.filter(r=>r.displayName).map(r=>r.displayName),['Anna Foreman']);
  assert.deepEqual((await context(aAdmin,a)).recipients.filter(r=>r.displayName).map(r=>r.displayName).sort(),['Anna Foreman','Bela Foreman']);
  assert.deepEqual((await context(bAdmin,b)).recipients.filter(r=>r.displayName).map(r=>r.displayName),['Anna Foreman']);
  assert.deepEqual(recipients(await context(bAdmin,b)),[leader,b1].sort());
  const message=await send(leader,factory,a1);
  const groupMessage=await handle(leader,factory,'message',{operationId:id(++n),siteId:site,recipients:[a1,b1],payload:{text:'Group fixture'}});
  const schedulePayload={startAt:'2035-09-11T09:00:00Z',endAt:'2035-09-11T17:00:00Z'};
  const schedule=await handle(leader,factory,'schedule',{operationId:id(++n),siteId:site,recipients:[a1,b1],payload:schedulePayload});
  if(grouping){
   const sameBatch=id(++n),plan1={...schedulePayload,localDate:'2035-09-11',startTime:'11:00',endTime:'19:00',planBatchId:sameBatch};
   const plan2={...plan1,localDate:'2035-09-12',startAt:'2035-09-12T09:00:00Z',endAt:'2035-09-12T17:00:00Z'};
   const save=(plan,targets=[a1],actor=leader)=>handle(actor,factory,'schedule',{operationId:id(++n),siteId:site,recipients:targets,payload:plan});
   const first=await save(plan1),second=await save(plan2);
   const other=await save({...plan2,planBatchId:id(++n)});
   const foreignSaved=await save(plan1,[a2],otherLeader);
   const visible=(await context(a1,a)).entries;
   const byId=item=>visible.find(e=>e.id===item.id)?.payload?.planBatchId;
   const firstBatch=byId(first);
   assert.match(firstBatch,/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
   assert.equal(firstBatch,byId(second));
   assert.notEqual(firstBatch,byId(other));
   assert.equal(byId(foreignSaved),undefined);
   const agencyPlans=(await context(aAdmin,a)).agencySchedule;
   const projected=item=>agencyPlans.find(e=>e.id===item.id)?.planBatchId;
   assert.equal(projected(first),firstBatch);
   assert.notEqual(projected(foreignSaved),firstBatch,'same client token cannot fuse plans from two foremen');
   const fixed=await handle(leader,factory,'update-plan',{operationId:id(++n),id:first.id,revision:first.revision,payload:{...plan1,planBatchId:id(++n),startAt:'2035-09-11T08:30:00Z',startTime:'10:30'}});
   assert.equal(fixed.id,first.id);
   assert.equal((await context(a1,a)).entries.find(e=>e.id===first.id).payload.planBatchId,firstBatch);
   if(process.env.TIMEAX_TEST_FACTORY_GROUPING_BASE){
    // Exercise the new read projection independently of the older fixture's contact helper.
    const fromFactory=(await db.query('SELECT timeax_api.fixture_factory_schedule_row($1,$2,$3,$4) AS id',[factoryAdmin,site,a1,JSON.stringify(plan2)])).rows[0];
    const open=(actor,organizationId)=>db.transaction(async transaction=>{
     await transaction.exec('SET LOCAL SESSION AUTHORIZATION timeax_factory_setup_login');
     return (await transaction.query("SELECT timeax_api.factory_setup('fixture',$1,'factory-schedule',$2::jsonb) AS result",[actor,JSON.stringify({organizationId,worksiteId:site,dateFrom:'2035-09-10',dateTo:'2035-09-16'})])).rows[0].result;
    });
    const planned=(await open(factoryAdmin,factory)).plans;
    assert.equal(planned.find(e=>e.id===first.id)?.planBatchId,firstBatch);
    assert.ok(planned.some(e=>e.id===fromFactory.id&&e.membershipId===a1), 'factory-authored plan included without separate leader assignment');
    await assert.rejects(open(aAdmin,a),{code:'42501'});
   }
  }
  const full=(await context(leader,factory)).entries.find(e=>e.id===schedule.id);
  assert.equal(full.canManage,true);
  assert.equal(full.recipientCount,2);
  assert.ok((await context(a1,a)).entries.some(e=>e.id===message.id));
  await send(a1,a,leader);
  await send(leader,factory,bAdmin);
  await send(bAdmin,b,leader);
  await send(aAdmin,a,a2,null);
  await send(a2,a,aAdmin,null);
  await assert.rejects(send(leader,factory,a2),{code:'42501'});
  await assert.rejects(send(a2,a,leader),{code:'42501'});
  await assert.rejects(send(leader,factory,cAdmin),{code:'42501'});
  await assert.rejects(send(cAdmin,c,leader),{code:'42501'});
  await assert.rejects(send(aAdmin,a,b1),{code:'42501'});
  await assert.rejects(send(leader,factory,a1,otherSite),{code:'42501'});
  await db.query('SELECT timeax_api.fixture_remove_leader_worker($1,$2,$3)',[leader,a1,site]);
  await assert.rejects(send(leader,factory,a1),{code:'42501'});
  await assert.rejects(handle(a1,a,'read',{id:message.id}),{code:'42501'});
  assert.ok(!(await context(a1,a)).entries.some(e=>e.id===message.id));
  const leaderEntries=(await context(leader,factory)).entries;
  assert.ok(!leaderEntries.some(e=>e.id===message.id),'former solo conversation is no longer visible');
  const remainingGroup=leaderEntries.find(e=>e.id===groupMessage.id);
  assert.deepEqual(remainingGroup.recipients,[b1]);
  assert.equal(remainingGroup.recipientCount,1);
  const remainingSchedule=leaderEntries.find(e=>e.id===schedule.id);
  assert.deepEqual(remainingSchedule.recipients,[b1]);
  assert.equal(remainingSchedule.canManage,false);
  await assert.rejects(handle(leader,factory,'update-plan',{operationId:id(++n),id:schedule.id,revision:schedule.revision,payload:schedulePayload}),{code:'42501'});
  await assert.rejects(handle(leader,factory,'cancel',{operationId:id(++n),id:schedule.id,revision:schedule.revision}),{code:'42501'});
  assert.ok((await context(b1,b)).entries.some(e=>e.id===schedule.id),'remaining worker keeps the schedule');
  await send(aAdmin,a,a1,null);
 } finally {await db.close();}
});
