import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const path=f=>new URL('../../tools/nfc-stationary-web/'+f,import.meta.url);
const local=async f=>readFile(path(f),'utf8');
const item=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=item(1), other=item(2), factory=item(3), site=item(4), owned=item(5), foreignSite=item(6);
const admin=item(11), outsider=item(12), worker=item(13), otherWorker=item(14);
const aIdent=item(21), oIdent=item(22), wIdent=item(23), owIdent=item(24);
const wMember=item(33), owMember=item(34), placement=item(41), card=item(51), ownedCard=item(52);
const issuer='test-issuer',digest='a'.repeat(64), tokenDigest='b'.repeat(64), binding='c'.repeat(32), ownBinding='d'.repeat(32);
const sessionFor=actor=>actor===admin?'1'.repeat(64):actor===outsider?'2'.repeat(64):actor===worker?'3'.repeat(64):'4'.repeat(64);
const snapshot=process.env.TIMEAX_TEST_NFC_BASELINE_SQL;
const currentSettings=process.env.TIMEAX_STATIONARY_SETTINGS_LIVE_SQL;
const setup=String.raw`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE ROLE timeax_timecards_login LOGIN NOINHERIT;
CREATE ROLE timeax_factory_timecards_owner NOLOGIN NOINHERIT;
CREATE ROLE timeax_nfc_bridge_owner NOLOGIN NOINHERIT;
CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
GRANT USAGE ON SCHEMA timeax_core TO timeax_factory_timecards_owner;
GRANT timeax_factory_timecards_owner TO postgres WITH SET TRUE GRANTED BY postgres;
CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean);
CREATE TABLE timeax_core.web_sessions(token_digest text,subject uuid,expires_at timestamptz);
CREATE TABLE timeax_core.worker_terms_receipts(user_id uuid,document_version text,document_sha256 text);
CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text);
CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,identity_id uuid,role text,state text);
CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean);
CREATE TABLE timeax_core.worksite_membership_grants(organization_id uuid,worksite_id uuid,membership_id uuid,state text,valid_from timestamptz,valid_until timestamptz);
CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,owner_organization_id uuid,organization_id uuid,state text);
CREATE TABLE timeax_core.factory_connection_requests(worksite_id uuid,factory_id uuid,agency_id uuid,state text);
CREATE TABLE timeax_core.factory_worker_placements(id uuid PRIMARY KEY,worksite_id uuid,agency_id uuid,membership_id uuid,starts_at timestamptz,state text);
CREATE TABLE timeax_core.internal_timecards(id uuid PRIMARY KEY,worksite_id uuid,organization_id uuid,date_from date,date_to date);
CREATE TABLE timeax_core.received_fixture(worksite_id uuid,agency_id uuid,workday date,shift_id uuid);
CREATE TABLE timeax_core.factory_timecard_shifts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),worksite_id uuid,agency_id uuid,membership_id uuid,
 local_date date,start_at timestamptz,end_at timestamptz,data jsonb,source text,state text,revision int,created_at timestamptz);
CREATE TABLE timeax_core.factory_timecard_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),worksite_id uuid,shift_id uuid,actor_identity uuid,operation_id uuid,
 action text,input jsonb,result jsonb,before_record jsonb,after_record jsonb,created_at timestamptz DEFAULT clock_timestamp());
CREATE TABLE timeax_core.earlier_shift_requests(worker_id uuid,agency_id uuid,state text,input jsonb);
CREATE TABLE timeax_core.agency_worksite_preferences(organization_id uuid,worksite_id uuid,planned_time_mode text,PRIMARY KEY(organization_id,worksite_id));
CREATE TABLE timeax_core.timecard_shifts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,worksite_id uuid,membership_id uuid,
 local_date date,start_at timestamptz,end_at timestamptz,data jsonb,cancelled_at timestamptz,revision int DEFAULT 1);
CREATE TABLE timeax_core.timecard_revisions(shift_id uuid,revision int,actor_identity uuid,operation_id uuid,input jsonb,data jsonb,reason text);
DO $$ DECLARE tab record; BEGIN FOR tab IN SELECT tablename FROM pg_tables WHERE schemaname='timeax_core'
 LOOP EXECUTE format('ALTER TABLE timeax_core.%I ENABLE ROW LEVEL SECURITY',tab.tablename); END LOOP;END $$;
`;

