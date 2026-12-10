import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Supply only pg_get_functiondef (no data) from the exact previous reviewed lane.
const baselinePath=process.env.TIMEAX_FACTORY_TIMECARDS_BASE_SQL;
const uuid=(n)=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
const factory=uuid(1),agency=uuid(2),foreign=uuid(3),site=uuid(4);
const leaderA=uuid(10),leaderB=uuid(11),owner=uuid(12),workerA=uuid(13),workerB=uuid(14),agencyAdmin=uuid(15),foreignAdmin=uuid(16);
const principal=member=>uuid(100+Number(member.slice(-2)));
const shiftA=uuid(31),shiftB=uuid(32),shiftC=uuid(33),placementA=uuid(34),placementB=uuid(35);
const d='2026-10-25',historical='2026-09-11',dayTime=(hour='08:00')=>d+'T'+hour+':00Z';
const sql=`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE ROLE timeax_factory_timecards_login LOGIN NOINHERIT;
 CREATE ROLE timeax_factory_timecards_owner NOLOGIN;
 CREATE ROLE timeax_nfc_calendar_owner NOLOGIN;
 CREATE ROLE timeax_timecards_owner NOLOGIN;
 CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
 CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean NOT NULL);
 CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
 CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text DEFAULT 'active',name text);
 CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,organization_kind text,identity_id uuid,role text,state text DEFAULT 'active');
 CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean DEFAULT true,name text);
 CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,owner_organization_id uuid,organization_id uuid,state text DEFAULT 'active');
 CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid,membership_id uuid,organization_id uuid,state text DEFAULT 'active',valid_from timestamptz,valid_until timestamptz,PRIMARY KEY(organization_id,worksite_id,membership_id));
 CREATE TABLE timeax_core.factory_timecard_modes(worksite_id uuid PRIMARY KEY,mode text,revision integer);
 CREATE TABLE timeax_core.factory_worker_placements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),agency_id uuid,worksite_id uuid,membership_id uuid,starts_at timestamptz,state text DEFAULT 'pending',requested_by uuid,decided_by uuid,UNIQUE(agency_id,worksite_id,membership_id));
 CREATE TABLE timeax_core.factory_timecard_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),worksite_id uuid,shift_id uuid,actor_identity uuid,operation_id uuid,action text,input jsonb,result jsonb,before_record jsonb,after_record jsonb,created_at timestamptz DEFAULT now());
 CREATE TABLE timeax_core.factory_timecard_shifts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),worksite_id uuid,agency_id uuid,membership_id uuid,local_date date,start_at timestamptz,end_at timestamptz,data jsonb,source text,state text,revision integer,created_at timestamptz DEFAULT now(), UNIQUE(membership_id,start_at,end_at));
 ALTER TABLE timeax_core.factory_timecard_shifts ENABLE ROW LEVEL SECURITY;
 CREATE POLICY owner_can_manage ON timeax_core.factory_timecard_shifts TO timeax_factory_timecards_owner USING(true) WITH CHECK(true);
 CREATE POLICY lanes_can_read ON timeax_core.factory_timecard_shifts FOR SELECT TO timeax_nfc_calendar_owner,timeax_timecards_owner USING(true);
 GRANT USAGE ON SCHEMA timeax_core TO timeax_nfc_calendar_owner,timeax_timecards_owner;
 GRANT SELECT (id,membership_id,start_at,end_at) ON timeax_core.factory_timecard_shifts TO timeax_nfc_calendar_owner,timeax_timecards_owner;
 CREATE TABLE timeax_core.payroll_sources(agency_id uuid,member_id uuid,payload jsonb);
 CREATE TABLE timeax_core.timecard_shifts(membership_id uuid,cancelled_at timestamptz,start_at timestamptz,end_at timestamptz);
 CREATE TABLE timeax_core.received_factory_timecards(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),worksite_id uuid,agency_id uuid,date_from date,date_to date,created_by uuid,snapshot jsonb,created_at timestamptz DEFAULT now(), UNIQUE(worksite_id,agency_id,date_from,date_to));
 CREATE TABLE timeax_core.leader_team_assignments(worksite_id uuid,worker_id uuid,leader_id uuid,PRIMARY KEY(worksite_id,worker_id));
 CREATE TABLE timeax_core.nfc_calendar_cards(id uuid PRIMARY KEY,worksite_id uuid);
 CREATE TABLE timeax_core.nfc_calendar_open(membership_id uuid PRIMARY KEY,card_id uuid);
 ALTER TABLE timeax_core.leader_team_assignments ENABLE ROW LEVEL SECURITY;
 ALTER TABLE timeax_core.nfc_calendar_cards ENABLE ROW LEVEL SECURITY;
 ALTER TABLE timeax_core.nfc_calendar_open ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON timeax_core.leader_team_assignments,timeax_core.nfc_calendar_cards,timeax_core.nfc_calendar_open FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login;
 CREATE TABLE timeax_core.fixture_nfc(site uuid,agency uuid, PRIMARY KEY(site,agency));
 CREATE FUNCTION timeax_core.connected_nfc_is_enabled(uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT EXISTS(SELECT 1 FROM timeax_core.fixture_nfc WHERE site=$1 AND agency=$2)';
 CREATE FUNCTION timeax_core.leader_team_for_worker(uuid,uuid) RETURNS uuid LANGUAGE sql AS 'SELECT leader_id FROM timeax_core.leader_team_assignments WHERE worker_id=$1 AND worksite_id=$2';
 CREATE FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT EXISTS(SELECT 1 FROM timeax_core.leader_team_assignments a JOIN timeax_core.worksite_membership_grants g ON g.worksite_id=a.worksite_id AND g.membership_id=a.worker_id AND g.state=''active'' AND g.valid_from<=clock_timestamp() WHERE leader_id=$1 AND worker_id=$2 AND a.worksite_id=$3)';
 CREATE FUNCTION timeax_core.factory_shift_worker(uuid,uuid,timestamptz DEFAULT NULL,timestamptz DEFAULT NULL) RETURNS boolean LANGUAGE sql AS
  'SELECT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.worksite_id=$1 AND g.membership_id=$2 AND g.state=''active'' AND ($3 IS NULL OR g.valid_from<=$3) AND ($4 IS NULL OR g.valid_until IS NULL OR g.valid_until>=$4))';
 CREATE FUNCTION timeax_api.my_worksites(text,text,uuid) RETURNS TABLE(worksite_id uuid) LANGUAGE sql AS
  'SELECT g.worksite_id FROM timeax_core.worksite_organization_grants g WHERE g.organization_id=$3 UNION SELECT w.id FROM timeax_core.worksites w WHERE w.owner_organization_id=$3';
 GRANT USAGE ON SCHEMA timeax_core TO timeax_factory_timecards_owner;
 GRANT USAGE,CREATE ON SCHEMA timeax_api TO timeax_factory_timecards_owner;
 GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_timecards_login,timeax_nfc_calendar_owner,timeax_timecards_owner;
 GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA timeax_core TO timeax_factory_timecards_owner;
 INSERT INTO timeax_core.identity_issuers VALUES('fixture',true);
 INSERT INTO timeax_core.organizations(id,kind,name) VALUES ('${factory}','factory','Own factory'),('${agency}','agency','Own agency'),('${foreign}','agency','Foreign agency');
 INSERT INTO timeax_core.worksites(id,owner_organization_id,name) VALUES ('${site}','${factory}','Shared site');
 INSERT INTO timeax_core.worksite_organization_grants(worksite_id,owner_organization_id,organization_id) VALUES('${site}','${factory}','${agency}');
 INSERT INTO timeax_core.leader_team_assignments VALUES('${site}','${workerA}','${leaderA}'),('${site}','${workerB}','${leaderB}');
 INSERT INTO timeax_core.factory_timecard_modes VALUES('${site}','self',11);
`;
const workerData=(start='08:00',end='16:00')=>({localDate:d,startTime:start,endTime:end,startAt:dayTime(start),endAt:dayTime(end),grossMinutes:480,breakMinutes:0,breakStatus:'not-taken',breakTreatment:'unpaid',paidMinutes:480,comment:''});

