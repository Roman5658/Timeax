// Isolated PostgreSQL/PGlite exercise. Never points to production.
// Set TIMEAX_PGLITE_MODULE to an installed local PGlite main.js/index.cjs.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
const pglite=process.env.TIMEAX_PGLITE_MODULE;
const sha=s=>createHash('sha256').update(s).digest('hex');
const read=f=>readFileSync(new URL('../operator/'+f,import.meta.url),'utf8').replace(/\r/g,'');
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('disposable PG: exact preview, NFC hold, stale scope, all-or-nothing deletion and no replay',{skip:!pglite},async()=>{
 const {PGlite}=await import(pathToFileURL(pglite).href);
 const db=new PGlite();
 try{
  await db.exec([
   'CREATE SCHEMA timeax_api; CREATE SCHEMA timeax_core; CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA timeax_owner_qa',
   'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE timeax_account_admin_login',
   "GRANT USAGE ON SCHEMA timeax_api TO timeax_account_admin_login,authenticated",
   'CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_super_admin boolean,created_at timestamptz DEFAULT now())',
   'CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean)',
   'CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,identity_id uuid,organization_id uuid,role text,state text)',
   'CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text)',
   'CREATE TABLE timeax_core.self_service_agencies(identity_id uuid,organization_id uuid)',
   'CREATE TABLE timeax_core.factory_registration_requests(id uuid,organization_id uuid,identity_id uuid,reviewed_by uuid,state text)',
   'CREATE TABLE timeax_core.factory_authority_reviewers(identity_id uuid,active boolean)',
   'CREATE TABLE timeax_core.registration_reviewers(identity_id uuid)',
   'CREATE TABLE timeax_core.worksites(id uuid,owner_organization_id uuid)',
   'CREATE TABLE timeax_core.factory_connection_requests(id uuid,worksite_id uuid,factory_id uuid,agency_id uuid,requested_by uuid,decided_by uuid,state text)',
   'CREATE TABLE timeax_core.factory_worker_placements(id uuid,worksite_id uuid,agency_id uuid,membership_id uuid)',
   'CREATE TABLE timeax_core.agency_factory_connection_invitations(connection_id uuid,agency_id uuid,registration_request_id uuid)',
   'CREATE TABLE timeax_core.worksite_membership_grants(organization_id uuid,worksite_id uuid,membership_id uuid)',
   'CREATE TABLE timeax_core.worksite_organization_grants(owner_organization_id uuid,organization_id uuid,worksite_id uuid)',
   'CREATE TABLE timeax_core.agency_worksite_grant_history(organization_id uuid,worksite_id uuid,membership_id uuid)',
   'CREATE TABLE timeax_core.agency_worksite_preferences(organization_id uuid,worksite_id uuid)',
   'CREATE TABLE timeax_core.timecard_shifts(id uuid,organization_id uuid,membership_id uuid,worksite_id uuid,value int)',
   'CREATE TABLE timeax_core.factory_timecard_shifts(agency_id uuid,membership_id uuid,worksite_id uuid)',
   'CREATE TABLE timeax_core.internal_timecards(organization_id uuid,worksite_id uuid,created_by uuid)',
   'CREATE TABLE timeax_core.received_factory_timecards(agency_id uuid,worksite_id uuid,created_by uuid)',
   'CREATE TABLE timeax_core.payroll_publications(id uuid)',
   'CREATE TABLE timeax_core.payroll_drafts(id uuid,agency_id uuid)',
   'CREATE TABLE timeax_core.personal_received_payslips(agency_id uuid,worker_identity_id uuid)',
   'CREATE TABLE timeax_core.nfc_calendar_cards(id uuid,organization_id uuid,worksite_id uuid,active boolean)',
   'CREATE TABLE timeax_core.nfc_calendar_offers(card_id uuid,membership_id uuid)',
   'CREATE TABLE timeax_core.nfc_calendar_open(card_id uuid,membership_id uuid)',
   'CREATE TABLE timeax_core.nfc_stationary_enrollment(card_id uuid,owner_identity_id uuid)',
   'CREATE TABLE timeax_core.nfc_stationary_key_envelopes(card_id uuid)',
   'CREATE TABLE timeax_core.nfc_site_plan_windows(organization_id uuid,worksite_id uuid)',
   'CREATE TABLE timeax_core.agency_registration_requests(issuer text,subject text)',
   'CREATE TABLE timeax_owner_qa.grants(issuer text,subject text,revoked_at timestamptz)',
   'CREATE TABLE storage.objects(owner uuid,owner_id text)',
   'CREATE TABLE timeax_core.fixture_block(kind text)',
   "CREATE TABLE timeax_core.fixture_deleted(account_id uuid)"
  ].join(';\n')+';');
  await db.exec(read('admin-account-reset-routing.sql').split('$updated$')[1]);
  // Mock only individual reset bodies. Routing and the actual cohort coordinator run unchanged.
  await db.exec(`
   CREATE FUNCTION timeax_core.admin_account_reset_dispatch(a uuid, wanted text, c jsonb) RETURNS jsonb
     LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fixture$
   DECLARE i uuid; o uuid; v_kind text; mail text;
   BEGIN
    SELECT email INTO mail FROM auth.users WHERE id=a;
    SELECT id INTO i FROM timeax_core.identities WHERE subject=a::text;
    SELECT organization_id,CASE role WHEN 'factory_admin' THEN 'factory' WHEN 'agency_admin' THEN 'agency' ELSE 'worker' END
      INTO o,v_kind FROM timeax_core.memberships WHERE identity_id=i;
    IF v_kind IS NULL THEN RETURN jsonb_build_object('state','not-enabled'); END IF;
    IF c IS NULL THEN RETURN jsonb_build_object('state','preview','id',a,'scope','test-'||v_kind,'email',mail,
      'reset',jsonb_build_object('revision',repeat('a',64),'organizationId',o)); END IF;
    IF wanted<>'delete-test-'||v_kind OR c->>'email'<>mail OR c->>'revision'<>repeat('a',64)
      OR EXISTS(SELECT 1 FROM timeax_core.fixture_block b WHERE b.kind=v_kind)
    THEN RETURN jsonb_build_object('state','blocked'); END IF;
    INSERT INTO timeax_core.fixture_deleted VALUES(a);
    DELETE FROM timeax_core.timecard_shifts WHERE membership_id IN (SELECT id FROM timeax_core.memberships WHERE identity_id=i);
    DELETE FROM timeax_core.factory_registration_requests WHERE identity_id=i;
    DELETE FROM timeax_core.memberships WHERE identity_id=i;
    IF v_kind='agency' THEN DELETE FROM timeax_core.self_service_agencies WHERE identity_id=i; END IF;
    IF v_kind<>'worker' THEN DELETE FROM timeax_core.worksites WHERE owner_organization_id=o;
     DELETE FROM timeax_core.organizations WHERE id=o; END IF;
    DELETE FROM timeax_core.identities WHERE id=i;
    DELETE FROM auth.users WHERE id=a;
    RETURN jsonb_build_object('state','deleted','id',a);
   END $fixture$;
   REVOKE ALL ON FUNCTION timeax_core.admin_account_reset_dispatch(uuid,text,jsonb) FROM PUBLIC;
   REVOKE ALL ON FUNCTION timeax_api.admin_accounts(text,uuid,text) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION timeax_api.admin_accounts(text,uuid,text) TO timeax_account_admin_login,authenticated;
  `);
  const old=(await db.query("SELECT pg_get_functiondef('timeax_api.admin_accounts(text,uuid,text)'::regprocedure) as d")).rows[0].d;
  // Normalized function header differs in PGlite. Substitute only its isolated baseline pin.
  const migration=read('admin-test-cohort-reset.sql');
  const patched=old.replace("  IF session_user <> 'timeax_account_admin_login'",()=>migration.split('$new$')[1]);
  await db.exec(migration.replace('a8c1d03771645b0bfe6ea13d0b67360aa614011aaab63f17d2e0610582eb9d81',sha(old))
    .replace('db408f9185ad5b3e4ec1107890ee3ff78407521827835172a3e2a839a6d80607',sha(patched)));
  const issuer='https://rohgpgogsdtiltbocdao.supabase.co/auth/v1', kinds=['worker','worker','agency','factory','reviewer'];
  const targets=kinds.map((kind,k)=>({id:id(k+1),email:'test'+k+'@example.test',kind}));
  for(const [k,t] of [...targets,{id:id(6),email:'outsider@example.test'}].entries()){
   await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())',[t.id,t.email]);
   await db.query('INSERT INTO timeax_core.identities VALUES($1,$2,$3,true)',[id(k+11),issuer,t.id]);
  }
  await db.query("INSERT INTO timeax_core.organizations VALUES($1,'agency'),($2,'factory'),($3,'agency')",[id(31),id(32),id(33)]);
  for(const [n,identity,org,role] of [[21,11,31,'worker'],[22,12,31,'worker'],[23,13,31,'agency_admin'],[24,14,32,'factory_admin'],[26,16,33,'agency_admin']])
   await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,$4,'active')",[id(n),id(identity),id(org),role]);
  await db.query('INSERT INTO timeax_core.self_service_agencies VALUES($1,$2)',[id(13),id(31)]);
  await db.query("INSERT INTO timeax_core.factory_registration_requests VALUES($1,$2,$3,$4,'approved')",[id(43),id(32),id(14),id(15)]);
  await db.query('INSERT INTO timeax_core.factory_authority_reviewers VALUES($1,true)',[id(15)]);
  await db.query('INSERT INTO timeax_core.worksites VALUES($1,$2),($3,$4),($5,$6)',[id(41),id(31),id(42),id(32),id(44),id(33)]);
  await db.query("INSERT INTO timeax_core.factory_connection_requests VALUES($1,$2,$3,$4,$5,$6,'active')",[id(51),id(42),id(32),id(31),id(24),id(23)]);
  await db.query('INSERT INTO timeax_core.factory_worker_placements VALUES($1,$2,$3,$4)',[id(52),id(42),id(31),id(21)]);
  await db.query('INSERT INTO timeax_core.worksite_membership_grants VALUES($1,$2,$3)',[id(31),id(42),id(21)]);
  await db.query('INSERT INTO timeax_core.worksite_organization_grants VALUES($1,$2,$3)',[id(32),id(31),id(42)]);
  await db.query('INSERT INTO timeax_core.timecard_shifts VALUES($1,$2,$3,$4,1),($5,$6,$7,$8,2)',[id(60),id(31),id(21),id(41),id(61),id(33),id(26),id(44)]);
  await db.query('INSERT INTO timeax_core.nfc_calendar_cards VALUES($1,$2,$3,true),($4,$5,$6,true)',[id(70),id(31),id(41),id(71),id(33),id(44)]);
  await db.query('INSERT INTO timeax_core.nfc_stationary_key_envelopes VALUES($1),($2)',[id(70),id(71)]);
  await db.query('INSERT INTO timeax_core.nfc_stationary_enrollment VALUES($1,$2),($3,$4)',[id(70),id(13),id(71),id(16)]);
  const expected={accounts:5,organizations:2,shifts:1,activeCards:1,cardRecords:1,connections:1,placements:1};
  const query=async (sql,args=[]) => (await db.query(sql,args)).rows;
  const invoke=async (action,revision=null,role='timeax_account_admin_login')=>{
   await db.exec('SET SESSION AUTHORIZATION '+role);
   try{return (await query('SELECT timeax_api.admin_accounts($1,NULL,$2) result',[action,revision]))[0].result;}
   finally{await db.exec('SET SESSION AUTHORIZATION postgres');}
  };
  await assert.rejects(invoke('preview-test-cohort',null,'authenticated'),/Cohort reset denied/);
  assert.equal((await invoke('preview-test-cohort')).state,'not-enabled');
  await db.query("INSERT INTO timeax_core.admin_reset_cohort_marker(cohort_id,targets,expected,expires_at) VALUES($1,$2,$3,now()+interval '10 minutes')",[id(80),JSON.stringify(targets),JSON.stringify(expected)]);
  const p1=await invoke('preview-test-cohort');
  assert.equal(p1.state,'preview');assert.deepEqual(p1.impact,expected);assert.equal(p1.accounts.length,5);assert.equal(p1.nfcRecoveryRequired,true);
  assert.equal((await invoke('delete-test-cohort',p1.revision)).state,'blocked');
  await db.exec('UPDATE timeax_core.admin_reset_cohort_marker SET nfc_recovery_verified_at=clock_timestamp()');
  const p2=await invoke('preview-test-cohort');assert.equal(p2.nfcRecoveryRequired,false);
  assert.notEqual(p2.revision,p1.revision);assert.equal((await invoke('delete-test-cohort',p1.revision)).state,'changed');
  await db.query('UPDATE timeax_core.timecard_shifts SET value=9 WHERE id=$1',[id(60)]);
  assert.equal((await invoke('delete-test-cohort',p2.revision)).state,'changed');
  const p3=await invoke('preview-test-cohort');
  await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,'worker','active')",[id(27),id(16),id(31)]);
  assert.equal((await invoke('delete-test-cohort',p3.revision)).state,'blocked');
  await db.query('DELETE FROM timeax_core.memberships WHERE id=$1',[id(27)]);
  await db.exec("INSERT INTO timeax_core.fixture_block VALUES('factory')");
  assert.equal((await invoke('delete-test-cohort',p3.revision)).state,'blocked');
  assert.deepEqual((await query('SELECT account_id FROM timeax_core.fixture_deleted')),[]);
  assert.equal((await query('SELECT count(*)::int n FROM auth.users'))[0].n,6);
  assert.equal((await query('SELECT count(*)::int n FROM timeax_core.nfc_calendar_cards'))[0].n,2);
  assert.equal((await query('SELECT count(*)::int n FROM timeax_core.factory_connection_requests'))[0].n,1);
  await db.exec("DELETE FROM timeax_core.fixture_block WHERE kind='factory'");
  const done=await invoke('delete-test-cohort',p3.revision);assert.equal(done.state,'deleted');assert.equal(done.ids.length,5);
  assert.deepEqual(await query('SELECT id FROM auth.users'),[{id:id(6)}]);
  assert.deepEqual(await query('SELECT id FROM timeax_core.organizations'),[{id:id(33)}]);
  assert.deepEqual(await query('SELECT id FROM timeax_core.timecard_shifts'),[{id:id(61)}]);
  assert.deepEqual(await query('SELECT id FROM timeax_core.nfc_calendar_cards'),[{id:id(71)}]);
  assert.equal((await invoke('preview-test-cohort')).state,'not-enabled');
  assert.equal((await invoke('delete-test-cohort',p3.revision)).state,'not-enabled');
 }finally{await db.close();}
});