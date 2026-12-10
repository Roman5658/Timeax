import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const sql=readFileSync(new URL('../operator/factory-receipt-agency-approval.sql',import.meta.url),'utf8');
// Exact baseline catalog SQL, installed only in a disposable in-memory database.
const baseline=`
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE timeax_payroll_owner NOLOGIN;
CREATE ROLE timeax_payroll_login NOINHERIT LOGIN;
CREATE ROLE timeax_factory_timecards_owner NOLOGIN;
CREATE ROLE timeax_factory_timecards_login NOINHERIT LOGIN;
CREATE ROLE timeax_account_owner NOLOGIN;
CREATE SCHEMA timeax_core;
GRANT USAGE ON SCHEMA timeax_core TO anon,authenticated,service_role,timeax_payroll_login,timeax_factory_timecards_login,timeax_payroll_owner,timeax_factory_timecards_owner,timeax_account_owner;
GRANT CREATE ON SCHEMA timeax_core TO timeax_payroll_owner;
CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,name text NOT NULL);
CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid NOT NULL,role text NOT NULL);
CREATE TABLE timeax_core.internal_timecards(id uuid PRIMARY KEY,organization_id uuid NOT NULL,worksite_id uuid NOT NULL,date_from date,date_to date,snapshot jsonb NOT NULL);
CREATE TABLE timeax_core.received_factory_timecards(id uuid PRIMARY KEY,agency_id uuid NOT NULL,worksite_id uuid NOT NULL,date_from date,date_to date,snapshot jsonb NOT NULL);
CREATE TABLE timeax_core.payroll_settings(agency_id uuid PRIMARY KEY,enabled boolean NOT NULL,auto_draft boolean NOT NULL);
CREATE TABLE timeax_core.payroll_drafts(agency_id uuid,member_id uuid,kind text,source_id uuid,source jsonb,source_sha256 text,rate_snapshot jsonb,UNIQUE(kind,source_id,member_id));
GRANT SELECT ON timeax_core.organizations,timeax_core.memberships,timeax_core.internal_timecards,timeax_core.received_factory_timecards TO timeax_payroll_owner;
GRANT SELECT,UPDATE ON timeax_core.payroll_settings TO timeax_payroll_owner;
GRANT SELECT,INSERT ON timeax_core.payroll_drafts TO timeax_payroll_owner;
GRANT SELECT,INSERT ON timeax_core.received_factory_timecards TO timeax_factory_timecards_owner;
CREATE VIEW timeax_core.payroll_sources AS
 WITH sheets AS (
         SELECT 'internal'::text AS kind,
            internal_timecards.id,
            internal_timecards.organization_id AS agency_id,
            internal_timecards.worksite_id,
            internal_timecards.date_from,
            internal_timecards.date_to,
            internal_timecards.snapshot
           FROM timeax_core.internal_timecards
        UNION ALL
         SELECT 'factory'::text,
            received_factory_timecards.id,
            received_factory_timecards.agency_id,
            received_factory_timecards.worksite_id,
            received_factory_timecards.date_from,
            received_factory_timecards.date_to,
            received_factory_timecards.snapshot
           FROM timeax_core.received_factory_timecards
          WHERE ((received_factory_timecards.snapshot ->> 'status'::text) = 'received'::text)
        )
 SELECT s.kind,
    s.id AS source_id,
    s.agency_id,
    m.id AS member_id,
    jsonb_build_object('kind', s.kind, 'sourceId', s.id, 'agencyId', s.agency_id, 'siteId', s.worksite_id, 'dateFrom', s.date_from, 'dateTo', s.date_to, 'agencyName', o.name, 'siteName', (s.snapshot ->> 'worksiteName'::text), 'workerKey', m.id, 'workerName', COALESCE(max(((r.value -> 'workerLabel'::text) ->> 'name'::text)), ''::text), 'workerLabel', jsonb_build_object('name', max(((r.value -> 'workerLabel'::text) ->> 'name'::text)), 'reference', max(((r.value -> 'workerLabel'::text) ->> 'reference'::text)), 'revision', max((((r.value -> 'workerLabel'::text) ->> 'revision'::text))::integer), 'source', 'archive-snapshot'), 'timeZone', 'Europe/Warsaw', 'rows', jsonb_agg(r.value ORDER BY ((r.value -> 'data'::text) ->> 'localDate'::text), (r.value ->> 'id'::text)), 'paidMinutes', sum((((r.value -> 'data'::text) ->> 'paidMinutes'::text))::integer)) AS payload
   FROM (((sheets s
     CROSS JOIN LATERAL jsonb_array_elements((s.snapshot -> 'rows'::text)) r(value))
     JOIN timeax_core.memberships m ON (((m.id = ((r.value ->> 'membershipId'::text))::uuid) AND (m.organization_id = s.agency_id) AND (m.role = 'worker'::text))))
     JOIN timeax_core.organizations o ON ((o.id = s.agency_id)))
  GROUP BY s.kind, s.id, s.agency_id, m.id, s.worksite_id, s.date_from, s.date_to, (s.snapshot ->> 'worksiteName'::text), o.name;
ALTER VIEW timeax_core.payroll_sources OWNER TO timeax_payroll_owner;
GRANT SELECT ON timeax_core.payroll_sources TO timeax_account_owner;
CREATE FUNCTION timeax_core.payroll_rate_snapshot(uuid,uuid,jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $body$ BEGIN
 IF $3->>'siteName'='Failure fixture' THEN RAISE EXCEPTION 'Synthetic rate failure'; END IF;
 RETURN '[]'::jsonb;
END $body$;
CREATE OR REPLACE FUNCTION timeax_core.payroll_make_drafts(p_kind text, p_source uuid, p_member uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$

BEGIN

 INSERT INTO timeax_core.payroll_drafts(agency_id,member_id,kind,source_id,source,source_sha256,rate_snapshot)

 SELECT s.agency_id,s.member_id,s.kind,s.source_id,s.payload,encode(sha256(convert_to(s.payload::text,'UTF8')),'hex'),timeax_core.payroll_rate_snapshot(s.agency_id,s.member_id,s.payload)

 FROM timeax_core.payroll_sources s WHERE s.kind=p_kind AND s.source_id=p_source AND (p_member IS NULL OR s.member_id=p_member)

 ON CONFLICT(kind,source_id,member_id) DO NOTHING;

END $function$;
ALTER FUNCTION timeax_core.payroll_make_drafts(text,uuid,uuid) OWNER TO timeax_payroll_owner;
REVOKE ALL ON FUNCTION timeax_core.payroll_make_drafts(text,uuid,uuid) FROM PUBLIC;
CREATE OR REPLACE FUNCTION timeax_core.payroll_on_archive()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$

DECLARE agency uuid;kind text;BEGIN

 IF TG_TABLE_NAME='internal_timecards' THEN agency=NEW.organization_id;kind='internal';ELSE agency=NEW.agency_id;kind='factory';END IF;

 PERFORM 1 FROM timeax_core.payroll_settings WHERE agency_id=agency AND enabled AND auto_draft FOR SHARE;

 IF FOUND THEN PERFORM timeax_core.payroll_make_drafts(kind,NEW.id,NULL);END IF;

 RETURN NEW;

END $function$;
ALTER FUNCTION timeax_core.payroll_on_archive() OWNER TO timeax_payroll_owner;
REVOKE ALL ON FUNCTION timeax_core.payroll_on_archive() FROM PUBLIC;
CREATE TRIGGER payroll_draft_factory AFTER INSERT ON timeax_core.received_factory_timecards FOR EACH ROW EXECUTE FUNCTION timeax_core.payroll_on_archive();
REVOKE CREATE ON SCHEMA timeax_core FROM timeax_payroll_owner;
`;

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),worker=id(2),worksite=id(3),actor=id(4),other=id(5);
function snapshot(name='Synthetic site',status='received'){
 return JSON.stringify({status,worksiteName:name,rows:[{membershipId:worker,id:id(50),
   workerLabel:{name:'Synthetic worker',reference:'fixture',revision:1},
   data:{localDate:'2026-12-10',paidMinutes:480}}]});
}
const lookup=(d,relation,sourceId)=>d.query('SELECT * FROM timeax_core.'+relation+' WHERE source_id=$1',[sourceId]).then(r=>r.rows);
const approvals=(d,id)=>d.query('SELECT * FROM timeax_core.factory_receipt_agency_approvals WHERE receipt_id=$1',[id]).then(r=>r.rows);
const receive=(d,id,name,status)=>d.query("INSERT INTO timeax_core.received_factory_timecards VALUES($1,$2,$3,'2026-12-10','2026-12-10',$4)",[id,org,worksite,snapshot(name,status)]);
const withRole=(d,role,fn)=>d.transaction(async tx=>{await tx.exec('SET LOCAL ROLE '+role);return fn(tx)});
const approve=(d,id)=>withRole(d,'timeax_factory_timecards_owner',tx=>tx.query(
 "UPDATE timeax_core.factory_receipt_agency_approvals SET approved_at=clock_timestamp(),approved_by=$2 WHERE agency_id=$3 AND receipt_id=$1 RETURNING *",[id,actor,org]));