async function init(db,full){
 await db.exec(setup);
 await db.exec(await local('direct-calendar.sql'));
 await db.exec(await local('registry-storage.sql'));
 await db.exec(await local('registry-admin.sql'));
 await db.exec(await local('registry-pair.sql'));
 await db.exec(await local('direct-calendar-operator.sql'));
 await db.exec(await local('registry-operator.sql'));
 await db.exec(`
 GRANT SELECT(last_counter),UPDATE(id) ON timeax_core.nfc_calendar_cards TO timeax_stationary_registry_owner;
 GRANT UPDATE(token_digest) ON timeax_core.nfc_stationary_enrollment TO timeax_stationary_registry_owner;
 ALTER POLICY stationary_registry_insert ON timeax_core.nfc_stationary_enrollment
  WITH CHECK (expires_at>clock_timestamp() AND expires_at<=clock_timestamp()+interval '24 hours' AND consumed_at IS NULL);
 ALTER TABLE timeax_core.nfc_calendar_open ADD COLUMN scan_observed_at timestamptz;
 ALTER TABLE timeax_core.nfc_calendar_offers ADD COLUMN observed_at timestamptz;
 CREATE TABLE timeax_core.nfc_site_plan_windows(organization_id uuid,worksite_id uuid,enabled boolean,
  early_minutes int,late_minutes int,updated_at timestamptz DEFAULT clock_timestamp(),PRIMARY KEY(organization_id,worksite_id));
 GRANT SELECT,INSERT,UPDATE ON timeax_core.nfc_site_plan_windows TO timeax_stationary_registry_owner;
 GRANT SELECT ON timeax_core.nfc_site_plan_windows TO timeax_nfc_calendar_owner;
 CREATE FUNCTION timeax_core.nfc_plan_proposal(uuid,uuid,uuid,timestamptz,timestamptz) RETURNS jsonb
  LANGUAGE sql AS $$ SELECT NULL::jsonb $$;
 CREATE FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid) RETURNS boolean
  LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT EXISTS(
   SELECT 1 FROM timeax_core.received_fixture r WHERE r.worksite_id=$1 AND r.agency_id=$2 AND r.workday=$3
    AND (r.shift_id IS NULL OR r.shift_id=$4)) $$;
 REVOKE ALL ON FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid) TO timeax_nfc_calendar_owner;
 `);
 if(full){
  const defs=await readFile(snapshot,'utf8');
  await db.exec(defs);
  await db.exec(`
   GRANT USAGE ON SCHEMA timeax_api TO timeax_nfc_bridge_owner,timeax_timecards_login;
   GRANT EXECUTE ON FUNCTION timeax_api.nfc_calendar(text,uuid,text,text,jsonb),
    timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb),
    timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb),
    timeax_api.stationary_active_envelope(text) TO timeax_nfc_bridge_owner;
   ALTER FUNCTION timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb) OWNER TO timeax_nfc_bridge_owner;
   REVOKE ALL ON FUNCTION timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb) TO timeax_timecards_login;
  `);
 }
 await db.exec('GRANT timeax_stationary_registry_owner TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET FALSE GRANTED BY postgres');
 const assertLease=async()=>{
  const membership=await db.query("SELECT admin_option,inherit_option,set_option FROM pg_auth_members WHERE roleid='timeax_stationary_registry_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole");
  assert.deepEqual(membership.rows,[{admin_option:false,inherit_option:false,set_option:false}]);
 };
 await db.exec(await local('connected-factory-scope.sql'));
 await assertLease();
 if(full){
  await db.exec(await local('connected-factory-recording.sql'));
  await assertLease();
  // PGlite's embedded connection cannot switch back to the original session
  // author after impersonating a login. Synthetic test inspection is intentionally
  // separate from the real, narrow bridge and only available in this fixture.
  await db.exec(`
   GRANT USAGE,CREATE ON SCHEMA timeax_api TO timeax_factory_timecards_owner;
   CREATE FUNCTION timeax_api.fixture_nfc_enabled(uuid,uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER
     SET search_path=pg_catalog,pg_temp AS $$ SELECT timeax_core.connected_nfc_is_enabled($1,$2) $$;
   ALTER FUNCTION timeax_api.fixture_nfc_enabled(uuid,uuid) OWNER TO timeax_factory_timecards_owner;
   CREATE FUNCTION timeax_api.fixture_nfc_state(cmd text,p_id uuid,aux text) RETURNS jsonb
     LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
   BEGIN
    CASE cmd
     WHEN 'placement-state' THEN UPDATE timeax_core.factory_worker_placements SET state=aux WHERE timeax_core.factory_worker_placements.id=p_id;
     WHEN 'connection-state' THEN UPDATE timeax_core.factory_connection_requests SET state=aux WHERE agency_id=p_id;
     WHEN 'read-connection' THEN RETURN (SELECT to_jsonb(c) FROM timeax_core.factory_connection_requests c WHERE agency_id=p_id);
     WHEN 'fix-other-grant' THEN UPDATE timeax_core.worksite_organization_grants SET owner_organization_id='${factory}'
      WHERE organization_id='${other}' AND worksite_id='${site}';
     WHEN 'rewind' THEN UPDATE timeax_core.nfc_calendar_open SET start_at=clock_timestamp()-interval '4 minutes',scan_observed_at=clock_timestamp()-interval '4 minutes' WHERE membership_id=p_id;
     WHEN 'read-shift' THEN RETURN (SELECT to_jsonb(s) FROM timeax_core.factory_timecard_shifts s WHERE s.id=p_id);
     WHEN 'read-event' THEN RETURN (SELECT to_jsonb(e) FROM timeax_core.factory_timecard_events e WHERE e.shift_id=p_id);
     WHEN 'internal-count' THEN RETURN (SELECT to_jsonb(count(*)::int) FROM timeax_core.timecard_shifts);
     WHEN 'bridge-pin' THEN RETURN to_jsonb(encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex'));
     WHEN 'seed-receipt' THEN
      INSERT INTO timeax_core.received_fixture VALUES('${site}','${org}',(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date,p_id);
     WHEN 'clear-receipt' THEN
      DELETE FROM timeax_core.received_fixture WHERE worksite_id='${site}' AND agency_id='${org}' AND shift_id IS NULL;
     WHEN 'seed-factory-overlap' THEN
      INSERT INTO timeax_core.factory_timecard_shifts(id,worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision,created_at)
      VALUES(p_id,'${site}','${org}','${wMember}',current_date,clock_timestamp()-interval '10 minutes',
       clock_timestamp()+interval '20 minutes','{}','self','needs-review',1,clock_timestamp());
     WHEN 'age-factory-overlap' THEN
      UPDATE timeax_core.factory_timecard_shifts s SET start_at=clock_timestamp()-interval '20 minutes',
       end_at=clock_timestamp()-interval '10 minutes' WHERE s.id=p_id;
     WHEN 'open-count' THEN RETURN (SELECT to_jsonb(count(*)::int) FROM timeax_core.nfc_calendar_open);
     WHEN 'factory-count' THEN RETURN (SELECT to_jsonb(count(*)::int) FROM timeax_core.factory_timecard_shifts);
     WHEN 'overlap-acl' THEN RETURN jsonb_build_object(
      'ordinary',has_function_privilege('authenticated','timeax_api.nfc_calendar(text,uuid,text,text,jsonb)','EXECUTE'),
      'oldCreate',has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE'));
     WHEN 'rewind-legacy' THEN UPDATE timeax_core.nfc_calendar_open SET start_at=clock_timestamp()-interval '4 minutes',scan_observed_at=NULL WHERE membership_id=p_id;
     WHEN 'raw-open' THEN RETURN (SELECT to_jsonb(o.scan_observed_at) FROM timeax_core.nfc_calendar_open o WHERE o.membership_id=p_id);
     WHEN 'raw-offer' THEN RETURN (SELECT to_jsonb(o.observed_at) FROM timeax_core.nfc_calendar_offers o WHERE o.digest=aux);
     WHEN 'seed-review-request' THEN
      INSERT INTO timeax_core.earlier_shift_requests(worker_id,agency_id,state,input)
      VALUES(p_id,'${org}','pending',jsonb_build_object('data',jsonb_build_object('localDate',(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date)));
     WHEN 'read-review-request' THEN RETURN (SELECT to_jsonb(q) FROM timeax_core.earlier_shift_requests q WHERE q.worker_id=p_id);
     WHEN 'resolve-review-request' THEN UPDATE timeax_core.earlier_shift_requests SET state='approved' WHERE worker_id=p_id;
     WHEN 'seed-owned' THEN
      INSERT INTO timeax_core.nfc_calendar_cards(id,organization_id,worksite_id,active,direct_calendar,verified_at)
       VALUES (p_id,'${org}','${owned}',true,true,clock_timestamp());
      INSERT INTO timeax_core.nfc_stationary_key_envelopes(binding,card_id,profile,sealed)
       VALUES(aux,p_id,'ntag424-aes-sdm-uid-cnt-empty-mac-v1','v1.'||repeat('a',100));
     ELSE RAISE EXCEPTION 'Unknown test fixture operation';
    END CASE;
    RETURN NULL;
   END $$;
   REVOKE ALL ON FUNCTION timeax_api.fixture_nfc_enabled(uuid,uuid),timeax_api.fixture_nfc_state(text,uuid,text) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION timeax_api.fixture_nfc_enabled(uuid,uuid),timeax_api.fixture_nfc_state(text,uuid,text) TO timeax_timecards_login;
  `);
 }
 await db.exec(`
 INSERT INTO timeax_core.identity_issuers VALUES ('${issuer}',true);
 INSERT INTO timeax_core.identities VALUES ('${aIdent}','${issuer}','${admin}',true),('${oIdent}','${issuer}','${outsider}',true),
  ('${wIdent}','${issuer}','${worker}',true),('${owIdent}','${issuer}','${otherWorker}',true);
 INSERT INTO timeax_core.web_sessions VALUES ${[admin,outsider,worker,otherWorker].map(a=>`('${sessionFor(a)}','${a}',clock_timestamp()+interval '1 hour')`).join(',')};
 INSERT INTO timeax_core.worker_terms_receipts VALUES ${[worker,otherWorker].map(a=>`('${a}','2026-11-27','fb3399d1d8a5a9334310091bc247b810e189bbd92a7b2b682be890c099f2559e')`).join(',')};
 INSERT INTO timeax_core.organizations VALUES ('${org}','agency','active'),('${other}','agency','active'),('${factory}','factory','active');
 INSERT INTO timeax_core.memberships VALUES ('${item(31)}','${org}','${aIdent}','agency_admin','active'),('${item(32)}','${other}','${oIdent}','agency_admin','active'),
  ('${wMember}','${org}','${wIdent}','worker','active'),('${owMember}','${other}','${owIdent}','worker','active');
 INSERT INTO timeax_core.worksites VALUES ('${site}','${factory}',true),('${owned}','${org}',true),('${foreignSite}','${factory}',true);
 INSERT INTO timeax_core.factory_connection_requests VALUES ('${site}','${factory}','${org}','active'),
  ('${site}','${factory}','${other}','active');
 INSERT INTO timeax_core.worksite_organization_grants VALUES ('${site}','${factory}','${org}','active'),
  ('${site}','${org}','${other}','active'),('${foreignSite}','${factory}','${org}','active');
 INSERT INTO timeax_core.worksite_membership_grants VALUES
  ('${org}','${site}','${wMember}','active',clock_timestamp()-interval '2 hours',NULL),
  ('${org}','${owned}','${wMember}','active',clock_timestamp()-interval '2 hours',NULL),
  ('${other}','${site}','${owMember}','active',clock_timestamp()-interval '2 hours',NULL);
 INSERT INTO timeax_core.factory_worker_placements VALUES ('${placement}','${site}','${org}','${wMember}',clock_timestamp()-interval '2 hours','approved');
 INSERT INTO timeax_core.factory_timecard_events (worksite_id,action,result,created_at)
  VALUES ('${site}','approve-placement',jsonb_build_object('id','${placement}'),clock_timestamp()-interval '1 hour');
 `);
}
async function withDb(fn,full=false){
 const db=new PGlite();await db.waitReady;
 try{await init(db,full);await fn(db);}finally{await db.close();}
}
const link=(db,siteId,agencyId)=>db.query('SELECT timeax_core.connected_nfc_site($1,$2,true) ok',[siteId,agencyId]).then(r=>r.rows[0].ok);
test('connected NFC authorization requires an exact active link and matching grant, and grants no public access',()=>withDb(async db=>{
 assert.equal(await link(db,site,org),true);
 assert.equal(await link(db,site,other),false,'wrong factory owner on grant');
 assert.equal(await link(db,foreignSite,org),false,'grant alone is insufficient');
 assert.equal(await link(db,owned,org),false,'connected scope does not include internal sites');
 await db.query("UPDATE timeax_core.factory_connection_requests SET state='revoked' WHERE agency_id=$1",[org]);
 assert.equal(await link(db,site,org),false);
 const acl=await db.query("SELECT has_function_privilege('authenticated','timeax_core.connected_nfc_site(uuid,uuid,boolean)','EXECUTE') AS ordinary,has_function_privilege('timeax_factory_timecards_owner','timeax_core.connected_nfc_is_enabled(uuid,uuid)','EXECUTE') AS hours");
 assert.deepEqual(acl.rows,[{ordinary:false,hours:true}]);
 const writes=await db.query("SELECT has_column_privilege('timeax_stationary_registry_owner','timeax_core.factory_connection_requests','agency_id','UPDATE') AS update_agency");
 assert.equal(writes.rows[0].update_agency,false);
}));