test('scoped PostgreSQL receipts allow two foremen to send the same month without exposing or locking each other’s workers',{skip:baselinePath?false:'Requires the exact previous function source via TIMEAX_FACTORY_TIMECARDS_BASE_SQL'},async()=>{
 const {PGlite}=await import(process.env.TIMEAX_PGLITE_MODULE?pathToFileURL(process.env.TIMEAX_PGLITE_MODULE).href:'@electric-sql/pglite');
 const db=new PGlite();await db.waitReady;
 try{
  await db.exec(sql);
  const old=await readFile(baselinePath,'utf8');
  assert.equal(createHash('sha256').update(old).digest('hex'),'30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f');
  await db.exec(old);
  await db.exec("ALTER FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) OWNER TO timeax_factory_timecards_owner");
  await db.exec(await readFile(new URL('../operator/factory-foreman-timesheets.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../operator/factory-worker-shift-management.sql',import.meta.url),'utf8'));
  await db.exec((await readFile(new URL('../operator/factory-worker-early-entry.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  await db.exec((await readFile(new URL('../operator/foreman-worker-placement.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  await db.exec((await readFile(new URL('../operator/factory-worker-nfc-review.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  await db.exec((await readFile(new URL('../operator/foreman-timesheet-exact-send.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  await db.exec(`CREATE FUNCTION timeax_api.fixture_lock(uuid,uuid,date,uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS 'SELECT timeax_core.factory_receipt_locks_shift($1,$2,$3,$4)';
   CREATE FUNCTION timeax_api.fixture_shift_flag(p_org uuid,p_member uuid,p_shift uuid,p_flag text)
   RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $flag$
   BEGIN
    IF p_flag='payroll' THEN INSERT INTO timeax_core.payroll_sources VALUES(p_org,p_member,jsonb_build_object('rows',jsonb_build_array(jsonb_build_object('id',p_shift))));
    ELSIF p_flag='no-payroll' THEN DELETE FROM timeax_core.payroll_sources;
    ELSIF p_flag='nfc' THEN UPDATE timeax_core.factory_timecard_shifts SET data=data||'{"nfcTaps":{}}'::jsonb WHERE id=p_shift;
    ELSIF p_flag='no-nfc' THEN UPDATE timeax_core.factory_timecard_shifts SET data=data-'nfcTaps' WHERE id=p_shift;
    END IF;
   END $flag$;
   CREATE FUNCTION timeax_api.fixture_open_nfc(p_site uuid,p_worker uuid,p_card uuid,p_open boolean)
   RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $open$
   BEGIN
    IF p_open THEN
     INSERT INTO timeax_core.nfc_calendar_cards VALUES(p_card,p_site) ON CONFLICT DO NOTHING;
     INSERT INTO timeax_core.nfc_calendar_open VALUES(p_worker,p_card);
    ELSE DELETE FROM timeax_core.nfc_calendar_open WHERE membership_id=p_worker;END IF;
   END $open$;
   CREATE FUNCTION timeax_api.fixture_completed_nfc(p_site uuid,p_org uuid,p_member uuid,p_identity uuid,p_shift uuid,p_data jsonb)
   RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $nfc$
   BEGIN
    INSERT INTO timeax_core.factory_timecard_shifts(id,worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision)
    VALUES(p_shift,p_site,p_org,p_member,(p_data->>'localDate')::date,(p_data->>'startAt')::timestamptz,(p_data->>'endAt')::timestamptz,p_data,'self','ready',1);
    INSERT INTO timeax_core.factory_timecard_events(worksite_id,shift_id,actor_identity,action,input)
     VALUES(p_site,p_shift,p_identity,'create','{"source":"nfc-stationary-web"}');
   END $nfc$;
   CREATE FUNCTION timeax_api.fixture_reteam(p_site uuid,p_worker uuid,p_leader uuid)
   RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
   AS 'UPDATE timeax_core.leader_team_assignments SET leader_id=p_leader WHERE worksite_id=p_site AND worker_id=p_worker';
   CREATE FUNCTION timeax_api.fixture_grant_start(uuid,uuid) RETURNS timestamptz LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
    AS 'SELECT valid_from FROM timeax_core.worksite_membership_grants WHERE membership_id=$1 AND worksite_id=$2';`);
  await db.query("INSERT INTO timeax_core.received_factory_timecards(worksite_id,agency_id,date_from,date_to,created_by,snapshot) VALUES($1,$2,$3,$3,$4,'{}')",[site,foreign,historical,principal(leaderA)]);
  for(const [member,org,kind,role] of [[leaderA,factory,'factory','team_leader'],[leaderB,factory,'factory','team_leader'],[owner,factory,'factory','factory_admin'],[workerA,agency,'agency','worker'],[workerB,agency,'agency','worker'],[agencyAdmin,agency,'agency','agency_admin'],[foreignAdmin,foreign,'agency','agency_admin']]){
   await db.query("INSERT INTO timeax_core.identities(id,issuer,subject) VALUES($1,'fixture',$2)",[principal(member),member]);
   await db.query("INSERT INTO timeax_core.memberships(id,organization_id,organization_kind,identity_id,role) VALUES($1,$2,$3,$4,$5)",[member,org,kind,principal(member),role]);
   if(role==='team_leader'||role==='worker')await db.query("INSERT INTO timeax_core.worksite_membership_grants(worksite_id,membership_id,organization_id,valid_from) VALUES($1,$2,$3,'2026-10-01')",[site,member,org]);
  }
  for(const [i,member,placement] of [[shiftA,workerA,placementA],[shiftB,workerB,placementB]]){
   await db.query("INSERT INTO timeax_core.factory_worker_placements VALUES($1,$2,$3,$4,'2026-10-01','approved')",[placement,agency,site,member]);
   await db.query("INSERT INTO timeax_core.factory_timecard_events(worksite_id,action,result,created_at) VALUES($1,'approve-placement',jsonb_build_object('id',$2::text),'2026-10-02')",[site,placement]);
   await db.query("INSERT INTO timeax_core.factory_timecard_shifts(id,worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'self',$9,1)",[i,site,agency,member,d,dayTime(),dayTime('16:00'),{...workerData(),...(i===shiftB?{provisional:true}:{})},i===shiftA?'ready':'needs-review']);
  }
  const invoke=async(subject,organizationId,action,input={})=>{
   try{return await db.transaction(async txn=>{
    await txn.exec('SET LOCAL SESSION AUTHORIZATION timeax_factory_timecards_login');
    return (await txn.query("SELECT timeax_api.factory_timecards('fixture',$1,$2,$3::jsonb) AS result",[subject,action,JSON.stringify({organizationId,...input})])).rows[0].result;
   })}finally{await db.exec('RESET SESSION AUTHORIZATION')}
  };
  if(process.env.TIMEAX_PRESENCE_NFC_BASE_SQL){
   const nfc=await readFile(process.env.TIMEAX_PRESENCE_NFC_BASE_SQL,'utf8');
   await db.exec("CREATE ROLE timeax_nfc_calendar_login LOGIN NOINHERIT; SET check_function_bodies=false;");
   await db.exec(nfc);
   await db.exec("ALTER FUNCTION timeax_api.nfc_calendar(text,uuid,text,text,jsonb) OWNER TO timeax_nfc_calendar_owner; GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner;");
   await db.exec(`CREATE SCHEMA timeax_push;
    CREATE TABLE timeax_push.presence_fixture_jobs(member uuid);
    CREATE FUNCTION timeax_push.enqueue_notification(uuid) RETURNS void LANGUAGE sql AS 'INSERT INTO timeax_push.presence_fixture_jobs VALUES($1)';
    CREATE FUNCTION timeax_api.fixture_presence(uuid,text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $fixture$
    BEGIN
     IF $2='pending' THEN UPDATE timeax_core.factory_timecard_shifts SET state='needs-review' WHERE id=$1;
     ELSE DELETE FROM timeax_core.factory_timecard_events WHERE shift_id=$1; DELETE FROM timeax_core.factory_timecard_shifts WHERE id=$1;END IF;
    END $fixture$;
    CREATE FUNCTION timeax_api.fixture_enable_nfc(uuid,uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS 'INSERT INTO timeax_core.fixture_nfc VALUES($1,$2) ON CONFLICT DO NOTHING';
    CREATE FUNCTION timeax_api.fixture_presence_pushes() RETURNS uuid[] LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS 'SELECT array_agg(member) FROM timeax_push.presence_fixture_jobs';`);
   const migration=(await readFile(new URL('../operator/foreman-nfc-presence.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
   await db.exec(migration);
   if(process.env.TIMEAX_TEST_RECEIPT_APPROVAL==='1'){
    // The full payroll-owner migration has a separate exact-view test. Here
    // verify the web lane, authority boundary, and receipt immutability.
    await db.exec(`CREATE TABLE timeax_core.factory_receipt_agency_approvals(receipt_id uuid PRIMARY KEY,agency_id uuid,approved_at timestamptz,approved_by uuid);
     GRANT SELECT,UPDATE(approved_at,approved_by) ON timeax_core.factory_receipt_agency_approvals TO timeax_factory_timecards_owner;
     CREATE FUNCTION timeax_core.fixture_pending_approval() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $fixture$
      BEGIN INSERT INTO timeax_core.factory_receipt_agency_approvals(receipt_id,agency_id) VALUES(NEW.id,NEW.agency_id);RETURN NEW;END $fixture$;
     CREATE TRIGGER fixture_receipt_pending AFTER INSERT ON timeax_core.received_factory_timecards FOR EACH ROW EXECUTE FUNCTION timeax_core.fixture_pending_approval();`);
    await db.exec((await readFile(new URL('../operator/agency-confirms-factory-receipt.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
   }
   if(process.env.TIMEAX_TEST_NFC_SOURCE_CHOICE==='1'){
    await db.exec("CREATE ROLE timeax_web_push_login NOLOGIN; CREATE FUNCTION timeax_api.fixture_clear_choice_pushes() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS 'DELETE FROM timeax_push.presence_fixture_jobs';");
    await db.exec((await readFile(new URL('../operator/foreman-nfc-source-choice.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
    if(process.env.TIMEAX_TEST_WORKER_REVIEW_DECISIONS==='1')await db.exec((await readFile(new URL('../operator/foreman-worker-review-decisions.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
   }
   await db.exec("SET check_function_bodies=true;");
   const at=Math.floor(Date.now()/60_000)*60_000-4*86400_000;
   const local=(when)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(when));
   const [day,startTime]=local(at).split(' '),endTime=local(at+60_000).split(' ')[1];
   const startAt=new Date(at).toISOString(),endAt=new Date(at+60_000).toISOString();
   const presenceId=uuid(248),draft={...workerData(),localDate:day,startAt,endAt,startTime,endTime,grossMinutes:1,paidMinutes:1,nfcPresence:'pending',nfcTaps:{startAt,endAt}};
   const setting={worksiteId:site,operationId:uuid(250),enabled:true};
     if(process.env.TIMEAX_TEST_CONFIRMED_ATTENDANCE==='1'){
      await db.exec((await readFile(new URL('../operator/foreman-confirmed-attendance.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
     const anchor=Math.floor(Date.now()/60_000)*60_000, began=anchor-40*60_000, scanned=anchor-20*60_000, expected=anchor+25*60_000;
     const span=(from,to)=>({localDate:local(from).split(' ')[0],startTime:local(from).split(' ')[1],endTime:local(to).split(' ')[1],
      startAt:new Date(from).toISOString(),endAt:new Date(to).toISOString(),grossMinutes:(to-from)/60_000,paidMinutes:(to-from)/60_000,
      breakMinutes:0,breakTreatment:'unpaid',breakStatus:'not-reported',comment:''});
     const seen=span(began,scanned),forecast=span(began,expected),shiftId=uuid(910),reviewRaw={startAt:seen.startAt,endAt:seen.endAt};
     const made=async()=>db.query("SELECT timeax_api.fixture_completed_nfc($1,$2,$3,$4,$5,$6)",[site,agency,workerA,principal(workerA),shiftId,{...seen,nfcTaps:reviewRaw}]);
     const clearReview=async()=>db.query("SELECT timeax_api.fixture_presence($1,'clear')",[shiftId]);
     const workerRequest=op=>invoke(workerA,agency,'worker-request-review',{worksiteId:site,id:shiftId,revision:1,reason:'I stayed until checkout',operationId:uuid(op)});
     const scope={worksiteId:site,id:shiftId,revision:2};
      const expectedCorrection={...scope,membershipId:workerA,reason:'Verified hours',data:forecast};
      if(process.env.TIMEAX_TEST_RECONCILE_PAYROLL_VIEW){
       const exactView=await readFile(process.env.TIMEAX_TEST_RECONCILE_PAYROLL_VIEW,'utf8');
       await db.exec(`DROP TABLE timeax_core.payroll_sources;
        CREATE ROLE timeax_payroll_owner NOLOGIN;
        GRANT USAGE,CREATE ON SCHEMA timeax_core TO timeax_payroll_owner;
        CREATE TABLE timeax_core.internal_timecards(id uuid,organization_id uuid,worksite_id uuid,date_from date,date_to date,snapshot jsonb);
        GRANT SELECT ON timeax_core.internal_timecards,timeax_core.received_factory_timecards,timeax_core.factory_receipt_agency_approvals,timeax_core.memberships,timeax_core.organizations TO timeax_payroll_owner;
        CREATE VIEW timeax_core.payroll_sources AS ${exactView}
        ALTER VIEW timeax_core.payroll_sources OWNER TO timeax_payroll_owner;
        GRANT SELECT ON timeax_core.payroll_sources TO timeax_factory_timecards_owner;
        CREATE FUNCTION timeax_api.fixture_payroll(uuid) RETURNS SETOF jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $fixture$SELECT payload FROM timeax_core.payroll_sources WHERE source_id=$1$fixture$;
        CREATE FUNCTION timeax_api.fixture_receipt(uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $fixture$SELECT snapshot FROM timeax_core.received_factory_timecards WHERE id=$1$fixture$;`);
       const migration=await readFile(new URL('../operator/agency-reconciles-before-payroll.sql',import.meta.url),'utf8');
       await db.exec(migration.replace(/\r\n/g,'\n'));
      }

      await invoke(leaderA,factory,'set-nfc-presence',setting);
      await made();
      await workerRequest(930);
      const reviewed=await invoke(leaderA,factory,'review-request-correct',{...expectedCorrection,allowProvisional:undefined,operationId:uuid(931)});
      assert.deepEqual({state:reviewed.state,tentative:reviewed.tentative},{state:'ready',tentative:false});
      const worker=(await invoke(workerA,agency,'context')).shifts.find(s=>s.id===shiftId);
      assert.equal(worker.data.endAt,forecast.endAt);assert.equal(worker.state,'ready');assert.equal(worker.tentative,false);
      assert.deepEqual(worker.data.nfcTaps,reviewRaw);assert.equal(worker.reviewRequestOpen,false);
      assert.ok((await invoke(agencyAdmin,agency,'context')).liveAgencyShifts.some(s=>s.id===shiftId&&s.state==='ready'&&!s.tentative));
      const fixed=await invoke(leaderA,factory,'correct',{...expectedCorrection,allowProvisional:undefined,revision:3,operationId:uuid(932),data:span(began,expected+60_000)});
      assert.equal(fixed.state,'ready');
      await clearReview();
      const prior=span(Date.parse('2026-09-11T04:00:00Z'),Date.parse('2026-09-11T12:00:00Z'));
      const attendance={worksiteId:site,membershipId:workerA,operationId:uuid(933),data:prior};
      await assert.rejects(invoke(leaderB,factory,'presence-create',attendance),{code:'42501'});
      await assert.rejects(invoke(workerA,agency,'presence-create',attendance),{code:'42501'});
      await db.query("SELECT timeax_api.fixture_enable_nfc($1,$2)",[site,agency]);
      const historicalSave=await invoke(leaderA,factory,'presence-create',attendance);
      assert.equal(historicalSave.state,'ready');
      assert.deepEqual(await invoke(leaderA,factory,'presence-create',attendance),historicalSave);
      for(const [member,orgName,rows] of [[workerA,agency,'shifts'],[leaderA,factory,'shifts'],[owner,factory,'shifts'],[agencyAdmin,agency,'liveAgencyShifts']])
       assert.ok((await invoke(member,orgName,'context'))[rows].some(s=>s.id===historicalSave.id&&s.state==='ready'&&!s.tentative),rows);
      await assert.rejects(invoke(leaderA,factory,'presence-create',{...attendance,operationId:uuid(934)}),{code:'23505'});
      await db.query("SELECT timeax_api.fixture_presence($1,'clear')",[historicalSave.id]);
      const current=await invoke(leaderA,factory,'presence-create',{...attendance,operationId:uuid(935),data:forecast});
      assert.equal(current.state,'ready');assert.equal(current.tentative,false);
      const sheet=await invoke(leaderA,factory,'send',{worksiteId:site,agencyId:agency,dateFrom:forecast.localDate,dateTo:forecast.localDate,confirmed:true,operationId:uuid(936)});
      assert.equal(sheet.state,'received');

      if(process.env.TIMEAX_TEST_RECONCILE_PAYROLL_VIEW){
       const preview=(await invoke(agencyAdmin,agency,'context')).archive.find(a=>a.id===sheet.id);
       assert.deepEqual(preview.reconcileRows,[current.id]);
       assert.equal(preview.snapshot.paidMinutes,65);
       assert.equal((await db.query('SELECT count(*)::int AS count FROM timeax_api.fixture_payroll($1)',[sheet.id])).rows[0].count,0);
       await assert.rejects(invoke(agencyAdmin,agency,'approve-receipt',{id:sheet.id,confirmed:true}),{code:'P0002'});
       await assert.rejects(invoke(foreignAdmin,foreign,'approve-receipt',{id:sheet.id,confirmed:true,actualEnds:{[current.id]:seen.endAt}}),{code:'42501'});
       await assert.rejects(invoke(agencyAdmin,agency,'approve-receipt',{id:sheet.id,confirmed:true,actualEnds:{[current.id]:forecast.endAt}}),{code:'22023'});
       const approved=await invoke(agencyAdmin,agency,'approve-receipt',{id:sheet.id,confirmed:true,actualEnds:{[current.id]:seen.endAt}});
       assert.equal(approved.snapshot.paidMinutes,20);
       assert.equal(approved.snapshot.rows.length,1);
       assert.equal(approved.snapshot.rows[0].id,current.id);
       assert.equal(approved.snapshot.rows[0].data.foremanReportedEndAt,forecast.endAt);
       assert.equal((await db.query('SELECT timeax_api.fixture_payroll($1) AS payload',[sheet.id])).rows[0].payload.paidMinutes,20);
       assert.equal((await db.query('SELECT timeax_api.fixture_receipt($1) AS snapshot',[sheet.id])).rows[0].snapshot.paidMinutes,65,'original receipt is immutable');
       assert.deepEqual(await invoke(agencyAdmin,agency,'approve-receipt',{id:sheet.id,confirmed:true,actualEnds:{[current.id]:forecast.endAt}}),approved,'already approved cannot be rewritten');
      }
      // The confirmed-attendance fixture ends here; the legacy assertions below retain their original dataset.
      return;
     }

   assert.equal((await invoke(leaderA,factory,'context')).sites[0].nfcPresenceRequired,false);
   await assert.rejects(invoke(workerA,agency,'set-nfc-presence',setting),{code:'42501'});
   assert.equal((await invoke(leaderA,factory,'set-nfc-presence',setting)).enabled,true);
   assert.equal((await invoke(leaderB,factory,'context')).sites[0].nfcPresenceRequired,false);
   if(process.env.TIMEAX_TEST_NFC_SOURCE_CHOICE==='1'){
    const target=uuid(281),atObserved=at+60_000,observedEnd=at+120_000;
    const manual={...workerData(),localDate:day,startAt:new Date(atObserved).toISOString(),endAt:new Date(observedEnd).toISOString(),
     startTime:local(atObserved).split(' ')[1],endTime:local(observedEnd).split(' ')[1],grossMinutes:1,paidMinutes:1};
    const make=async data=>db.query("SELECT timeax_api.fixture_completed_nfc($1,$2,$3,$4,$5,$6)",[site,agency,workerA,principal(workerA),target,data]);
    const clear=async()=>db.query("SELECT timeax_api.fixture_presence($1,'clear')",[target]);
    await make(draft);await db.query("SELECT timeax_api.fixture_presence($1,'pending')",[target]);
    const observe={worksiteId:site,id:target,revision:1,membershipId:workerA,reason:'Observed actual start',data:manual,operationId:uuid(282)};
    await assert.rejects(invoke(leaderB,factory,'presence-observe',observe),{code:'42501'});
    await assert.rejects(invoke(workerA,agency,'presence-observe',observe),{code:'42501'});
    await db.query("SELECT timeax_api.fixture_shift_flag($1,$2,$3,'payroll')",[agency,workerA,target]);
    await assert.rejects(invoke(leaderA,factory,'presence-observe',observe),{code:'P0001'});
    await db.query("SELECT timeax_api.fixture_shift_flag($1,$2,$3,'no-payroll')",[agency,workerA,target]);
    const staged=await invoke(leaderA,factory,'presence-observe',observe);
    assert.deepEqual(staged,{id:target,revision:2,state:'needs-review',proposalPending:true});
    const waiting=(await invoke(leaderA,factory,'context')).shifts.find(s=>s.id===target);
    assert.equal(waiting.leaderCanObserveNfc,true);
    assert.equal(waiting.data.nfcForemanProposal.data.startTime,manual.startTime);
    assert.equal(waiting.data.nfcForemanProposal.nfc.startTime,draft.startTime);
    const workerWaiting=(await invoke(workerA,agency,'context')).shifts.find(s=>s.id===target);
    assert.equal(workerWaiting.data.startTime,draft.startTime);
    assert.equal(workerWaiting.data.nfcForemanProposal,undefined);
    assert.equal((await invoke(workerA,agency,'history',{worksiteId:site,id:target})).events.some(e=>e.action==='presence-observe'),false);
    assert.deepEqual((await db.query('SELECT timeax_api.fixture_presence_pushes() AS ids')).rows[0].ids,null);
    const choose={worksiteId:site,id:target,revision:2,operationId:uuid(283)};
    await assert.rejects(invoke(leaderA,factory,'presence-confirm',choose),{code:'P0002',message:'Choose the shift source'});
    await assert.rejects(invoke(leaderA,factory,'presence-select-foreman',{...choose,revision:undefined}),{code:'23505'});
    await assert.rejects(invoke(leaderA,factory,'presence-observe',{...observe,operationId:uuid(288),revision:undefined}),{code:'23505'});
    await assert.rejects(invoke(leaderA,factory,'presence-select-nfc',{...choose,operationId:undefined}),{code:'22023'});
    await assert.rejects(invoke(leaderA,factory,'presence-select-foreman',{...choose,revision:1}),{code:'23505'});
    await assert.rejects(invoke(leaderA,factory,'presence-select-foreman',{...choose,data:manual}),{code:'P0002'});
    await assert.rejects(invoke(leaderA,factory,'send',{worksiteId:site,agencyId:agency,dateFrom:day,dateTo:day,confirmed:true,operationId:uuid(284)}),{code:'P0002'});
    const chosen=await invoke(leaderA,factory,'presence-select-foreman',choose);
    assert.deepEqual(chosen,{id:target,revision:3,state:'ready',selectedSource:'foreman',hoursChanged:true});
    assert.deepEqual(await invoke(leaderA,factory,'presence-select-foreman',choose),chosen);
    const selected=(await invoke(workerA,agency,'context'));
    assert.equal(selected.shifts.filter(s=>s.id===target).length,1);
    assert.equal(selected.shifts.find(s=>s.id===target).data.startTime,manual.startTime);
    assert.deepEqual(selected.shifts.find(s=>s.id===target).data.nfcTaps,draft.nfcTaps);
    assert.equal(selected.shifts.find(s=>s.id===target).data.nfcForemanProposal,undefined);
    assert.equal(selected.presenceNotices.some(n=>n.action==='presence-correct'),true);
    assert.deepEqual((await db.query('SELECT timeax_api.fixture_presence_pushes() AS ids')).rows[0].ids,[workerA]);
    await clear();
    const legacy={...draft};delete legacy.nfcPresence;
    await make(legacy);
    const observedReady=await invoke(leaderA,factory,'presence-observe',{...observe,operationId:uuid(285)});
    assert.equal(observedReady.state,'ready');
    await assert.rejects(invoke(leaderA,factory,'send',{worksiteId:site,agencyId:agency,dateFrom:day,dateTo:day,confirmed:true,operationId:uuid(286)}),{code:'P0002'});
    const raw=await invoke(leaderA,factory,'presence-select-nfc',{...choose,operationId:uuid(287)});
    assert.deepEqual(raw,{id:target,revision:3,state:'ready',selectedSource:'nfc',hoursChanged:false});
    assert.equal((await invoke(workerA,agency,'context')).shifts.find(s=>s.id===target).data.startTime,draft.startTime);
    assert.deepEqual((await db.query('SELECT timeax_api.fixture_presence_pushes() AS ids')).rows[0].ids,[workerA]);
    await clear();await db.query('SELECT timeax_api.fixture_clear_choice_pushes()');
    if(process.env.TIMEAX_TEST_WORKER_REVIEW_DECISIONS==='1'){
     const anchor=Math.floor(Date.now()/60_000)*60_000, began=anchor-40*60_000, scanned=anchor-20*60_000, expected=anchor+25*60_000;
     const span=(from,to)=>({localDate:local(from).split(' ')[0],startTime:local(from).split(' ')[1],endTime:local(to).split(' ')[1],
      startAt:new Date(from).toISOString(),endAt:new Date(to).toISOString(),grossMinutes:(to-from)/60_000,paidMinutes:(to-from)/60_000,
      breakMinutes:0,breakTreatment:'unpaid',breakStatus:'not-reported',comment:''});
     const seen=span(began,scanned),forecast=span(began,expected),shiftId=uuid(910),reviewRaw={startAt:seen.startAt,endAt:seen.endAt};
     const made=async()=>db.query("SELECT timeax_api.fixture_completed_nfc($1,$2,$3,$4,$5,$6)",[site,agency,workerA,principal(workerA),shiftId,{...seen,nfcTaps:reviewRaw}]);
     const clearReview=async()=>db.query("SELECT timeax_api.fixture_presence($1,'clear')",[shiftId]);
     const workerRequest=op=>invoke(workerA,agency,'worker-request-review',{worksiteId:site,id:shiftId,revision:1,reason:'I stayed until checkout',operationId:uuid(op)});
     const scope={worksiteId:site,id:shiftId,revision:2};
     await made();await workerRequest(911);
     const queue=(await invoke(leaderA,factory,'context')).shifts.find(s=>s.id===shiftId);
     assert.equal(queue.reviewRequestOpen,true);assert.equal(queue.reviewRequest,'I stayed until checkout');
     assert.equal((await invoke(leaderB,factory,'context')).shifts.some(s=>s.id===shiftId),false);
     const expectedCorrection={...scope,operationId:uuid(912),membershipId:workerA,reason:'Verified expected checkout',data:forecast,allowProvisional:true};
     await assert.rejects(invoke(leaderB,factory,'review-request-correct',expectedCorrection),{code:'42501'});
     await assert.rejects(invoke(workerA,agency,'review-request-correct',expectedCorrection),{code:'42501'});
     await assert.rejects(invoke(leaderA,factory,'review-request-correct',{...expectedCorrection,allowProvisional:undefined}),{code:'22023'});
     await assert.rejects(invoke(leaderA,factory,'review-request-correct',{...expectedCorrection,revision:undefined}),{code:'23505'});
     await assert.rejects(invoke(leaderA,factory,'review-request-correct',{...expectedCorrection,data:span(anchor+60_000,expected)}),{code:'22023'});
     const saved=await invoke(leaderA,factory,'review-request-correct',expectedCorrection);
     assert.deepEqual({id:saved.id,revision:saved.revision,state:saved.state,tentative:saved.tentative},{id:shiftId,revision:3,state:'needs-review',tentative:true});
     assert.deepEqual(await invoke(leaderA,factory,'review-request-correct',expectedCorrection),saved);
     const provisional=(await invoke(workerA,agency,'context'));
     assert.equal(provisional.shifts.filter(s=>s.id===shiftId).length,1);
     const updated=provisional.shifts.find(s=>s.id===shiftId);
     assert.equal(updated.data.endTime,forecast.endTime);assert.equal(updated.tentative,true);
     assert.equal(updated.reviewRequestOpen,true);assert.equal(updated.reviewRequest,'I stayed until checkout');
     assert.deepEqual(updated.data.nfcTaps,reviewRaw);
     assert.ok(provisional.presenceNotices.some(n=>n.action==='review-request-correct'&&n.tentative));
     const finish={...scope,revision:3,confirmed:true,operationId:uuid(913)};
     await assert.rejects(invoke(leaderA,factory,'review-request-confirm',finish),{code:'P0002'});
     await assert.rejects(invoke(leaderA,factory,'send',{worksiteId:site,agencyId:agency,dateFrom:seen.localDate,dateTo:seen.localDate,confirmed:true,operationId:uuid(914)}),{code:'P0002'});
     const actual=await invoke(leaderA,factory,'review-request-correct',{...expectedCorrection,revision:3,operationId:uuid(915),data:seen,allowProvisional:undefined});
     assert.equal(actual.state,'needs-confirmation');assert.equal(actual.tentative,false);
     assert.equal((await invoke(workerA,agency,'context')).shifts.find(s=>s.id===shiftId).reviewRequestOpen,false);
     await clearReview();
     await made();await workerRequest(916);
     const reject={...scope,operationId:uuid(917),reason:'Original scan confirmed by supervisor'};
     assert.deepEqual(await invoke(leaderA,factory,'review-request-reject',reject),{id:shiftId,revision:3,state:'ready',reviewRequestDeclined:true});
     const declined=(await invoke(workerA,agency,'context'));
     const kept=declined.shifts.find(s=>s.id===shiftId);
     assert.equal(kept.reviewRequestDeclined,true);assert.equal(kept.reviewRequestOpen,false);
     assert.equal(kept.data.endAt,seen.endAt);assert.deepEqual(kept.data.nfcTaps,reviewRaw);
     assert.ok(declined.presenceNotices.some(n=>n.action==='review-request-reject'&&n.reason===reject.reason));
     assert.equal((await invoke(workerB,agency,'context')).presenceNotices.some(n=>n.action.startsWith('review-request-')),false);
     await assert.rejects(invoke(leaderA,factory,'review-request-reject',{...reject,revision:3,operationId:uuid(918)}),{code:'42501'});
     await clearReview();
     await made();await workerRequest(919);
     const confirmed=await invoke(leaderA,factory,'review-request-confirm',{...scope,operationId:uuid(920),confirmed:true});
     assert.equal(confirmed.state,'ready');assert.equal(confirmed.revision,3);
     assert.equal((await invoke(workerA,agency,'context')).shifts.find(s=>s.id===shiftId).reviewRequestOpen,false);
     assert.deepEqual((await db.query('SELECT timeax_api.fixture_presence_pushes() AS ids')).rows[0].ids,[workerA,workerA,workerA,workerA]);
     await clearReview();await db.query('SELECT timeax_api.fixture_clear_choice_pushes()');
     const manualId=(await invoke(workerA,agency,'create',{worksiteId:site,membershipId:workerA,operationId:uuid(923),data:seen})).id;
     const manualNeedsReview=(await invoke(leaderA,factory,'context')).shifts.find(s=>s.id===manualId);
     assert.equal(manualNeedsReview.reviewRequestOpen,true);
     assert.equal((await invoke(leaderA,factory,'review-request-confirm',{worksiteId:site,id:manualId,revision:1,operationId:uuid(924),confirmed:true})).state,'ready');
     assert.equal((await invoke(workerA,agency,'context')).shifts.find(s=>s.id===manualId).workerCanRequestReview,true);
     await assert.rejects(invoke(workerB,agency,'worker-request-review',{worksiteId:site,id:manualId,revision:2,operationId:uuid(925),reason:'Stranger'}),{code:'42501'});
     const note={worksiteId:site,id:manualId,revision:2,operationId:uuid(926),reason:'Correct the manual report'};
     assert.equal((await invoke(workerA,agency,'worker-request-review',note)).state,'needs-review');
     assert.equal((await invoke(leaderA,factory,'context')).shifts.find(s=>s.id===manualId).reviewRequest,note.reason);
     await db.query("SELECT timeax_api.fixture_presence($1,'clear')",[manualId]);await db.query('SELECT timeax_api.fixture_clear_choice_pushes()');


    }

   }
   await db.query("SELECT timeax_api.fixture_completed_nfc($1,$2,$3,$4,$5,$6)",[site,agency,workerA,principal(workerA),presenceId,draft]);
   await db.query("SELECT timeax_api.fixture_presence($1,'pending')",[presenceId]);
   const p={worksiteId:site,id:presenceId,revision:1,operationId:uuid(251)};
   assert.equal((await invoke(agencyAdmin,agency,'context')).liveAgencyShifts.find(s=>s.id===presenceId).tentative,true);
   await assert.rejects(invoke(leaderA,factory,'review',p),{code:'42501'});
   await assert.rejects(invoke(leaderB,factory,'presence-confirm',p),{code:'42501'});
   assert.equal((await invoke(leaderA,factory,'presence-confirm',p)).state,'ready');
   await assert.rejects(invoke(leaderA,factory,'presence-cancel',{...p,reason:'Absent',operationId:uuid(252)}),{code:'23505'});
   assert.equal((await invoke(leaderA,factory,'presence-cancel',{...p,revision:2,reason:'Absent',operationId:uuid(253)})).cancelled,true);
   assert.equal((await invoke(workerA,agency,'context')).shifts.some(s=>s.id===presenceId),false);
   assert.equal((await invoke(workerA,agency,'context')).presenceNotices[0].action,'presence-cancel');
   assert.equal((await invoke(workerB,agency,'context')).presenceNotices.length,0);
   assert.equal((await invoke(leaderA,factory,'context')).cancelledPresence[0].id,presenceId);
   assert.equal((await invoke(leaderB,factory,'context')).cancelledPresence.length,0);
   const restored=await invoke(leaderA,factory,'presence-restore',{...p,revision:3,reason:'Verified present',operationId:uuid(254)});
   assert.equal(restored.state,'ready');
   assert.deepEqual((await invoke(workerA,agency,'context')).shifts.find(s=>s.id===presenceId).data.nfcTaps,draft.nfcTaps);
   assert.equal((await invoke(leaderA,factory,'set-nfc-presence',{...setting,enabled:false,operationId:uuid(255)})).enabled,false);
   const fixed=await invoke(leaderA,factory,'presence-correct',{...p,revision:4,membershipId:workerA,reason:'Verified hours',data:draft,operationId:uuid(256)});
   assert.equal(fixed.state,'ready');
   assert.deepEqual((await db.query('SELECT timeax_api.fixture_presence_pushes() AS ids')).rows[0].ids,[workerA,workerA,workerA]);
   await db.query("SELECT timeax_api.fixture_presence($1,'clear')",[presenceId]);
  }
  const aBefore=await invoke(leaderA,factory,'context'),bBefore=await invoke(leaderB,factory,'context');
  assert.deepEqual(aBefore.assignments.map(x=>x.membershipId),[workerA]);
  assert.deepEqual(bBefore.shifts.map(x=>x.id),[shiftB]);
  // One supervisor’s clock mode must not change any other supervisor or worker.
  await invoke(leaderA,factory,'set-mode',{worksiteId:site,mode:'attendance',revision:0,operationId:uuid(72)});
  assert.equal((await invoke(leaderA,factory,'context')).sites[0].mode,'attendance');
  assert.equal((await invoke(leaderB,factory,'context')).sites[0].mode,'self');
  assert.equal((await invoke(workerA,agency,'context')).sites[0].mode,'attendance');
  assert.equal((await invoke(workerB,agency,'context')).sites[0].mode,'self');
  await assert.rejects(invoke(leaderA,factory,'review',{worksiteId:site,id:shiftB,revision:1,operationId:uuid(64)}),{code:'42501'});
  const request={worksiteId:site,agencyId:agency,dateFrom:'2026-10-01',dateTo:'2026-10-31',confirmed:true};
  const first=await invoke(leaderA,factory,'send',{...request,operationId:uuid(60)});
  assert.deepEqual(await invoke(leaderA,factory,'send',{...request,operationId:uuid(60)}),first);
  await assert.rejects(invoke(leaderB,factory,'send',{...request,operationId:uuid(61)}),{code:'P0002'});
  await assert.rejects(invoke(leaderB,factory,'read',{id:first.id}),{code:'42501'});
  let current=await invoke(agencyAdmin,agency,'context');
  assert.deepEqual(current.liveAgencyShifts.map(x=>x.id),[shiftB]);
  assert.deepEqual(current.archive.flatMap(x=>x.snapshot.rows.map(y=>y.id)),[shiftA]);
  if(process.env.TIMEAX_TEST_RECEIPT_APPROVAL==='1'){
   const receipt=current.archive.find(x=>x.id===first.id);
   assert.equal(receipt.agencyApproval,'pending');
   await assert.rejects(invoke(leaderA,factory,'approve-receipt',{id:first.id,confirmed:true}),{code:'42501'});
   await assert.rejects(invoke(foreignAdmin,foreign,'approve-receipt',{id:first.id,confirmed:true}),{code:'42501'});
   await assert.rejects(invoke(agencyAdmin,agency,'approve-receipt',{id:first.id,confirmed:false}),{code:'42501'});
   const accepted=await invoke(agencyAdmin,agency,'approve-receipt',{id:first.id,confirmed:true});
   assert.equal(accepted.state,'approved');
   assert.deepEqual(await invoke(agencyAdmin,agency,'approve-receipt',{id:first.id,confirmed:true}),accepted);
   const opened=(await invoke(agencyAdmin,agency,'context')).archive.find(x=>x.id===first.id);
   assert.equal(opened.agencyApproval,'approved');assert.deepEqual(opened.snapshot,receipt.snapshot);
  }
  assert.equal(current.liveAgencyShifts[0].tentative,true,'elapsed forecast still needs an actual-end confirmation');
  await assert.rejects(invoke(leaderB,factory,'review',{worksiteId:site,id:shiftB,revision:1,operationId:uuid(65)}),{code:'P0002'});
  await invoke(leaderB,factory,'review',{worksiteId:site,id:shiftB,revision:1,operationId:uuid(65),confirmed:true});
  const second=await invoke(leaderB,factory,'send',{...request,operationId:uuid(62)});
  assert.notEqual(first.id,second.id);
  current=await invoke(agencyAdmin,agency,'context');
  assert.deepEqual(current.archive.flatMap(x=>x.snapshot.rows.map(y=>y.id)).sort(),[shiftA,shiftB]);
  assert.deepEqual(current.liveAgencyShifts,[]);
  assert.deepEqual((await invoke(leaderA,factory,'context')).archive.map(x=>x.id),[first.id]);
  assert.equal((await invoke(owner,factory,'context')).archive.length,2);
  await assert.rejects(invoke(foreignAdmin,foreign,'read',{id:second.id}),{code:'42501'});
  const locked=async (org,day,shift)=>(await db.query('SELECT timeax_api.fixture_lock($1,$2,$3,$4) AS locked',[site,org,day,shift])).rows[0].locked;
  assert.equal(await locked(agency,d,shiftC),false);
  assert.equal(await locked(agency,d,shiftA),true);
  assert.equal(await locked(foreign,historical,null),true);
  // A worker who has already started can enter an estimated end. Neither review
  // nor send may treat it as actual while still ongoing.
  const minute=60_000, now=Math.floor(Date.now()/minute)*minute;
  const local=(when)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(when));
  const shifted=(start,end)=>{
   const [localDate,startTime]=local(start).split(' '),endTime=local(end).split(' ')[1],duration=(end-start)/minute;
   return {...workerData(),localDate,startTime,endTime,startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString(),grossMinutes:duration,paidMinutes:duration};
  };
  const draft={membershipId:workerB,worksiteId:site,operationId:uuid(81),data:shifted(now-30*minute,now+210*minute)};
  const provisional=await invoke(workerB,agency,'create',draft);
  assert.equal(provisional.state,'needs-review');
  const own=(await invoke(workerB,agency,'context')).shifts.find(s=>s.id===provisional.id);
  assert.equal(own.workerCanCorrect,true);assert.equal(own.workerCanCancel,true);assert.equal(own.tentative,true);
  await assert.rejects(invoke(leaderB,factory,'review',{worksiteId:site,id:provisional.id,revision:1,operationId:uuid(82),confirmed:true}),{code:'P0002'});
  await assert.rejects(invoke(leaderB,factory,'send',{worksiteId:site,agencyId:agency,dateFrom:draft.data.localDate,dateTo:draft.data.localDate,confirmed:true,operationId:uuid(83)}),{code:'P0002'});
  const extend={...draft,id:provisional.id,revision:1,reason:'Correct estimate',data:shifted(now-30*minute,now+90*minute),operationId:uuid(88)};
  await assert.rejects(invoke(workerB,agency,'correct',extend),{code:'22023'});
  const extended=await invoke(workerB,agency,'correct',{...extend,allowProvisional:true});
  assert.equal(extended.revision,2);assert.equal(extended.tentative,true);
  const correction={...draft,id:provisional.id,revision:2,reason:'Actual end',data:shifted(now-30*minute,now-1*minute),operationId:uuid(84),allowProvisional:true};
  await assert.rejects(invoke(workerA,agency,'correct',correction),{code:'42501'});
  const actual=await invoke(workerB,agency,'correct',correction);
  assert.equal(actual.revision,3);assert.equal(actual.tentative,false);
  assert.equal((await invoke(workerB,agency,'context')).shifts.find(s=>s.id===provisional.id).tentative,false);
  await assert.rejects(invoke(leaderB,factory,'review',{worksiteId:site,id:provisional.id,revision:1,operationId:uuid(85)}),{code:'23505'});
  assert.equal((await invoke(leaderB,factory,'review',{worksiteId:site,id:provisional.id,revision:3,operationId:uuid(86)})).state,'ready');
  const earlier=local(now+10*minute).split(' ')[0]===local(now).split(' ')[0]?now+10*minute:now+minute;
  const beforeStart={...draft,operationId:uuid(87),data:shifted(earlier,earlier+50*minute)};
  if(beforeStart.data.localDate===local(now).split(' ')[0]){
   const submitted=await invoke(workerB,agency,'create',beforeStart);
   assert.equal(submitted.state,'needs-review');assert.equal(submitted.tentative,true);
   const fromAgency=(await invoke(agencyAdmin,agency,'context')).liveAgencyShifts.find(x=>x.id===submitted.id);
   assert.equal(fromAgency.tentative,true);
   await assert.rejects(invoke(leaderB,factory,'review',{worksiteId:site,id:submitted.id,revision:1,operationId:uuid(191),confirmed:true}),{code:'P0002'});
  }
  const tomorrow={...draft,operationId:uuid(192),data:shifted(now+1440*minute,now+1500*minute)};
  const advance=await invoke(workerB,agency,'create',tomorrow);
  assert.equal(advance.state,'needs-review');assert.equal(advance.tentative,true);
  const aheadForAgency=(await invoke(agencyAdmin,agency,'context')).liveAgencyShifts.find(x=>x.id===advance.id);
  assert.equal(aheadForAgency.data.entryTiming,'advance');
  await assert.rejects(invoke(workerB,agency,'create',{...draft,operationId:uuid(193),data:shifted(now+2880*minute,now+2940*minute)}),{code:'22023'});
  const yesterday={...draft,operationId:uuid(194),data:shifted(now-1440*minute,now-1380*minute)};
  const late=await invoke(workerB,agency,'create',yesterday);
  assert.equal(late.state,'needs-review');assert.equal(late.tentative,false);
  assert.equal((await invoke(agencyAdmin,agency,'context')).liveAgencyShifts.find(x=>x.id===late.id).data.entryTiming,'backdated');
  const lateForLeader=(await invoke(leaderB,factory,'context')).shifts.find(x=>x.id===late.id);
  assert.equal(lateForLeader.data.entryTiming,'backdated');
  const newDraft={...draft,data:shifted(now-85*minute,now-31*minute),operationId:uuid(89)};
  const pending=await invoke(workerB,agency,'create',newDraft);
  const cancel={worksiteId:site,operationId:uuid(90),id:pending.id,revision:1,confirmed:true};
  await assert.rejects(invoke(workerA,agency,'worker-cancel',cancel),{code:'42501'});
  await assert.rejects(invoke(leaderB,factory,'worker-cancel',cancel),{code:'42501'});
  await assert.rejects(invoke(workerB,agency,'worker-cancel',{...cancel,confirmed:false}),{code:'22023'});
  await assert.rejects(invoke(workerB,agency,'worker-cancel',{...cancel,revision:2}),{code:'23505'});
  await assert.rejects(invoke(workerB,agency,'worker-cancel',{...cancel,id:shiftB,revision:2}),{code:'P0001'});
  await assert.rejects(invoke(workerB,agency,'worker-cancel',{...cancel,id:provisional.id,revision:4}),{code:'42501'});
  const flag=name=>db.query('SELECT timeax_api.fixture_shift_flag($1,$2,$3,$4)',[agency,workerB,pending.id,name]);
  await flag('payroll');
  assert.equal((await invoke(workerB,agency,'context')).shifts.find(s=>s.id===pending.id).workerCanCancel,false);
  await assert.rejects(invoke(workerB,agency,'worker-cancel',cancel),{code:'P0001'});
  await flag('no-payroll');
  await flag('nfc');
  await assert.rejects(invoke(workerB,agency,'worker-cancel',cancel),{code:'42501'});
  await flag('no-nfc');
  const receipt={id:pending.id,revision:2,cancelled:true};
  assert.deepEqual(await invoke(workerB,agency,'worker-cancel',cancel),receipt);
  assert.deepEqual(await invoke(workerB,agency,'worker-cancel',cancel),receipt);
  for(const [member,org,key] of [[workerB,agency,'shifts'],[leaderB,factory,'shifts'],[owner,factory,'shifts'],[agencyAdmin,agency,'liveAgencyShifts']])
   assert.ok(!(await invoke(member,org,'context'))[key].some(row=>row.id===pending.id));
  const history=await invoke(workerB,agency,'history',{worksiteId:site,id:pending.id});
  assert.equal(history.events.at(-1).action,'worker-cancel');
  assert.equal(history.events.at(-1).before.cancelled_at,null);
  assert.ok(history.events.at(-1).after.cancelled_at);
  for(const reader of ['timeax_nfc_calendar_owner','timeax_timecards_owner'])await db.transaction(async txn=>{
   await txn.exec('SET LOCAL SESSION AUTHORIZATION '+reader);
   assert.deepEqual((await txn.query('SELECT id FROM timeax_core.factory_timecard_shifts WHERE id=$1',[pending.id])).rows,[]);
  });
  const recreated=await invoke(workerB,agency,'create',{...newDraft,operationId:uuid(91)});
  assert.notEqual(recreated.id,pending.id);

  const nfcShift=uuid(230);
  const oldNfc=shifted(now-270*minute,now-220*minute);
  const taps={startAt:new Date(now-270*minute+20_000).toISOString(),endAt:new Date(now-220*minute+11_000).toISOString()};
  await db.query('SELECT timeax_api.fixture_completed_nfc($1,$2,$3,$4,$5,$6)',[site,agency,workerB,principal(workerB),nfcShift,{...oldNfc,nfcTaps:taps}]);
  const reviewRequest={worksiteId:site,id:nfcShift,revision:1,reason:'Check the scanned end time',operationId:uuid(231)};
  assert.equal((await invoke(workerB,agency,'context')).shifts.find(s=>s.id===nfcShift).workerCanRequestReview,true);
  await assert.rejects(invoke(workerA,agency,'worker-request-review',reviewRequest),{code:'42501'});
  await assert.rejects(invoke(leaderB,factory,'worker-request-review',reviewRequest),{code:'42501'});
  if(process.env.TIMEAX_TEST_WORKER_REVIEW_DECISIONS!=='1')await assert.rejects(invoke(workerB,agency,'worker-request-review',{...reviewRequest,id:recreated.id}),{code:'42501'});
  await assert.rejects(invoke(workerB,agency,'worker-request-review',{...reviewRequest,reason:' '}),{code:'22023'});
  await assert.rejects(invoke(workerB,agency,'worker-request-review',{...reviewRequest,revision:2}),{code:'23505'});
  await db.query('SELECT timeax_api.fixture_shift_flag($1,$2,$3,$4)',[agency,workerB,nfcShift,'payroll']);
  await assert.rejects(invoke(workerB,agency,'worker-request-review',reviewRequest),{code:'P0001'});
  await db.query('SELECT timeax_api.fixture_shift_flag($1,$2,$3,$4)',[agency,workerB,nfcShift,'no-payroll']);
  const requested=await invoke(workerB,agency,'worker-request-review',reviewRequest);
  assert.deepEqual(requested,{id:nfcShift,revision:2,state:'needs-review',tentative:false});
  assert.deepEqual(await invoke(workerB,agency,'worker-request-review',reviewRequest),requested);
  await assert.rejects(invoke(workerB,agency,'worker-request-review',{...reviewRequest,revision:2,operationId:uuid(233)}),{code:'23505'});
  const requestView=(await invoke(leaderB,factory,'context')).shifts.find(s=>s.id===nfcShift);
  assert.deepEqual(requestView.data,{...oldNfc,nfcTaps:taps});
  assert.equal(requestView.reviewRequest,reviewRequest.reason);
  assert.ok(!(await invoke(leaderA,factory,'context')).shifts.some(s=>s.id===nfcShift));
  assert.equal((await invoke(workerB,agency,'context')).shifts.find(s=>s.id===nfcShift).workerCanRequestReview,false);
  await invoke(leaderB,factory,'review',{worksiteId:site,id:nfcShift,revision:2,operationId:uuid(232)});
  const nfcHistory=(await invoke(workerB,agency,'history',{worksiteId:site,id:nfcShift})).events;
  assert.equal(nfcHistory.find(e=>e.action==='worker-request-review').note,reviewRequest.reason);
  assert.equal((await invoke(leaderB,factory,'context')).shifts.find(s=>s.id===nfcShift).reviewRequest,null);

  const leadContext=await invoke(leaderB,factory,'context');
  assert.deepEqual(leadContext.placements.map(p=>p.id),[placementB]);
  assert.equal(leadContext.shifts.find(s=>s.id===late.id).leaderCanCorrect,true);
  assert.equal(leadContext.shifts.find(s=>s.id===advance.id).leaderCanCorrect,false);
  assert.equal(leadContext.shifts.find(s=>s.id===shiftB).leaderCanCorrect,false);

  const adjust={worksiteId:site,membershipId:workerB,id:late.id,revision:1,reason:'Verified actual hours',data:shifted(now-1440*minute,now-1390*minute),operationId:uuid(220)};
  await assert.rejects(invoke(leaderA,factory,'correct',adjust),{code:'42501'});
  await assert.rejects(invoke(leaderB,factory,'correct',{...adjust,id:shiftB,revision:2}),{code:'P0001'});
  await assert.rejects(invoke(leaderB,factory,'correct',{...adjust,id:advance.id}),{code:'42501'});
  const adjusted=await invoke(leaderB,factory,'correct',adjust);
  assert.equal(adjusted.state,'needs-confirmation');
  assert.equal(adjusted.revision,2);
  assert.equal((await invoke(workerB,agency,'context')).shifts.find(s=>s.id===late.id).data.entryTiming,'backdated');

  // A single foreman sends two disjoint workers to the same agency in the same month,
  // then sends the remaining ready entries without duplicating either receipt.
  const [pickedA,pickedB,afterSelection]=[uuid(300),uuid(301),uuid(302)];
  const leg=(day)=>shifted(Date.parse(day+'T08:00:00Z'),Date.parse(day+'T16:00:00Z'));
  const readyShift=(id,person,day)=>db.query('SELECT timeax_api.fixture_completed_nfc($1,$2,$3,$4,$5,$6)',[site,agency,person,principal(person),id,leg(day)]);
  await readyShift(pickedA,workerA,'2026-11-03');await readyShift(pickedB,workerB,'2026-11-03');
  await db.query('SELECT timeax_api.fixture_reteam($1,$2,$3)',[site,workerB,leaderA]);
  const digest=(...rows)=>createHash('sha256').update(rows.sort().join(',')).digest('hex');
  const exactScope={worksiteId:site,agencyId:agency,dateFrom:'2026-11-01',dateTo:'2026-11-30',confirmed:true};
  await assert.rejects(invoke(leaderA,factory,'send',{...exactScope,workerIds:[workerA],operationId:uuid(303)}),{code:'22023'});
  await assert.rejects(invoke(leaderA,factory,'send',{...exactScope,workerIds:[workerA],expectedDigest:digest(pickedA+':2'),operationId:uuid(303)}),{code:'23505'});
  await assert.rejects(invoke(leaderA,factory,'send',{...exactScope,workerIds:[workerA,workerB],expectedDigest:digest(pickedA+':1'),operationId:uuid(303)}),{code:'23505'});
  const selectedA=await invoke(leaderA,factory,'send',{...exactScope,workerIds:[workerA],expectedDigest:digest(pickedA+':1'),operationId:uuid(303)});
  const selectedB=await invoke(leaderA,factory,'send',{...exactScope,workerIds:[workerB],expectedDigest:digest(pickedB+':1'),operationId:uuid(304)});
  assert.equal(selectedA.rowsCount,1);assert.equal(selectedB.rowsCount,1);
  assert.notEqual(selectedA.id,selectedB.id);
  assert.deepEqual((await invoke(leaderA,factory,'read',{id:selectedA.id})).snapshot.rows.map(row=>row.id),[pickedA]);
  assert.deepEqual((await invoke(leaderA,factory,'read',{id:selectedB.id})).snapshot.rows.map(row=>row.id),[pickedB]);
  await readyShift(afterSelection,workerA,'2026-11-04');
  const remainder=await invoke(leaderA,factory,'send',{...exactScope,expectedDigest:digest(afterSelection+':1'),operationId:uuid(305)});
  assert.equal(remainder.rowsCount,1);
  assert.deepEqual((await invoke(agencyAdmin,agency,'read',{id:remainder.id})).snapshot.rows.map(row=>row.id),[afterSelection]);
  await db.query('SELECT timeax_api.fixture_reteam($1,$2,$3)',[site,workerB,leaderB]);

  const revoke={worksiteId:site,id:placementB,operationId:uuid(221),confirmed:true};
  await assert.rejects(invoke(leaderA,factory,'revoke-placement',revoke),{code:'42501'});
  await assert.rejects(invoke(leaderB,factory,'revoke-placement',{...revoke,confirmed:false}),{code:'42501'});
  const activeCard=uuid(201);
  await db.query('SELECT timeax_api.fixture_open_nfc($1,$2,$3,true)',[site,workerB,activeCard]);
  await assert.rejects(invoke(leaderB,factory,'revoke-placement',revoke),{code:'P0002'});
  await db.query('SELECT timeax_api.fixture_open_nfc($1,$2,$3,false)',[site,workerB,activeCard]);
  assert.deepEqual(await invoke(leaderB,factory,'revoke-placement',revoke),{id:placementB,state:'revoked'});
  assert.deepEqual(await invoke(leaderB,factory,'revoke-placement',revoke),{id:placementB,state:'revoked'});
  const agencyAfterRelease=await invoke(agencyAdmin,agency,'context');
  assert.ok(agencyAfterRelease.workers.some(w=>w.membershipId===workerB));
  assert.ok(agencyAfterRelease.liveAgencyShifts.some(s=>s.id===late.id));
  const leadAfterRelease=await invoke(leaderB,factory,'context');
  assert.deepEqual(leadAfterRelease.assignments,[]);
  assert.deepEqual(leadAfterRelease.placements,[]);
  assert.deepEqual(leadAfterRelease.archive.map(x=>[x.id,x.leaderMembershipId]),[[second.id,leaderB]]);
  await assert.rejects(invoke(leaderB,factory,'history',{worksiteId:site,id:late.id}),{code:'42501'});

  const newPlacement=await invoke(agencyAdmin,agency,'propose-placement',{worksiteId:site,membershipId:workerB,startsAt:new Date(now-60*minute).toISOString(),operationId:uuid(222)});
  assert.notEqual(newPlacement.id,placementB);
  assert.equal(newPlacement.state,'pending');
  await assert.rejects(invoke(leaderB,factory,'approve-placement',{worksiteId:site,id:newPlacement.id,confirmed:true,operationId:uuid(223)}),{code:'42501'});
  const approved=await invoke(owner,factory,'approve-placement',{worksiteId:site,id:newPlacement.id,confirmed:true,operationId:uuid(223)});
  assert.equal(approved.id,newPlacement.id);
  await assert.rejects(invoke(owner,factory,'revoke-placement',{worksiteId:site,id:placementB,operationId:uuid(224)}),{code:'23505'});
  const afterReassign=await invoke(agencyAdmin,agency,'context');
  assert.deepEqual(afterReassign.placements.filter(x=>x.membershipId===workerB).map(x=>x.state).sort(),['approved','revoked']);
  assert.ok(afterReassign.liveAgencyShifts.some(s=>s.id===late.id),'same-site reassign keeps prior hours in agency');
  assert.ok((await invoke(owner,factory,'context')).shifts.some(s=>s.id===late.id),'same-site reassign keeps valid prior factory hours');
  assert.deepEqual((await invoke(leaderB,factory,'context')).assignments,[],'new placement is not automatically accepted back into the former team');
  const grants=(await db.query('SELECT timeax_api.fixture_grant_start($1,$2) AS valid_from',[workerB,site])).rows;
  assert.ok(Date.parse(grants[0].valid_from)>=now,'new grant does not backdate before prior removal');
 } finally {await db.close();}
});