const manuallyDraft=(d,id)=>withRole(d,'timeax_payroll_owner',tx=>tx.query("SELECT timeax_core.payroll_make_drafts('factory',$1,$2)",[id,worker]));

test('factory approvals gate both draft paths; preserve legacy/internal and optional auto-draft',async()=>{
 const db=new PGlite();
 try{
  await db.exec(baseline);
  await db.query("INSERT INTO timeax_core.organizations VALUES($1,'Synthetic agency'),($2,'Other synthetic agency')",[org,other]);
  await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,'worker')",[worker,org]);
  await db.query("INSERT INTO timeax_core.payroll_settings VALUES($1,true,true)",[org]);
  const legacy=id(10),internal=id(11),first=id(12),manual=id(13),fails=id(14),voided=id(15);
  await receive(db,legacy);
  await db.query("INSERT INTO timeax_core.internal_timecards VALUES($1,$2,$3,'2026-12-10','2026-12-10',$4)",[internal,org,worksite,snapshot()]);
  const viewMetadata="SELECT relowner,relacl::text FROM pg_class WHERE oid='timeax_core.payroll_sources'::regclass";
  const before=await db.query(viewMetadata);
  // PGlite 18 adds the implicit UNION alias AS text absent from production PG 17's deparse.
  // Change only the independently inspected, equivalent disposable view's pre-migration pin.
  const baselinePin='ebb2e511558563b42f6bb4e37485a5c74b5e1cf5fefb7e86d92228c9576c427f';
  const pglite18Pin='cdd6370d10a331fe2a84cfa1169dba1dd5970642319dda51d5c22700e191a6a7';
  const givenPin=(await db.query("SELECT encode(sha256(convert_to(pg_get_viewdef('timeax_core.payroll_sources'::regclass,false),'UTF8')),'hex') AS pin")).rows[0].pin;
  assert.ok([baselinePin,pglite18Pin].includes(givenPin));
  await db.exec(sql.replace(baselinePin,givenPin));
  assert.deepEqual((await db.query(viewMetadata)).rows,before.rows);
  const postFingerprint=(await db.query("SELECT encode(sha256(convert_to(pg_get_viewdef('timeax_core.payroll_sources'::regclass,false),'UTF8')),'hex') AS fingerprint")).rows[0].fingerprint;
  console.log('payroll_sources post-migration SHA256:',postFingerprint);
  const grants=(await db.query(`
   SELECT has_table_privilege('anon','timeax_core.factory_receipt_agency_approvals','SELECT') AS anon,
    has_table_privilege('authenticated','timeax_core.factory_receipt_agency_approvals','SELECT') AS authenticated,
    has_table_privilege('service_role','timeax_core.factory_receipt_agency_approvals','SELECT') AS service_role,
    has_table_privilege('timeax_factory_timecards_login','timeax_core.factory_receipt_agency_approvals','SELECT') AS login,
    has_column_privilege('timeax_factory_timecards_owner','timeax_core.factory_receipt_agency_approvals','agency_id','UPDATE') AS update_agency,
    has_function_privilege('timeax_factory_timecards_owner','timeax_core.factory_receipt_auto_draft_after_approval()','EXECUTE') AS direct_auto_draft,
    has_schema_privilege('timeax_payroll_owner','timeax_core','CREATE') AS lingering_ddl
  `)).rows[0];
  assert.ok(Object.values(grants).every(x=>x===false));
  const inherited=(await db.query("SELECT 1 FROM pg_auth_members WHERE roleid='timeax_payroll_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole")).rows;
  assert.equal(inherited.length,0);
  assert.equal((await approvals(db,legacy)).length,0);
  assert.equal((await lookup(db,'payroll_sources',legacy)).length,1);
  assert.equal((await lookup(db,'payroll_drafts',legacy)).length,1);
  assert.equal((await lookup(db,'payroll_sources',internal)).length,1);
  assert.equal((await withRole(db,'timeax_account_owner',tx=>lookup(tx,'payroll_sources',legacy))).length,1);

  await withRole(db,'timeax_factory_timecards_owner',tx=>receive(tx,first));
  assert.deepEqual(await approvals(db,first),[{receipt_id:first,agency_id:org,approved_at:null,approved_by:null}]);
  assert.equal((await lookup(db,'payroll_sources',first)).length,0);
  assert.equal((await lookup(db,'payroll_drafts',first)).length,0);
  await manuallyDraft(db,first);
  assert.equal((await lookup(db,'payroll_drafts',first)).length,0);
  const allowed=await approve(db,first);
  assert.equal(allowed.rows[0].approved_by,actor);
  assert.ok(allowed.rows[0].approved_at);
  assert.equal((await lookup(db,'payroll_sources',first)).length,1);
  assert.equal((await lookup(db,'payroll_drafts',first)).length,1);
  assert.equal((await approve(db,first)).affectedRows,0);
  await manuallyDraft(db,first);
  assert.equal((await lookup(db,'payroll_drafts',first)).length,1);

  await db.query('UPDATE timeax_core.payroll_settings SET auto_draft=false WHERE agency_id=$1',[org]);
  await receive(db,manual);
  assert.equal((await approve(db,manual)).affectedRows,1);
  assert.equal((await lookup(db,'payroll_drafts',manual)).length,0);
  await manuallyDraft(db,manual);
  assert.equal((await lookup(db,'payroll_drafts',manual)).length,1);

  await db.query('UPDATE timeax_core.payroll_settings SET auto_draft=true WHERE agency_id=$1',[org]);
  await receive(db,fails,'Failure fixture');
  assert.equal((await approve(db,fails)).affectedRows,1);
  assert.equal((await lookup(db,'payroll_drafts',fails)).length,0);
  assert.equal((await lookup(db,'payroll_sources',fails)).length,1);
  await receive(db,voided,'Voided fixture','voided');
  assert.equal((await approve(db,voided)).affectedRows,1);
  assert.equal((await lookup(db,'payroll_sources',voided)).length,0);
 }finally{await db.close()}
});