test('deployed baseline: pair and activate a connected card, record canonical factory shifts only, preserve internal NFC, and deny foreign or revoked scope',{skip:!snapshot},()=>withDb(async db=>{
 if(currentSettings)await db.exec(await readFile(currentSettings,'utf8'));
 const invoke=(kind,actor,scopedOrg,scopedSite,action,body)=>db.transaction(async x=>{
  await x.exec('SET LOCAL SESSION AUTHORIZATION timeax_timecards_login');
  const value=(await x.query('SELECT timeax_api.stationary_bridge($1,$2,$3,$4,$5,$6,$7,$8::jsonb) result',[kind,actor?issuer:null,
   actor,actor?sessionFor(actor):null,scopedOrg,scopedSite,action,JSON.stringify(body)])).rows[0].result;
  await x.exec('RESET SESSION AUTHORIZATION');
  return value;
 });
 const settings=(actor,agency,worksite,action='status',body={})=>invoke('settings',actor,agency,worksite,action,body);
 const pair=(actor,agency,worksite,action,body)=>invoke('pair',actor,agency,worksite,action,{tokenDigest,...body});
 const clock=(actor,command,body)=>invoke('calendar',actor,null,null,command,body);
 const lookup=binding=>invoke('lookup',null,null,null,'binding',{binding});
 const prepare={cardId:card,binding,sealed:'v1.'+'a'.repeat(100)};
 assert.equal(await settings(outsider,other,site),null);
 assert.equal(await settings(admin,org,foreignSite),null);
 assert.equal(await pair(outsider,other,site,'prepare',prepare),null);
 const empty=await settings(admin,org,site);
 assert.deepEqual(empty.cards,[]);
 assert.equal(empty.planWindow,null);
 assert.equal((await pair(admin,org,site,'prepare',prepare)).cardId,card);
 assert.equal(await lookup(binding),null);
 assert.equal(await settings(admin,org,site,'activate',{cardId:card}),null);
 assert.deepEqual(await pair(admin,org,site,'evidence',{counter:11}),{state:'first-read'});
 assert.equal(await pair(admin,org,site,'evidence',{counter:11}),null);
 assert.deepEqual(await pair(admin,org,site,'evidence',{counter:12}),{state:'verified',cardId:card});
 assert.equal((await lookup(binding)).cardId,card);
 assert.equal((await settings(admin,org,site,'activate',{cardId:card})).mode,'nfc_stationary');
 const enabled=(agency,worksite)=>db.query('SELECT timeax_api.fixture_nfc_enabled($1,$2) ok',[worksite,agency]).then(x=>x.rows[0].ok);
 const fixture=(cmd,id=null,aux=null)=>db.query('SELECT timeax_api.fixture_nfc_state($1,$2,$3) val',[cmd,id,aux]).then(r=>r.rows[0].val);
 assert.equal(await enabled(org,site),true);
 assert.equal(await enabled(other,site),false);
 const first={cardId:card,counter:13,offerDigest:digest};
 assert.equal(await clock(otherWorker,'reserve',first),null);
 await fixture('seed-receipt');
 assert.equal(await clock(worker,'reserve',first),null,'legacy sent period may not record NFC');
 await fixture('clear-receipt');
 await fixture('seed-receipt',item(99));
 await fixture('placement-state',placement,'pending');
 assert.equal(await clock(worker,'reserve',first),null);
 await fixture('placement-state',placement,'approved');
 const reserved=await clock(worker,'reserve',first);
 assert.equal(reserved.action,'start');
 assert.deepEqual(await clock(worker,'record',{offerDigest:digest,action:'start'}),{state:'started'});
 assert.equal(await clock(worker,'record',{offerDigest:digest,action:'start'}),null);
 assert.deepEqual(await settings(admin,org,site,'disable',{cardId:card,fallback:'manual'}),{error:'shift-open'});
 assert.equal(await fixture('open-count'),1);
 assert.equal((await lookup(binding)).cardId,card);
 assert.equal(await enabled(org,site),true);
 await fixture('rewind',wMember);
 const second={cardId:card,counter:14,offerDigest:'e'.repeat(64)};
 assert.equal((await clock(worker,'reserve',second)).action,'end');
 await fixture('connection-state',org,'revoked');
 assert.equal(await lookup(binding),null);
 assert.equal(await clock(worker,'record',{offerDigest:second.offerDigest,action:'end'}),null);
 assert.equal(await enabled(org,site),false);
 await fixture('connection-state',org,'active');
 assert.equal(await clock(worker,'reserve',second),null,'replayed tap is still refused');
 const final={cardId:card,counter:15,offerDigest:'f'.repeat(64)};
 assert.equal((await clock(worker,'reserve',final)).action,'end');
 const written=await clock(worker,'record',{offerDigest:final.offerDigest,action:'end'});
 assert.equal(written.state,'ended');
 const row=await fixture('read-shift',written.canonicalShiftId);
 assert.deepEqual([row.agency_id,row.worksite_id,row.membership_id,row.source,row.state],[org,site,wMember,'self','needs-review']);
 assert.ok(Date.parse(row.data.nfcTaps.endAt)>Date.parse(row.data.nfcTaps.startAt));
 const created=await fixture('read-event',written.canonicalShiftId);
 assert.equal(created.action,'create');
 assert.equal(created.input.source,'nfc-stationary-web');
 assert.deepEqual(created.input.nfcTaps,row.data.nfcTaps);
 assert.equal(await fixture('internal-count'),0);
 const accepted=await fixture('bridge-pin');
 assert.equal(accepted,'30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9');
 // Internal-card lookup/status and plan-window still use their original branch.
 await fixture('seed-owned',ownedCard,ownBinding);
 assert.equal((await lookup(ownBinding)).cardId,ownedCard);
 assert.equal((await settings(admin,org,owned,'activate',{cardId:ownedCard})).mode,'nfc_stationary');
 assert.equal((await settings(admin,org,owned)).planWindow.enabled,false);
 // A second fully linked agency at this worksite cannot detach a different agency's card.
 await fixture('fix-other-grant');
 assert.deepEqual((await settings(outsider,other,site)).cards,[]);
 assert.equal(await settings(outsider,other,site,'disable',{cardId:card,fallback:'manual'}),null);
 const spare=item(53),spareBinding='3'.repeat(32),spareToken='5'.repeat(64);
 assert.equal((await pair(admin,org,site,'prepare',{...prepare,cardId:spare,binding:spareBinding,tokenDigest:spareToken})).cardId,spare);
 assert.equal((await pair(admin,org,site,'evidence',{counter:11,tokenDigest:spareToken})).state,'first-read');
 assert.equal((await pair(admin,org,site,'evidence',{counter:12,tokenDigest:spareToken})).cardId,spare);
 assert.deepEqual(await settings(admin,org,site,'disable',{cardId:spare,fallback:'manual'}),{error:'changed'});
 const remaining=await settings(admin,org,site,'disable',{cardId:spare,fallback:null});
 assert.equal(remaining.mode,'nfc_stationary');
 assert.deepEqual(remaining.cards.map(c=>c.id),[card]);
 assert.equal(await enabled(org,site),true);
 assert.equal(await lookup(spareBinding),null);
 assert.deepEqual(await settings(admin,org,site,'disable',{cardId:card,fallback:null}),{error:'choose-fallback'});
 const connectionBefore=await fixture('read-connection',org);
 const disabled=await settings(admin,org,site,'disable',{cardId:card,fallback:'manual'});
 assert.equal(disabled.mode,'manual');
 assert.deepEqual(disabled.cards,[]);
 assert.deepEqual(await fixture('read-connection',org),connectionBefore);
 assert.equal((await fixture('read-connection',other)).state,'active');
 assert.deepEqual(await fixture('read-shift',written.canonicalShiftId),row);
 assert.deepEqual(await fixture('read-event',written.canonicalShiftId),created);
 assert.equal(await enabled(org,site),false);
 assert.equal(await lookup(binding),null);
 assert.equal((await lookup(ownBinding)).cardId,ownedCard);
},true));

