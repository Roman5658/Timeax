-- Factory deliveries stay immutable. Payroll has one source per agency/worker/calendar month.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='55s';
DO $check$
BEGIN
 IF current_user<>'postgres'
  OR encode(sha256(convert_to(pg_get_viewdef('timeax_core.payroll_sources'::regclass,false),'UTF8')),'hex')<>'d0c9c2d1917f728059731fc55e9350b58806cc17c23ddeed1b0cea52974ad207'
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_core.payroll_make_drafts(text,uuid,uuid)'::regprocedure),'UTF8')),'hex')<>'a7581a389ce2a04009c30a8c882c4f6ddf950952251683428912c0577c4df3f8'
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_core.factory_receipt_auto_draft_after_approval()'::regprocedure),'UTF8')),'hex')<>'f64141f6b5ecc1bd0481513938058515c58751600c501773cdc6120d6c3db8b4'
 THEN RAISE EXCEPTION 'Unexpected factory monthly settlement contract';END IF;
END $check$;

CREATE TEMP TABLE payroll_month_lease ON COMMIT DROP AS
 SELECT has_schema_privilege('timeax_payroll_owner','timeax_core','CREATE') had_create,
  m.admin_option,m.inherit_option,m.set_option
 FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_payroll_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 EXECUTE 'GRANT timeax_payroll_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 IF NOT (SELECT had_create FROM pg_temp.payroll_month_lease) THEN
  EXECUTE 'GRANT CREATE ON SCHEMA timeax_core TO timeax_payroll_owner';
 END IF;
 EXECUTE 'CREATE VIEW timeax_core.payroll_delivery_sources AS '||pg_get_viewdef('timeax_core.payroll_sources'::regclass,false);
END $lease$;
ALTER VIEW timeax_core.payroll_delivery_sources OWNER TO timeax_payroll_owner;
REVOKE ALL ON timeax_core.payroll_delivery_sources FROM PUBLIC,anon,authenticated,service_role,timeax_payroll_login;
ALTER TABLE timeax_core.payroll_drafts ADD COLUMN prior_monthly_calculation jsonb;

