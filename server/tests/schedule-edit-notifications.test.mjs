import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createTeamHandler,createTeamStore} from '../lib/team-workflow.server.mjs';
import {workerScheduleRows} from '../../src/hosted/worker-schedule.ts';

const before=process.env.TIMEAX_TEAM_EDIT_PREDECESSOR;
const migration=readFileSync(new URL('../operator/schedule-edit-notifications.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const uuid=n=>'20000000-1111-4111-8111-'+String(n).padStart(12,'0');
const agency=uuid(1),factory=uuid(2),foreman=uuid(3),agencyAdmin=uuid(4),factoryAdmin=uuid(5),worker=uuid(6),peer=uuid(7),outsider=uuid(8),internal=uuid(9),site=uuid(10);
const origin='https://timeax.example.test',day='2090-06-11',plan={localDate:day,startTime:'06:00',endTime:'14:00'};
const identities=new Map([[agencyAdmin,agency],[foreman,factory],[factoryAdmin,factory],[worker,agency],[peer,agency],[outsider,agency]]);
const fprint='665e6ec0ad69446b1eec716d056cb3ac578bc161b71632076e8134ec55439de0';

test('schedule-update card uses the existing localizations and a private team notice rather than a second plan',()=>{
 const ui=readFileSync(new URL('../../src/hosted/TeamWorkflow.tsx',import.meta.url),'utf8');
 for(const lang of ['en','pl','ru','uk']){
  const labels=JSON.parse(readFileSync(new URL('../../src/i18n/locales/'+lang+'.json',import.meta.url),'utf8'));
  assert.ok(labels.workflow.notifications['schedule-updated'].trim());assert.ok(labels.nav.schedule.trim());
 }
 assert.match(ui,/team-notice-/);
 assert.match(ui,/v\.kind==='schedule-change'&&!v\.outgoing/);
 assert.match(ui,/!reminder&&v\.kind!=='schedule-change'/);
 const entry={id:uuid(20),kind:'schedule-change',outgoing:false,state:'active',siteId:site,payload:plan};
 assert.equal(workerScheduleRows([entry]).length,0);
 assert.equal(workerScheduleRows([{...entry,kind:'schedule'}]).length,1);
});

test('scoped schedule edit through HTTP creates one new inbox notice and push delivery per actual recipient',{skip:!before}, async()=>{
 const db=new PGlite();
 try{
  await db.exec([
   'CREATE ROLE timeax_team_owner NOINHERIT','CREATE ROLE timeax_team_login NOINHERIT',
   'CREATE SCHEMA timeax_core','CREATE SCHEMA timeax_team','CREATE SCHEMA timeax_api',
   'CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY, name text, state text)',
   'CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY, issuer text, subject text, active boolean)',
   'CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY, active boolean)',
   'CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY, organization_id uuid, identity_id uuid, organization_kind text, role text, state text)',
   'CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY, owner_organization_id uuid, name text, active boolean)',
   'CREATE TABLE timeax_core.worksite_organization_grants(organization_id uuid, worksite_id uuid, state text)',
   'CREATE TABLE timeax_core.inbox_dispositions(membership_id uuid,kind text,entry_id uuid,state text,PRIMARY KEY(membership_id,kind,entry_id))',
   "CREATE TABLE timeax_team.entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('message','absence','schedule')), site_id uuid,payload jsonb NOT NULL,state text NOT NULL DEFAULT 'active',revision int NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp())",
   'CREATE TABLE timeax_team.deliveries(entry_id uuid,recipient uuid,read_at timestamptz,PRIMARY KEY(entry_id,recipient))',
   'CREATE TABLE timeax_team.accountant_invitations(id uuid,organization_id uuid,recipient_email text,revoked_at timestamptz,accepted_at timestamptz,expires_at timestamptz)',
   'CREATE TABLE timeax_team.templates(identity_id uuid,id uuid,name text)',
   'CREATE TABLE timeax_team.events(actor uuid,operation_id uuid,action text,input jsonb,result jsonb,before_value jsonb,PRIMARY KEY(actor,operation_id))',
   'CREATE TABLE timeax_team.fixture_assignment(member uuid,site uuid)',
   'CREATE TABLE timeax_team.fixture_contact(sender uuid,recipient uuid,site uuid)',
   'CREATE TABLE timeax_team.fixture_push(entry uuid,worker uuid)',
   "CREATE FUNCTION timeax_team.can_contact(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM timeax_team.fixture_contact WHERE sender=$1 AND recipient=$2 AND site=$3) $$",
   "CREATE FUNCTION timeax_team.assigned(uuid,uuid,timestamptz DEFAULT NULL,timestamptz DEFAULT NULL) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM timeax_team.fixture_assignment WHERE member=$1 AND site=$2) $$",
   "CREATE FUNCTION timeax_core.leader_team_display_name(uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'Fixture leader'::text $$",
   "CREATE FUNCTION timeax_team.capture_fixture_push() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.read_at IS NULL THEN INSERT INTO timeax_team.fixture_push VALUES(NEW.entry_id,NEW.recipient); END IF; RETURN NEW; END $$",
   'CREATE TRIGGER timeax_push_team_delivery AFTER INSERT ON timeax_team.deliveries FOR EACH ROW EXECUTE FUNCTION timeax_team.capture_fixture_push()',
   'ALTER TABLE timeax_team.entries OWNER TO timeax_team_owner',
   'ALTER TABLE timeax_team.entries ENABLE ROW LEVEL SECURITY',
   'ALTER TABLE timeax_team.deliveries ENABLE ROW LEVEL SECURITY',
   'CREATE POLICY team_deliveries ON timeax_team.deliveries FOR ALL TO timeax_team_owner USING(true) WITH CHECK(true)',
   'GRANT USAGE ON SCHEMA timeax_api,timeax_team,timeax_core TO timeax_team_owner',
   'GRANT USAGE ON SCHEMA timeax_api TO timeax_team_login',
   'GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA timeax_team,timeax_core TO timeax_team_owner',
   'GRANT timeax_team_owner TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET FALSE GRANTED BY postgres'
  ].join(';\n')+';');
  await db.exec(readFileSync(before,'utf8'));
  await db.exec("ALTER FUNCTION timeax_api.team_workflow(text,text,text,jsonb,jsonb) OWNER TO timeax_team_owner; REVOKE ALL ON FUNCTION timeax_api.team_workflow(text,text,text,jsonb,jsonb) FROM PUBLIC; GRANT EXECUTE ON FUNCTION timeax_api.team_workflow(text,text,text,jsonb,jsonb) TO timeax_team_login");
  await db.exec(migration);
  assert.equal((await db.query("SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure),'UTF8')),'hex') AS fp")).rows[0].fp,fprint);
  assert.deepEqual((await db.query("SELECT admin_option,inherit_option,set_option FROM pg_auth_members WHERE roleid='timeax_team_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole")).rows,[{admin_option:false,inherit_option:false,set_option:false}]);
  for(const [id,name] of [[agency,'Agency'],[factory,'Factory']])await db.query("INSERT INTO timeax_core.organizations VALUES($1,$2,'active')",[id,name]);
  await db.query("INSERT INTO timeax_core.identity_issuers VALUES($1,true)",[ISSUER]);
  for(const [id,role] of [[agencyAdmin,'agency_admin'],[foreman,'team_leader'],[factoryAdmin,'factory_admin'],[worker,'worker'],[peer,'worker'],[outsider,'worker']]){
   const organizationId=identities.get(id);
   await db.query('INSERT INTO timeax_core.identities VALUES($1::uuid,$2,$1::uuid::text,true)',[id,ISSUER]);
   await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$1,$3,$4,'active')",[id,organizationId,organizationId===agency?'agency':'factory',role]);
  }
  for(const [id,org] of [[site,factory],[internal,agency]])await db.query("INSERT INTO timeax_core.worksites VALUES($1,$2,'Site',true)",[id,org]);
  for(const [admin,where] of [[agencyAdmin,internal],[foreman,site],[factoryAdmin,site]]){
   for(const person of [worker,peer])await db.query('INSERT INTO timeax_team.fixture_contact VALUES($1,$2,$3)',[admin,person,where]);
  }
  for(const [person,where] of [[worker,site],[worker,internal],[peer,site],[peer,internal],[foreman,site]])await db.query('INSERT INTO timeax_team.fixture_assignment VALUES($1,$2)',[person,where]);
  const asLane=async f=>{try{return await db.transaction(async tx=>{await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_team_login');return f(tx)})}finally{await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;')}};
  const store=createTeamStore({query:(sql,args)=>asLane(tx=>tx.query(sql,args)).catch(e=>{if(!['42501','23505'].includes(e?.code))console.error(e.code,e.message,e.where);throw e})});
  const route=subject=>createTeamHandler({origin,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject,emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+5000,isActive:async()=>true}),store});
  const request=(who,action,body)=>route(who)(new Request(origin+'/api/team/'+identities.get(who)+'/'+action,body?{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}:{}));
  const ok=async(...args)=>{const a=await request(...args),data=await a.json();assert.equal(a.status,200,JSON.stringify(data));return data};
  const kind=(ctx,k)=>ctx.entries.filter(e=>e.kind===k);
  for(const [i,sender,where] of [[0,agencyAdmin,internal],[1,foreman,site],[2,factoryAdmin,site]]){
   const base=20+i*10;
   const thePlan=await ok(sender,'schedule',{operationId:uuid(base),siteId:where,recipients:[worker,peer],payload:plan});
   await ok(worker,'read',{id:thePlan.id});
   await ok(peer,'read',{id:thePlan.id});
   await db.query("INSERT INTO timeax_core.inbox_dispositions VALUES($1,'team-notice',$2,'archived')",[worker,thePlan.id]);
   const same=await ok(sender,'update-plan',{operationId:uuid(base+1),id:thePlan.id,revision:1,payload:plan});
   assert.equal(same.revision,2);
   assert.equal(kind(await ok(worker,'context'),'schedule-change').length,i);
   const payload={...plan,startTime:'07:00'},body={operationId:uuid(base+2),id:thePlan.id,revision:2,payload};
   const saved=await ok(sender,'update-plan',body);assert.equal(saved.revision,3);
   assert.deepEqual(await ok(sender,'update-plan',body),saved);
   assert.equal((await request(sender,'update-plan',{...body,operationId:uuid(base+3)})).status,409);
   assert.equal((await request(worker,'update-plan',{...body,revision:3,operationId:uuid(base+4)})).status,403);
   const result=await ok(worker,'context');
   const notices=kind(result,'schedule-change');assert.equal(notices.length,i+1);
   const note=notices.find(note=>!note.read);assert.ok(note);assert.deepEqual(note.payload,payload);
   assert.notEqual(note.id,thePlan.id);
   assert.equal(result.unread,1);
   assert.equal(result.entries.find(e=>e.id===thePlan.id).read,true);
   const activePlan=workerScheduleRows(result.entries).find(e=>e.id===thePlan.id);
   assert.equal(activePlan.start,'07:00');
   assert.equal(kind(await ok(sender,'context'),'schedule-change').length,0);
   assert.equal(kind(await ok(outsider,'context'),'schedule-change').length,0);
   assert.ok(kind(await ok(peer,'context'),'schedule-change').some(n=>n.id===note.id));
   assert.equal((await request(outsider,'read',{id:note.id})).status,403);
   assert.deepEqual((await db.query('SELECT worker FROM timeax_team.fixture_push WHERE entry=$1 ORDER BY worker',[note.id])).rows,[{worker},{worker:peer}]);
   assert.deepEqual((await db.query('SELECT state FROM timeax_core.inbox_dispositions WHERE membership_id=$1 AND entry_id=$2',[worker,thePlan.id])).rows,[{state:'archived'}]);
   assert.deepEqual(await ok(worker,'read',{id:note.id}),{read:true});
   assert.equal((await ok(worker,'context')).unread,0);
  }
 }finally{await db.close()}
});