const pairSource=process.env.TIMEAX_STATIONARY_PAIR_LIVE_SQL;
test('resume has access to the pairing timestamp without disclosing keys or changing the browser requirement',{skip:!snapshot||!pairSource},()=>withDb(async db=>{
 const exact=await readFile(pairSource,'utf8');
 await db.exec(exact);
 await db.exec(await local('registry-pair-resume-timestamp.sql'));
 const browserTwo='9'.repeat(64),nextToken='d'.repeat(64);
 await db.query("INSERT INTO timeax_core.web_sessions VALUES ($1,$2,clock_timestamp()+interval '1 hour')",[browserTwo,admin]);
 const invoke=(actor,agency,worksite,current,action,payload)=>db.transaction(async x=>{
  await x.exec('SET LOCAL SESSION AUTHORIZATION timeax_timecards_login');
  const result=(await x.query('SELECT timeax_api.stationary_bridge($1,$2,$3,$4,$5,$6,$7,$8::jsonb) result',['pair',issuer,actor,current,agency,worksite,action,JSON.stringify(payload)])).rows[0].result;
  await x.exec('RESET SESSION AUTHORIZATION');
  return result;
 });
 const prepared=await invoke(admin,org,site,sessionFor(admin),'prepare',{tokenDigest,cardId:card,binding,sealed:'v1.'+'a'.repeat(100)});
 assert.equal(prepared.cardId,card);
 assert.deepEqual(await invoke(admin,org,site,sessionFor(admin),'evidence',{tokenDigest,counter:11}),{state:'first-read'});
 const resume={tokenDigest:nextToken,resume:true};
 assert.equal(await invoke(admin,org,owned,browserTwo,'pending',resume),null);
 assert.equal(await invoke(outsider,org,site,sessionFor(outsider),'pending',resume),null);
 assert.equal(await invoke(admin,org,site,sessionFor(outsider),'pending',resume),null);
 assert.equal(await invoke(admin,org,site,browserTwo,'pending',resume),null);
 const resumed=await invoke(admin,org,site,sessionFor(admin),'pending',resume);
 assert.deepEqual(Object.keys(resumed).sort(),['binding','expiresAt','firstRead','organizationId','worksiteId']);
 assert.equal(resumed.expiresAt,prepared.expiresAt); assert.equal(resumed.firstRead,true);
 assert.equal(await invoke(admin,org,site,sessionFor(admin),'evidence',{tokenDigest,counter:12}),null);
 assert.equal(await invoke(admin,org,site,sessionFor(admin),'evidence',{tokenDigest:nextToken,counter:11}),null);
 assert.deepEqual(await invoke(admin,org,site,sessionFor(admin),'evidence',{tokenDigest:nextToken,counter:12}),{state:'verified',cardId:card});
 assert.equal(await invoke(admin,org,site,sessionFor(admin),'pending',resume),null);
},true));