CREATE OR REPLACE VIEW timeax_core.payroll_sources AS
 WITH delivery AS (
  SELECT b.agency_id,b.member_id,b.source_id AS delivery_id,b.payload,
   r.value AS row_value,(r.value#>>'{data,localDate}')::date AS work_day,
   date_trunc('month',(r.value#>>'{data,localDate}')::timestamp)::date AS month
  FROM timeax_core.payroll_delivery_sources b
  CROSS JOIN LATERAL jsonb_array_elements(b.payload->'rows') r(value)
  WHERE b.kind='factory'
 ), unique_row AS (
  SELECT DISTINCT ON (agency_id,member_id,month,row_value->>'id')
   agency_id,member_id,month,work_day,row_value,payload,delivery_id
  FROM delivery
  ORDER BY agency_id,member_id,month,row_value->>'id',(row_value->>'revision')::int DESC,delivery_id
 ), sources AS (
  SELECT agency_id,member_id,month,array_agg(DISTINCT delivery_id ORDER BY delivery_id) receipt_ids
  FROM delivery GROUP BY agency_id,member_id,month
 ), monthly AS (
  SELECT u.agency_id,u.member_id,u.month,
   md5('timeax/factory-month/'||u.agency_id||'/'||to_char(u.month,'YYYY-MM'))::uuid source_id,
   min(u.payload->>'siteId') site_id,string_agg(DISTINCT u.payload->>'siteName',' / ' ORDER BY u.payload->>'siteName') site_name,
   max(u.payload->>'agencyName') agency_name,
   jsonb_agg(u.payload->'workerLabel' ORDER BY u.work_day DESC,u.delivery_id)->0 worker_label,
   sum((u.row_value#>>'{data,paidMinutes}')::int) minutes,
   jsonb_agg(u.row_value ORDER BY u.work_day,u.row_value#>>'{data,startAt}',u.row_value->>'id') AS rows
  FROM unique_row u GROUP BY u.agency_id,u.member_id,u.month
 )
 SELECT b.kind,b.source_id,b.agency_id,b.member_id,b.payload FROM timeax_core.payroll_delivery_sources b WHERE b.kind<>'factory'
 UNION ALL
 SELECT 'factory'::text,m.source_id,m.agency_id,m.member_id,
  jsonb_build_object('kind','factory','factoryMonthly',true,'receiptIds',s.receipt_ids,
   'sourceId',m.source_id,'agencyId',m.agency_id,'workerKey',m.member_id,
   'siteId',m.site_id,'siteName',m.site_name,'agencyName',m.agency_name,'workerLabel',m.worker_label,
   'workerName',COALESCE(m.worker_label->>'name',''),'dateFrom',m.month,'dateTo',(m.month+interval '1 month - 1 day')::date,
   'timeZone','Europe/Warsaw','rows',m.rows,'paidMinutes',m.minutes)
 FROM monthly m JOIN sources s USING(agency_id,member_id,month);

-- Refresh a monthly draft only when explicitly prepared again. Old issued documents never change.
CREATE OR REPLACE FUNCTION timeax_core.payroll_make_drafts(p_kind text,p_source uuid,p_member uuid DEFAULT NULL::uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $make$
BEGIN
 INSERT INTO timeax_core.payroll_drafts AS d(agency_id,member_id,kind,source_id,source,source_sha256,rate_snapshot)
 SELECT s.agency_id,s.member_id,s.kind,s.source_id,s.payload,encode(sha256(convert_to(s.payload::text,'UTF8')),'hex'),
  timeax_core.payroll_rate_snapshot(s.agency_id,s.member_id,s.payload)
 FROM timeax_core.payroll_sources s
 WHERE s.kind=p_kind AND s.source_id=p_source AND (p_member IS NULL OR s.member_id=p_member)
 ON CONFLICT(kind,source_id,member_id) DO UPDATE
 SET source=EXCLUDED.source,source_sha256=EXCLUDED.source_sha256,rate_snapshot=EXCLUDED.rate_snapshot,
     prior_monthly_calculation=COALESCE(d.calculation,d.prior_monthly_calculation),calculation=NULL,revision=d.revision+1
 WHERE d.kind='factory' AND EXCLUDED.source->'factoryMonthly'='true'::jsonb
  AND d.source_sha256 IS DISTINCT FROM EXCLUDED.source_sha256 AND d.agency_id=EXCLUDED.agency_id
  AND d.assignee_id IS NULL AND NOT EXISTS(SELECT 1 FROM timeax_core.payroll_publications p WHERE p.id=d.id);
END $make$;

-- Optional auto-draft creates missing monthly drafts without refreshing an edited one.
CREATE OR REPLACE FUNCTION timeax_core.factory_receipt_auto_draft_after_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $auto$
BEGIN
 BEGIN
  PERFORM 1 FROM timeax_core.payroll_settings WHERE agency_id=NEW.agency_id AND enabled AND auto_draft FOR SHARE;
  IF FOUND THEN
   INSERT INTO timeax_core.payroll_drafts(agency_id,member_id,kind,source_id,source,source_sha256,rate_snapshot)
   SELECT s.agency_id,s.member_id,s.kind,s.source_id,s.payload,encode(sha256(convert_to(s.payload::text,'UTF8')),'hex'),
    timeax_core.payroll_rate_snapshot(s.agency_id,s.member_id,s.payload)
   FROM timeax_core.payroll_sources s WHERE s.agency_id=NEW.agency_id AND s.kind='factory'
     AND s.payload->'receiptIds' ? NEW.receipt_id::text
   ON CONFLICT(kind,source_id,member_id) DO NOTHING;
  END IF;
 EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'Timeax automatic factory payroll draft unavailable after approval (SQLSTATE %)',SQLSTATE;
 END;
 RETURN NEW;
END $auto$;

-- Serialization prevents approving/sending a delivery at the same time as issuing a stale payslip.
CREATE FUNCTION timeax_core.factory_monthly_receipt_lock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $lock$
BEGIN
 IF TG_OP='INSERT' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-monthly-payroll/'||NEW.agency_id,0));
 ELSIF OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-monthly-payroll/'||NEW.agency_id,0));
 END IF;
 RETURN NEW;
END $lock$;
REVOKE ALL ON FUNCTION timeax_core.factory_monthly_receipt_lock() FROM PUBLIC,anon,authenticated,service_role,timeax_payroll_login,timeax_factory_timecards_login;
CREATE TRIGGER aa_factory_monthly_receipt_lock BEFORE INSERT ON timeax_core.received_factory_timecards
 FOR EACH ROW EXECUTE FUNCTION timeax_core.factory_monthly_receipt_lock();
CREATE TRIGGER aa_factory_monthly_approval_lock BEFORE UPDATE OF approved_at ON timeax_core.factory_receipt_agency_approvals
 FOR EACH ROW EXECUTE FUNCTION timeax_core.factory_monthly_receipt_lock();

CREATE FUNCTION timeax_core.guard_factory_monthly_publication() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $guard$
DECLARE d jsonb:=NEW.document->'source';new_org uuid;new_member uuid; first_day date;last_day date;
BEGIN
 IF d->>'kind' IS DISTINCT FROM 'factory' THEN RETURN NEW;END IF;
 IF d->'factoryMonthly' IS DISTINCT FROM 'true'::jsonb THEN
  RAISE EXCEPTION 'Use the monthly factory payroll source' USING ERRCODE='23505';END IF;
 new_org=(d->>'agencyId')::uuid;new_member=(d->>'workerKey')::uuid;
 first_day=(d->>'dateFrom')::date;last_day=(d->>'dateTo')::date;
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-monthly-payroll/'||new_org,0));
 IF NOT EXISTS(SELECT 1 FROM timeax_core.payroll_sources s
   WHERE s.kind='factory' AND s.agency_id=new_org AND s.member_id=new_member AND s.source_id=(d->>'sourceId')::uuid AND s.payload=d) THEN
  RAISE EXCEPTION 'Monthly factory hours changed' USING ERRCODE='23505';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(d->'rows') r WHERE (r#>>'{data,endAt}')::timestamptz>clock_timestamp()) OR EXISTS(
   SELECT 1 FROM timeax_core.factory_timecard_shifts s
   WHERE s.agency_id=new_org AND s.membership_id=new_member AND s.local_date BETWEEN first_day AND last_day
    AND s.cancelled_at IS NULL AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)
 ) OR EXISTS(
   SELECT 1 FROM timeax_core.received_factory_timecards r
   JOIN timeax_core.factory_receipt_agency_approvals a ON a.receipt_id=r.id AND a.agency_id=r.agency_id
   WHERE r.agency_id=new_org AND a.approved_at IS NULL AND r.date_from<=last_day AND r.date_to>=first_day
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(r.snapshot->'rows') j WHERE j->>'membershipId'=new_member::text
      AND (j#>>'{data,localDate}')::date BETWEEN first_day AND last_day)
 ) THEN RAISE EXCEPTION 'Monthly factory timesheet not ready' USING ERRCODE='23505';END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.payroll_publications p JOIN timeax_core.payroll_drafts q ON q.id=p.id
   WHERE q.kind='factory' AND q.agency_id=new_org AND q.member_id=new_member
    AND (q.source->>'dateFrom')::date<=last_day AND (q.source->>'dateTo')::date>=first_day)
  THEN RAISE EXCEPTION 'Factory payroll already issued for this month; correction required' USING ERRCODE='23505';END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION timeax_core.guard_factory_monthly_publication() FROM PUBLIC,anon,authenticated,service_role,timeax_payroll_login,timeax_factory_timecards_login;
CREATE TRIGGER aa_guard_factory_monthly_publication BEFORE INSERT ON timeax_core.payroll_publications
 FOR EACH ROW EXECUTE FUNCTION timeax_core.guard_factory_monthly_publication();

DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO prior FROM pg_temp.payroll_month_lease;
 IF NOT prior.had_create THEN EXECUTE 'REVOKE CREATE ON SCHEMA timeax_core FROM timeax_payroll_owner';END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_payroll_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_payroll_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $restore$;
COMMIT;
