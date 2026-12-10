import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createFactorySetupHandler} from '../lib/factory-enrollment.server.mjs';
import {PGlite} from '@electric-sql/pglite';
import {createLeaderAccess} from '../lib/leader-access.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {ownStaffInput} from '../lib/factory-own-staff.server.mjs';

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

test('admin assignment HTTP requires strict DTO and same scoped worker/leader/folder write receipt',async()=>{
 const input={...org,leaderId:leadA,workerId:ownWorker,folderId:null,confirmed:true};
 const receipt={...input,state:'assigned'};delete receipt.confirmed;
 let result={...receipt,workerId:agencyWorker};
 const h=createFactorySetupHandler({origin,productionRoles:true,now:()=>1,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:admin,
  emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true}),store:{invoke:async(actor,action,body)=>{
  assert.deepEqual(actor,{issuer:ISSUER,subject:admin});assert.equal(action,'leader-team-assign-own');assert.deepEqual(body,input);return result;
 }}});
 const send=b=>h(new Request(origin+'/api/factory-setup/leader-team-assign-own',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(b)}));
 assert.equal((await send({...input,confirmed:false})).status,400);
 assert.equal((await send({...input,role:'factory_admin'})).status,400);
 assert.equal((await send(input)).status,503);
 result=receipt;
 assert.deepEqual(await (await send(input)).json(),receipt);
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
   'ALTER TABLE timeax_core.memberships ENABLE ROW LEVEL SECURITY;',
   'CREATE POLICY factory_setup_read ON timeax_core.memberships FOR SELECT TO timeax_factory_setup_owner USING(true);',
   'CREATE POLICY factory_setup_lock ON timeax_core.memberships FOR UPDATE TO timeax_factory_setup_owner USING(true) WITH CHECK(false);',
   "CREATE POLICY factory_leader_member_insert ON timeax_core.memberships FOR INSERT TO timeax_factory_setup_owner WITH CHECK(role=''team_leader'' AND organization_kind=''factory'');",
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
  const beforeActions="'leader-team-admin','leader-team-name','leader-team-disable','leader-team-transfer') THEN";
  await db.exec(
   "CREATE FUNCTION timeax_api.factory_setup(issuer text,subject text,action text,body jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ BEGIN IF action IN ('leader-team-roster','leader-team-folder','leader-team-claim',"+beforeActions+" RETURN timeax_core.leader_team_operation(issuer,subject,action,body); END IF; RAISE EXCEPTION 'Action unavailable' USING ERRCODE='22023'; END $$;"+
   "ALTER FUNCTION timeax_api.factory_setup(text,text,text,jsonb) OWNER TO timeax_factory_setup_owner;"+
   "GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_setup_login;");
  const getDef=async()=>(await db.query("SELECT pg_get_functiondef('timeax_api.factory_setup(text,text,text,jsonb)'::regprocedure) AS d")).rows[0].d;
  const sha=d=>createHash('sha256').update(d).digest('hex');
  const currentDef=await getDef(),expectedDef=currentDef.replace(beforeActions,beforeActions.replace("') THEN","','leader-team-assign-own') THEN"));
  const assignMigration=await file('factory-admin-assign-own-staff-team.sql');
  // Change only the disposable public dispatcher's two pins. The private roster and write use the exact deployed plan and pins.
  await db.exec(assignMigration.replace('d39873bf995423dd18e3678df97f0a83d3f1c638bdcff8422ced1560b9952cd3',sha(currentDef))
    .replace('852c22b19a51573a275fdc9a0d700a356d631c945fabb214256bf76fa03a5e7c',sha(expectedDef)));
  const roster=(actor,action,body=org)=>call('timeax_factory_setup_login','timeax_api.factory_setup',actor,action,body);
  const a=await roster(leadA,'leader-team-roster'),b=await roster(leadB,'leader-team-roster');
  assert.equal(a.workerScope,'own');assert.equal(b.workerScope,'agency');
  assert.deepEqual(a.workers.map(w=>w.membershipId),[ownWorker]);
  assert.deepEqual(b.workers.map(w=>w.membershipId),[agencyWorker]);
  const claim=(leader,workerId)=>roster(leader,'leader-team-claim',{...org,workerId});
  for(const [leader,worker] of [[leadA,agencyWorker],[leadA,foreignWorker],[leadB,ownWorker]])
   await assert.rejects(claim(leader,worker),/Worker unavailable/);
  assert.deepEqual(await claim(leadB,agencyWorker),{state:'accepted'});
  const assignBody={...org,leaderId:own.membershipId,workerId:ownWorker,confirmed:true,folderId:null};
  const assign=(subject=admin,overrides={})=>roster(subject,'leader-team-assign-own',{...assignBody,...overrides});
  await assert.rejects(assign(leadA),/Factory admin required/);
  await assert.rejects(assign(admin,{workerId:agencyWorker}),/direct worker/);
  await assert.rejects(assign(admin,{workerId:foreignWorker}),/direct worker/);
  await assert.rejects(assign(admin,{leaderId:leadB}),/own-staff foreman/);
  await assert.rejects(assign(admin,{worksiteId:remote}),/Owned worksite/);
  await assert.rejects(assign(admin,{folderId:uid(200)}),/Foreman folder at this worksite/);
  const ownFolder=await roster(leadA,'leader-team-folder',{...org,name:'Own team'});
  const assigned={state:'assigned',...org,leaderId:own.membershipId,workerId:ownWorker,folderId:ownFolder.folderId};
  assert.deepEqual(await assign(admin,{folderId:ownFolder.folderId}),assigned);
  // Same target and folder is idempotent and only the authorized foreman receives the worker.
  assert.deepEqual(await assign(admin,{folderId:ownFolder.folderId}),assigned);
  const current=await roster(leadA,'leader-team-roster');
  assert.equal(current.workers[0].accepted,true);assert.equal(current.workers[0].folderId,ownFolder.folderId);
  const management=await roster(admin,'leader-team-admin',{organizationId:factory});
  assert.equal(management.canAssignOwnStaff,true);
  assert.deepEqual(management.ownStaffTeamAssignments,[{worksiteId:site,leaderId:own.membershipId,workerId:ownWorker,folderId:ownFolder.folderId}]);
  await access(admin,'prepare-own',{...org,...tags(5),startsAt:'2026-01-01'});
  const second=await access(uid(25),'activate',tags(5));
  await assert.rejects(assign(admin,{leaderId:second.membershipId}),/already in another team/);
  assert.deepEqual((await roster(uid(25),'leader-team-roster')).workers,[]);
  await assert.rejects(roster(admin,'leader-team-transfer',{...org,leaderId:own.membershipId,replacementId:leadB,confirmed:true}),/Two active verified foremen at this worksite required/);
  const canSchedule=async (leader,worker)=>{
   return (await db.query('SELECT timeax_team.can_contact($1,$2,$3) AS v',[leader,worker,site])).rows[0].v;
  };
  assert.equal(await canSchedule(own.membershipId,ownWorker),true);
  assert.equal(await canSchedule(own.membershipId,agencyWorker),false);
  assert.equal(await canSchedule(leadB,agencyWorker),true);
  assert.equal(await canSchedule(leadB,ownWorker),false);
  assert.equal(await canSchedule(own.membershipId,foreignWorker),false);
  // Deploy the exact mixed-timesheet migration on the real team functions and the internal ledger.
  await db.exec("CREATE ROLE timeax_factory_timecards_login NOINHERIT; CREATE ROLE timeax_factory_timecards_owner NOLOGIN; ALTER TABLE timeax_core.worksites ADD COLUMN name text DEFAULT 'Factory'; CREATE TABLE timeax_core.member_display_names(organization_id uuid,membership_id uuid,display_name text);");
  const ledger=await file('factory-own-staff.sql');
  await db.exec(ledger.slice(ledger.indexOf('-- These tables serve factory employee'),ledger.indexOf('CREATE TEMP TABLE factory_own_staff_role_lease')));
  await db.exec(await file('factory-own-staff-dated-rates.sql'));
  const monthly=(actor,role,action,body)=>db.query('SELECT timeax_core.factory_own_staff_action($1,$2,$3,$2,$4,$5) AS v',
   [factory,actor,role,action,{organizationId:factory,...body}]).then(r=>r.rows[0].v);
  const scope={month:'2026-03',worksiteId:site};
  const schemaCreate=async()=>(await db.query("SELECT has_schema_privilege('timeax_factory_setup_owner','timeax_core','CREATE') AS yes")).rows[0].yes;
  const beforeSchemaCreate=await schemaCreate();
  await db.exec(await file('factory-mixed-foreman-timesheets.sql'));
  assert.equal(await schemaCreate(),beforeSchemaCreate);
  assert.equal((await roster(leadB,'leader-team-roster')).canSendOwnTimesheets,false);
  await assert.rejects(monthly(leadB,'team_leader','own-staff-delivery-preview',scope),/Direct factory staff only/);
  assert.equal((await db.query("SELECT has_function_privilege('authenticated','timeax_core.leader_own_sheet_worker(uuid,uuid,uuid)','EXECUTE') AS yes")).rows[0].yes,false);
  const directTwo=uid(35);
  await add(directTwo,factory,'factory','worker',site);
  await assert.rejects(claim(leadB,directTwo),/Worker unavailable/);
  await assert.rejects(assign(leadB,{workerId:directTwo,leaderId:leadB}),/Factory admin required/);
  await assign(admin,{workerId:directTwo,leaderId:leadB});
  assert.equal((await roster(leadB,'leader-team-roster')).canSendOwnTimesheets,true);
  assert.deepEqual((await roster(leadB,'leader-team-roster')).workers.map(w=>w.membershipId),[agencyWorker]);
  assert.equal(await canSchedule(leadB,agencyWorker),true);
  assert.equal(await canSchedule(leadB,directTwo),false); // existing permissions outside the requested timesheet are unchanged
  const operationId=uid(220);
  const shift={workerId:directTwo,worksiteId:site,localDate:'2026-03-08',startTime:'06:00',endTime:'14:00',breakStatus:'not-taken',breakMinutes:0,breakTreatment:'unpaid',comment:'',operationId};
  await assert.rejects(monthly(leadB,'team_leader','own-staff-record',shift),/Direct factory staff only/);
  const original=await monthly(admin,'factory_admin','own-staff-record',ownStaffInput('own-staff-record',shift,'factory_admin'));
  const context=await monthly(leadB,'team_leader','own-staff-context',{month:scope.month});
  assert.deepEqual(context.workers.map(w=>w.id),[directTwo]);
  await assert.rejects(monthly(leadB,'team_leader','own-staff-delivery-preview',{...scope,workerIds:[agencyWorker]}),/Own assigned workers/);
  await assert.rejects(monthly(leadB,'team_leader','own-staff-delivery-preview',{...scope,workerIds:[ownWorker]}),/Own assigned workers/);
  await assert.rejects(monthly(leadB,'team_leader','own-staff-delivery-preview',{...scope,worksiteId:remote}),/Own assigned factory site/);
  const preview=await monthly(leadB,'team_leader','own-staff-delivery-preview',scope);
  assert.deepEqual(preview.rows.map(row=>row.id),[original.id]);
  const transmit={...scope,expectedDigest:preview.digest,operationId:uid(221)};
  const delivery=await monthly(leadB,'team_leader','own-staff-send-sheet',transmit);
  assert.equal(delivery.state,'pending');
  assert.deepEqual(await monthly(leadB,'team_leader','own-staff-send-sheet',transmit),delivery);
  const office=await monthly(admin,'factory_admin','own-staff-context',{month:scope.month});
  assert.equal(office.deliveries.some(d=>d.id===delivery.id),true);
  assert.equal((await monthly(admin,'factory_admin','own-staff-approve-delivery',{id:delivery.id,revision:1,operationId:uid(222)})).state,'approved');
  const finalPreview=await monthly(admin,'factory_admin','own-staff-sheet-preview',{month:scope.month});
  const sheet=await monthly(admin,'factory_admin','own-staff-save-sheet',{month:scope.month,expectedDigest:finalPreview.digest,operationId:uid(223)});
  const draft=await monthly(admin,'factory_admin','own-staff-save-payslip',{month:scope.month,workerId:directTwo,sheetId:sheet.id,rateCents:3000,deductions:[],revision:0,operationId:uid(224)});
  assert.equal(draft.grossCents,24000);
  assert.equal((await monthly(admin,'factory_admin','own-staff-issue-payslip',{id:draft.id,revision:1,confirmed:true,operationId:uid(225)})).state,'issued');
  await db.query("UPDATE timeax_core.worksite_membership_grants SET state='revoked' WHERE membership_id=$1",[directTwo]);
  assert.equal((await roster(leadB,'leader-team-roster')).canSendOwnTimesheets,false);
  await assert.rejects(monthly(leadB,'team_leader','own-staff-context',{month:scope.month}),/Direct factory staff only/);
  await db.query("UPDATE timeax_core.worksite_membership_grants SET state='revoked' WHERE membership_id=$1",[ownWorker]);
  assert.equal(await canSchedule(own.membershipId,ownWorker),false);
 }finally{await db.close()}
});