const calendarSource=process.env.TIMEAX_NFC_CALENDAR_LIVE_SQL;
test('exact deployed NFC calendar explains an overlapping worker shift without changing it or opening another',{skip:!snapshot||!calendarSource},()=>withDb(async db=>{
 await db.exec(await readFile(calendarSource,'utf8'));
 await db.exec(await local('calendar-shift-overlap-reason.sql'));
 const invoke=(kind,actor,scopedOrg,scopedSite,cmd,body,session=sessionFor(actor))=>db.transaction(async x=>{
  await x.exec('SET LOCAL SESSION AUTHORIZATION timeax_timecards_login');
  const value=(await x.query('SELECT timeax_api.stationary_bridge($1,$2,$3,$4,$5,$6,$7,$8::jsonb) result',[kind,issuer,
   actor,session,scopedOrg,scopedSite,cmd,JSON.stringify(body)])).rows[0].result;
  await x.exec('RESET SESSION AUTHORIZATION');
  return value;
 });
 const pair=(cmd,body)=>invoke('pair',admin,org,site,cmd,{tokenDigest,...body});
 const clock=(actor,cmd,body,session)=>invoke('calendar',actor,null,null,cmd,body,session);
 await pair('prepare',{cardId:card,binding,sealed:'v1.'+'a'.repeat(100)});
 await pair('evidence',{counter:11});
 assert.equal((await pair('evidence',{counter:12})).state,'verified');
 assert.equal((await invoke('settings',admin,org,site,'activate',{cardId:card})).mode,'nfc_stationary');

 const fixture=(cmd,id=null)=>db.query('SELECT timeax_api.fixture_nfc_state($1,$2,NULL) val',[cmd,id]).then(r=>r.rows[0].val);
 const shift=item(88);
 await fixture('seed-factory-overlap',shift);
 const shiftRead=()=>fixture('read-shift',shift);
 const before=await shiftRead();
 const action={offerDigest:digest,action:'start'};
 assert.equal((await clock(worker,'reserve',{cardId:card,counter:13,offerDigest:digest})).action,'start');
 assert.equal(await clock(otherWorker,'record',action),null,'other worker gets no overlap information');
 assert.equal(await clock(worker,'record',action,sessionFor(otherWorker)),null,'other session gets no overlap information');
 assert.equal(await clock(worker,'record',{...action,offerDigest:'d'.repeat(64)}),null,'wrong offer gets no overlap information');
 assert.deepEqual(await clock(worker,'record',action),{state:'shift-already-recorded'});
 assert.deepEqual(await shiftRead(),before);
 assert.equal(await fixture('open-count'),0);
 assert.equal(await fixture('factory-count'),1);

 await fixture('age-factory-overlap',shift);
 const fresh={cardId:card,counter:14,offerDigest:'e'.repeat(64)};
 assert.equal((await clock(worker,'reserve',fresh)).action,'start');
 assert.deepEqual(await clock(worker,'record',{offerDigest:fresh.offerDigest,action:'start'}),{state:'started'});
 assert.equal(await fixture('open-count'),1);
 assert.deepEqual(await fixture('overlap-acl'),{ordinary:false,oldCreate:false});
},true));

for(const gate of [false,true])test('verified NFC completion respects optional attendance='+gate+' and keeps exact taps',{skip:!snapshot},()=>withDb(async db=>{
 await db.exec(await local('calendar-shift-overlap-reason.sql'));
 await db.exec(await local('calendar-verified-shift-ready.sql'));
 const presenceSql=(await readFile(new URL('../operator/foreman-nfc-presence.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
 const functions=presenceSql.split('DO $rewrite$');
 assert.equal(functions.length,3);
 await db.exec(`CREATE ROLE timeax_factory_timecards_login LOGIN NOINHERIT;
  CREATE FUNCTION timeax_core.leader_team_for_worker(uuid,uuid) RETURNS uuid LANGUAGE sql AS 'SELECT ''''${aIdent}''''::uuid';`.replaceAll("''''","''"));
 await db.exec(functions[0]+'DO $rewrite$'+functions[2]);
 if(gate){
  await db.query("INSERT INTO timeax_core.memberships(id,organization_id,identity_id,role,state) VALUES($1,$2,$3,'team_leader','active')",[aIdent,factory,oIdent]);
  await db.query('INSERT INTO timeax_core.foreman_nfc_presence VALUES($1,$2)',[site,aIdent]);
 }
 const invoke=(kind,actor,scopedOrg,scopedSite,cmd,body)=>db.transaction(async x=>{
  await x.exec('SET LOCAL SESSION AUTHORIZATION timeax_timecards_login');
  const value=(await x.query('SELECT timeax_api.stationary_bridge($1,$2,$3,$4,$5,$6,$7,$8::jsonb) result',[kind,issuer,
   actor,sessionFor(actor),scopedOrg,scopedSite,cmd,JSON.stringify(body)])).rows[0].result;
  await x.exec('RESET SESSION AUTHORIZATION');
  return value;
 });
 const pair=(cmd,body)=>invoke('pair',admin,org,site,cmd,{tokenDigest,...body});
 const clock=(cmd,body)=>invoke('calendar',worker,null,null,cmd,body);
 const fixture=(cmd,id=null,aux=null)=>db.query('SELECT timeax_api.fixture_nfc_state($1,$2,$3) val',[cmd,id,aux]).then(r=>r.rows[0].val);
 const tap=(counter,letter)=>({cardId:card,counter,offerDigest:letter.repeat(64)});
 const record=(offer,action)=>clock('record',{offerDigest:offer.offerDigest,action});
 await pair('prepare',{cardId:card,binding,sealed:'v1.'+'a'.repeat(100)});
 await pair('evidence',{counter:11});
 assert.equal((await pair('evidence',{counter:12})).state,'verified');
 assert.equal((await invoke('settings',admin,org,site,'activate',{cardId:card})).mode,'nfc_stationary');
 const start=tap(13,'a'),end=tap(14,'b');
 assert.equal((await clock('reserve',start)).action,'start');
 assert.deepEqual(await record(start,'start'),{state:'started'});
 await fixture('rewind',wMember);
 const rawStart=await fixture('raw-open',wMember);
 await fixture('seed-review-request',wMember);
 const request=await fixture('read-review-request',wMember);
 assert.equal(request.state,'pending');
 assert.equal((await clock('reserve',end)).action,'end');
 assert.equal(await record(end,'end'),null,'pending worker review is not bypassed by NFC');
 assert.deepEqual(await fixture('read-review-request',wMember),request);
 assert.equal(await fixture('open-count'),1);
 assert.equal(await fixture('factory-count'),0);
 await fixture('resolve-review-request',wMember);
 const freshEnd=tap(15,'c');
 assert.equal((await clock('reserve',freshEnd)).action,'end');
 const rawEnd=await fixture('raw-offer',null,freshEnd.offerDigest);
 const stored=await record(freshEnd,'end');
 assert.equal(stored.state,'ended');
 const row=await fixture('read-shift',stored.canonicalShiftId);
 const entry=await fixture('read-event',stored.canonicalShiftId);
 const raw={startAt:rawStart,endAt:rawEnd};
 const expected=gate?'needs-review':'ready';
 assert.equal(row.state,expected);
 assert.equal(row.data.nfcPresence,gate?'pending':undefined);
 assert.deepEqual(row.data.nfcTaps,raw);
 assert.deepEqual(entry.input.nfcTaps,raw);
 assert.deepEqual(entry.after_record.data.nfcTaps,raw);
 assert.deepEqual([entry.result.state,entry.after_record.state],[expected,expected]);
 assert.equal(entry.input.presenceVerified,false);
 assert.equal(await fixture('open-count'),0);
 assert.equal(await fixture('internal-count'),0);
 assert.equal(await fixture('bridge-pin'),'30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9');

 // A legacy in-flight entry with no original start observation is NOT silently upgraded.
 // Age the completed fixture to avoid starting a second shift in the same recorded minute.
 await fixture('age-factory-overlap',stored.canonicalShiftId);
 const oldStart=tap(16,'d'),oldEnd=tap(17,'e');
 assert.equal((await clock('reserve',oldStart)).action,'start');
 assert.deepEqual(await record(oldStart,'start'),{state:'started'});
 await fixture('rewind-legacy',wMember);
 assert.equal((await clock('reserve',oldEnd)).action,'end');
 const legacy=await record(oldEnd,'end');
 assert.equal(legacy.state,'ended');
 const oldRow=await fixture('read-shift',legacy.canonicalShiftId);
 assert.equal(oldRow.state,'needs-review');
 assert.equal(oldRow.data.nfcTaps,undefined);
 assert.deepEqual(await fixture('overlap-acl'),{ordinary:false,oldCreate:false});
},true));

const ownSource=process.env.TIMEAX_NFC_OWN_LIVE_SQL;
test('own factory tag pairs in owner cabinet, accepts only direct staff, and writes exact taps only to its own ledger',{skip:!snapshot||!ownSource},()=>withDb(async db=>{
 await db.exec(await readFile(ownSource,'utf8'));
 const ownLeader=item(81),otherLeader=item(82),directFixtureWorker=item(64),ownLeaderSubject=item(85);
 const ledger=(await readFile(process.env.TIMEAX_OWN_STAFF_LEDGER_SQL??new URL('../operator/factory-own-staff.sql',import.meta.url),'utf8')).replaceAll('\r\n','\n');
 const exactSection=(from,to)=>{
  const at=ledger.indexOf(from),end=ledger.indexOf(to);
  assert.ok(at>=0&&end>at);
  return ledger.slice(at,end);
 };
 await db.exec("ALTER TABLE timeax_core.memberships ADD COLUMN organization_kind text; ALTER TABLE timeax_core.worksites ADD COLUMN name text DEFAULT 'Synthetic site'; CREATE TABLE IF NOT EXISTS timeax_core.member_display_names(organization_id uuid,membership_id uuid,display_name text); CREATE ROLE timeax_factory_timecards_login LOGIN NOINHERIT; CREATE FUNCTION timeax_core.leader_is_own_staff(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT $1 IN (''"+ownLeader+"''::uuid,''"+otherLeader+"''::uuid)'; CREATE FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT $1=''"+ownLeader+"''::uuid AND $2=''"+directFixtureWorker+"''::uuid AND $3=''"+site+"''::uuid';");
 await db.exec(exactSection('CREATE TABLE timeax_core.factory_own_staff_shifts','CREATE TEMP TABLE factory_own_staff_role_lease'));
 const migration=await local('factory-own-staff-stationary.sql');
 await db.exec(migration);
 assert.equal((await db.query("SELECT has_function_privilege('authenticated','timeax_core.factory_own_staff_nfc_finish(uuid,uuid,uuid,uuid,text,timestamptz)','EXECUTE') AS ordinary")).rows[0].ordinary,false);
 await db.exec(`
 CREATE FUNCTION timeax_api.fixture_own_nfc(cmd text,factory uuid,worker uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 DECLARE month0 date:=date_trunc('month',clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date; sheet0 uuid; pay0 uuid; admin0 uuid; actor0 uuid; start0 timestamptz; end0 timestamptz;
 BEGIN
 CASE cmd
  WHEN 'issue','draft' THEN
   INSERT INTO timeax_core.factory_own_staff_sheets(factory_id,month,snapshot,digest)
    VALUES(factory,month0,'{}',cmd) RETURNING id INTO sheet0;
   INSERT INTO timeax_core.factory_own_staff_payslips(factory_id,member_id,month,sheet_id,rate_cents,deductions,paid_minutes,
     gross_cents,net_cents,deduction_cents,revision,issued_at)
    VALUES(factory,worker,month0,sheet0,2500,'[]',480,20000,20000,0,1,CASE WHEN cmd='issue' THEN clock_timestamp() END);
  WHEN 'confirm-issue' THEN
   SELECT m.id,m.identity_id INTO admin0,actor0 FROM timeax_core.memberships m WHERE m.organization_id=factory AND m.role='factory_admin';
   SELECT p.id INTO pay0 FROM timeax_core.factory_own_staff_payslips p WHERE p.factory_id=factory AND p.member_id=worker AND p.month=month0;
   RETURN timeax_core.factory_own_staff_action(factory,admin0,'factory_admin',actor0,'own-staff-issue-payslip',
    jsonb_build_object('organizationId',factory,'id',pay0,'revision',1,'confirmed',true,'operationId',gen_random_uuid()));
  WHEN 'context-leader' THEN
   SELECT m.identity_id INTO actor0 FROM timeax_core.memberships m WHERE m.id=worker AND m.organization_id=factory AND m.role='team_leader';
   RETURN timeax_core.factory_own_staff_action(factory,worker,'team_leader',actor0,'own-staff-context',
    jsonb_build_object('organizationId',factory,'month',to_char(month0,'YYYY-MM')));
  WHEN 'context-worker','manual-record-worker' THEN
   SELECT m.identity_id INTO actor0 FROM timeax_core.memberships m WHERE m.id=worker AND m.organization_id=factory;
   IF cmd='context-worker' THEN
    RETURN timeax_core.factory_own_staff_action(factory,worker,'worker',actor0,'own-staff-context',
     jsonb_build_object('organizationId',factory,'month',to_char(month0,'YYYY-MM')));
   END IF;
   start0:=date_trunc('minute',clock_timestamp()-interval '90 minutes');
   end0:=start0+interval '30 minutes';
   RETURN timeax_core.factory_own_staff_action(factory,worker,'worker',actor0,'own-staff-record',
    jsonb_build_object('organizationId',factory,'worksiteId','${site}','operationId',gen_random_uuid(),'data',
    jsonb_build_object('localDate',(start0 AT TIME ZONE 'Europe/Warsaw')::date::text,'startAt',start0,'endAt',end0,
      'startTime',to_char(start0 AT TIME ZONE 'Europe/Warsaw','HH24:MI'),'endTime',to_char(end0 AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
      'grossMinutes',30,'paidMinutes',30,'breakMinutes',0,'breakStatus','not-taken','breakTreatment','unpaid','comment','','timeZone','Europe/Warsaw')));
  WHEN 'revoke' THEN
   UPDATE timeax_core.worksite_membership_grants g SET state='revoked' WHERE g.organization_id=factory AND g.membership_id=worker;
   RETURN (SELECT to_jsonb(g.state) FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=factory AND g.membership_id=worker);
  WHEN 'manual-conflict' THEN RETURN to_jsonb(timeax_core.factory_own_staff_nfc_has_conflict(factory,worker,clock_timestamp()-interval '1 minute',clock_timestamp()));
  WHEN 'prior-shift' THEN RETURN to_jsonb(timeax_core.factory_own_staff_nfc_has_conflict(factory,worker,clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour'));
  WHEN 'unissue' THEN DELETE FROM timeax_core.factory_own_staff_payslips p WHERE p.factory_id=factory AND p.member_id=worker;
  WHEN 'read' THEN RETURN (SELECT COALESCE(jsonb_agg(to_jsonb(s)),'[]') FROM timeax_core.factory_own_staff_shifts s);
  WHEN 'open' THEN RETURN to_jsonb(timeax_core.factory_own_staff_nfc_has_open(factory,worker,month0));
  WHEN 'open-target' THEN RETURN (SELECT jsonb_build_object('id',n.id,'startMs',floor(extract(epoch FROM n.start_at)*1000)::bigint) FROM timeax_core.nfc_calendar_open n WHERE n.membership_id=worker);
  WHEN 'manual-off' THEN RETURN to_jsonb(timeax_core.factory_own_staff_nfc_manual_off(factory,'${site}'));
  WHEN 'age-nfc' THEN UPDATE timeax_core.nfc_calendar_open n SET start_at=clock_timestamp()-interval '25 hours',
    scan_observed_at=clock_timestamp()-interval '25 hours 1 second' WHERE n.membership_id=worker;
  WHEN 'audit' THEN RETURN (SELECT COALESCE(jsonb_agg(to_jsonb(a)),'[]') FROM timeax_core.factory_own_staff_nfc_abandons a WHERE a.factory_id=factory AND a.member_id=worker);
  ELSE RAISE EXCEPTION 'Unknown test fixture operation';
 END CASE;
 RETURN NULL;
 END $$;
 REVOKE ALL ON FUNCTION timeax_api.fixture_own_nfc(text,uuid,uuid) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION timeax_api.fixture_own_nfc(text,uuid,uuid) TO timeax_timecards_login;
 `);
 const adminMember=item(61),directIdentity=item(62),directSubject=item(63),directMember=item(64),directCard=item(65),secondFactory=item(66);
 for(const [member,identity,subject,token] of [[ownLeader,item(83),ownLeaderSubject,'2'],[otherLeader,item(84),item(86),'1']]){
  await db.query('INSERT INTO timeax_core.identities(id,issuer,subject,active) VALUES($1,$2,$3,true)',[identity,issuer,subject]);
  await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,'team_leader','active','factory')",[member,factory,identity]);
  await db.query("INSERT INTO timeax_core.worksite_membership_grants VALUES($1,$2,$3,'active',clock_timestamp()-interval '2 hours',NULL)",[factory,site,member]);
  await db.query("INSERT INTO timeax_core.web_sessions VALUES($1,$2,clock_timestamp()+interval '1 hour')",[token.repeat(63)+'0',subject]);
 }
 const session='9'.repeat(64),shown='6'.repeat(32),fixtureToken='7'.repeat(64);
 await db.query("INSERT INTO timeax_core.organizations VALUES($1,'factory','active')",[secondFactory]);
 await db.query("INSERT INTO timeax_core.memberships(id,organization_id,identity_id,role,state) VALUES($1,$2,$3,'factory_admin','active')",[adminMember,factory,oIdent]);
 await db.query('INSERT INTO timeax_core.identities(id,issuer,subject,active) VALUES($1,$2,$3,true)',[directIdentity,issuer,directSubject]);
 await db.query("INSERT INTO timeax_core.web_sessions VALUES($1,$2,clock_timestamp()+interval '1 hour')",[session,directSubject]);
 await db.query("INSERT INTO timeax_core.worker_terms_receipts VALUES($1,'2026-11-27','fb3399d1d8a5a9334310091bc247b810e189bbd92a7b2b682be890c099f2559e')",[directSubject]);
 await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,'worker','active','factory')",[directMember,factory,directIdentity]);
 await db.query("INSERT INTO timeax_core.worksite_membership_grants VALUES($1,$2,$3,'active',clock_timestamp()-interval '2 hours',NULL)",[factory,site,directMember]);

 const invoke=(kind,actor,scopedOrg,scopedSite,cmd,body)=>db.transaction(async x=>{
  await x.exec('SET LOCAL SESSION AUTHORIZATION timeax_timecards_login');
  const value=(await x.query('SELECT timeax_api.stationary_bridge($1,$2,$3,$4,$5,$6,$7,$8::jsonb) result',[kind,actor?issuer:null,
   actor,actor?(actor===directSubject?session:actor===ownLeaderSubject?'2'.repeat(63)+'0':sessionFor(actor)):null,scopedOrg,scopedSite,cmd,JSON.stringify(body)])).rows[0].result;
  await x.exec('RESET SESSION AUTHORIZATION');
  return value;
 });
 const settings=(action,body={})=>invoke('settings',outsider,factory,site,action,{...body,factoryOwn:true});
 const pair=(cmd,body)=>invoke('pair',outsider,factory,site,cmd,{tokenDigest:fixtureToken,...body,factoryOwn:true});
 const clock=(actor,cmd,body)=>invoke('calendar',actor,null,null,cmd,body);
 const lookup=x=>invoke('lookup',null,null,null,'binding',{binding:x});
 const prepared={cardId:directCard,binding:shown,sealed:'v1.'+'a'.repeat(100)};
 assert.equal(await invoke('pair',outsider,factory,site,'prepare',{...prepared,tokenDigest:fixtureToken}),null,'legacy URL scope cannot configure factory tags');
 assert.equal(await invoke('pair',admin,factory,site,'prepare',{...prepared,tokenDigest:fixtureToken,factoryOwn:true}),null,'agency admin cannot configure it');
 assert.equal(await invoke('settings',outsider,factory,owned,'status',{factoryOwn:true}),null,'a different organization owns the site');
 assert.equal(await invoke('settings',outsider,secondFactory,site,'status',{factoryOwn:true}),null,'admin of one factory is not admin of another');
 assert.equal(await invoke('settings',ownLeaderSubject,factory,site,'status',{factoryOwn:true}),null,'even the assigned foreman cannot set up a factory card');
 assert.deepEqual((await settings('status')).cards,[]);
 assert.equal((await pair('prepare',prepared)).cardId,directCard);
 assert.equal(await lookup(shown),null);
 assert.deepEqual(await pair('evidence',{counter:11}),{state:'first-read'});
 assert.equal(await pair('evidence',{counter:11}),null,'same provisioning read is not accepted twice');
 assert.deepEqual(await pair('evidence',{counter:12}),{state:'verified',cardId:directCard});
 assert.equal((await lookup(shown)).cardId,directCard);
 const first={cardId:directCard,counter:13,offerDigest:'a'.repeat(64)};
 assert.equal(await clock(directSubject,'reserve',first),null,'binding has not enabled recording');
 assert.equal((await settings('activate',{cardId:directCard})).mode,'nfc_stationary');
 assert.equal(await clock(worker,'reserve',first),null,'agency placement is not a direct factory membership');
 const ownFixture=cmd=>db.query('SELECT timeax_api.fixture_own_nfc($1,$2,$3) val',[cmd,factory,directMember]).then(r=>r.rows[0].val);
 assert.equal(await ownFixture('manual-off'),true);
 assert.equal((await ownFixture('context-worker')).sites.find(x=>x.id===site)?.nfc,true,'the owning factory NFC mode reaches its own worker');
 await assert.rejects(ownFixture('manual-record-worker'),{code:'42501',message:'NFC time entry is enabled'});

 await ownFixture('issue');
 assert.equal(await clock(directSubject,'reserve',first),null,'an issued own payroll month is closed');
 await ownFixture('unissue');
 await ownFixture('draft');
 assert.equal((await clock(directSubject,'reserve',first)).action,'start');
 assert.deepEqual(await clock(directSubject,'record',{offerDigest:first.offerDigest,action:'start'}),{state:'started'});
 assert.equal(await clock(directSubject,'reserve',first),null,'card replay counter did not weaken');
 const open=()=>ownFixture('open');
 assert.equal(await open(),true);
 const listOverdue=()=>settings('status',{readAbandoned:true});
 const clearOverdue=(x,reason='Phone was unavailable')=>settings('status',{clearAbandoned:{id:x.id,startMs:x.startMs,reason}});
 assert.deepEqual(await listOverdue(),{state:'overdue',items:[]});
 assert.deepEqual(await clearOverdue(await ownFixture('open-target')),{error:'changed'});
 assert.equal(await ownFixture('manual-conflict'),true);
 assert.equal(await ownFixture('prior-shift'),false);
 await assert.rejects(ownFixture('revoke'),{code:'23505'});
 await assert.rejects(ownFixture('confirm-issue'),{code:'P0002',message:'An own NFC shift is still open'});
 assert.deepEqual(await settings('disable',{cardId:directCard,fallback:'manual'}),{error:'shift-open'});
 const fixture=(cmd,id=null,aux=null)=>db.query('SELECT timeax_api.fixture_nfc_state($1,$2,$3) val',[cmd,id,aux]).then(r=>r.rows[0].val);
 await fixture('rewind',directMember);
 const rawStart=await fixture('raw-open',directMember);
 const next={cardId:directCard,counter:14,offerDigest:'e'.repeat(64)};
 assert.equal((await clock(directSubject,'reserve',next)).action,'end');
 const rawEnd=await fixture('raw-offer',null,next.offerDigest);
 assert.equal(await clock(worker,'record',{offerDigest:next.offerDigest,action:'end'}),null);
 const ended=await clock(directSubject,'record',{offerDigest:next.offerDigest,action:'end'});
 assert.equal(ended.state,'ended');
 assert.equal(await clock(directSubject,'record',{offerDigest:next.offerDigest,action:'end'}),null);
 const rows=await ownFixture('read');
 assert.equal(rows.length,1);
 const saved=rows[0];
 assert.deepEqual([saved.id,saved.factory_id,saved.worksite_id,saved.member_id,saved.status,saved.revision,saved.source],
  [ended.canonicalShiftId,factory,site,directMember,'pending',1,'nfc']);
 assert.deepEqual(saved.data.nfcTaps,{startAt:rawStart,endAt:rawEnd});
 const leaderHours=id=>db.query("SELECT timeax_api.fixture_own_nfc('context-leader',$1,$2) val",[factory,id]).then(r=>r.rows[0].val);
 const directHours=await leaderHours(ownLeader);
 assert.deepEqual(directHours.shifts.map(s=>s.id),[ended.canonicalShiftId]);
 assert.deepEqual(directHours.shifts[0].data.nfcTaps,{startAt:rawStart,endAt:rawEnd});
 assert.deepEqual((await leaderHours(otherLeader)).shifts,[]);
 assert.equal(await fixture('factory-count'),0);
 assert.equal(await fixture('internal-count'),0);
 assert.equal(await open(),false);
 const secondStart={cardId:directCard,counter:15,offerDigest:'8'.repeat(64)};
 assert.equal((await clock(directSubject,'reserve',secondStart)).action,'start');
 assert.deepEqual(await clock(directSubject,'record',{offerDigest:secondStart.offerDigest,action:'start'}),{state:'started'});
 const oldEnd={cardId:directCard,counter:16,offerDigest:'6'.repeat(64)};
 assert.equal((await clock(directSubject,'reserve',oldEnd)).action,'end');
 await ownFixture('age-nfc');
 const authenticStart=await fixture('raw-open',directMember);
 const overdue=await listOverdue();
 assert.equal(overdue.state,'overdue');
 assert.equal(overdue.items.length,1);
 const item0=overdue.items[0];
 assert.equal(item0.memberId,directMember);
 const proof={id:item0.id,startMs:item0.startMs,reason:'Phone was unavailable'};
 assert.equal(await invoke('settings',outsider,factory,site,'status',{readAbandoned:true}),null,'legacy agency route has no facility');
 assert.equal(await invoke('settings',admin,factory,site,'status',{factoryOwn:true,clearAbandoned:proof}),null);
 assert.equal(await invoke('settings',directSubject,factory,site,'status',{factoryOwn:true,clearAbandoned:proof}),null,'worker cannot clear by API');
 assert.equal(await invoke('settings',outsider,factory,owned,'status',{factoryOwn:true,clearAbandoned:proof}),null);
 assert.equal(await clearOverdue(item0,'  '),null);
 assert.deepEqual(await clearOverdue({...item0,startMs:item0.startMs+1}),{error:'changed'});
 assert.equal((await ownFixture('audit')).length,0);
 assert.deepEqual(await clearOverdue(item0),{state:'cleared',id:item0.id});
 assert.deepEqual(await clearOverdue(item0),{error:'changed'});
 assert.deepEqual(await listOverdue(),{state:'overdue',items:[]});
 const audit=await ownFixture('audit');
 assert.equal(audit.length,1);
 assert.deepEqual([audit[0].open_id,audit[0].member_id,audit[0].card_id,audit[0].actor_id,audit[0].reason,audit[0].scan_observed_at],
  [item0.id,directMember,directCard,oIdent,proof.reason,authenticStart]);
 assert.equal(await clock(directSubject,'record',{offerDigest:oldEnd.offerDigest,action:'end'}),null,'old close receipt was cleared');
 assert.equal(await clock(directSubject,'reserve',{...oldEnd,offerDigest:'7'.repeat(64)}),null,'card counter did not roll back');
 assert.equal(await fixture('open-count'),0);
 assert.deepEqual(await ownFixture('read'),rows,'no paid hours or completed shifts were fabricated or changed');
 assert.equal(await ownFixture('manual-conflict'),false);
 assert.equal(await ownFixture('revoke'),'revoked');
 assert.equal((await settings('disable',{cardId:directCard,fallback:'manual'})).mode,'manual');
 assert.equal(await ownFixture('manual-off'),false);
 assert.equal(await lookup(shown),null);
 assert.equal((await ownFixture('read')).length,1);
 assert.equal(await fixture('bridge-pin'),'30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9');
},true));
