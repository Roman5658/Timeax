-- Factory receipt approval and payroll eligibility must start in the same commit.
-- Apply before deploying the agency approval RPC. No existing receipt is backfilled.
BEGIN;
SET LOCAL search_path TO pg_catalog, pg_temp;
SET LOCAL lock_timeout TO '5s';

-- Serialize the cutover with receipt writes before taking the payroll view lock.
LOCK TABLE timeax_core.received_factory_timecards IN SHARE ROW EXCLUSIVE MODE;

DO $check$
DECLARE
 v constant regclass := 'timeax_core.payroll_sources'::regclass;
BEGIN
 IF current_user<>'postgres'
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=v AND relkind='v' AND relowner='timeax_payroll_owner'::regrole AND reloptions IS NULL)
 OR encode(sha256(convert_to(pg_get_viewdef(v,false),'UTF8')),'hex')<>'ebb2e511558563b42f6bb4e37485a5c74b5e1cf5fefb7e86d92228c9576c427f'
 OR md5(pg_get_functiondef('timeax_core.payroll_make_drafts(text,uuid,uuid)'::regprocedure))<>'00c6a4c1751c450b06de85e4a8f1e1f7'
 OR md5(pg_get_functiondef('timeax_core.payroll_on_archive()'::regprocedure))<>'d6fce8f39f56ed38e1780456e4c34afc'
 OR NOT EXISTS(
  SELECT 1 FROM pg_trigger t WHERE t.tgrelid='timeax_core.received_factory_timecards'::regclass
   AND t.tgname='payroll_draft_factory' AND t.tgenabled IN ('O','A')
   AND md5(pg_get_triggerdef(t.oid))='39d066b5af267b3e347f3f171739f750'
 )
 THEN RAISE EXCEPTION 'Unexpected Timeax payroll source contract; re-review this migration'; END IF;
END
$check$;

CREATE TABLE timeax_core.factory_receipt_agency_approvals(
 receipt_id uuid PRIMARY KEY REFERENCES timeax_core.received_factory_timecards(id) ON DELETE CASCADE,
 agency_id uuid NOT NULL,
 approved_at timestamptz,
 approved_by uuid,
 CHECK ((approved_at IS NULL) = (approved_by IS NULL))
);
ALTER TABLE timeax_core.factory_receipt_agency_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.factory_receipt_agency_approvals
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_payroll_login,timeax_account_owner;
GRANT SELECT ON timeax_core.factory_receipt_agency_approvals TO timeax_factory_timecards_owner,timeax_payroll_owner;
GRANT UPDATE(approved_at,approved_by) ON timeax_core.factory_receipt_agency_approvals TO timeax_factory_timecards_owner;
CREATE POLICY factory_receipt_approval_read ON timeax_core.factory_receipt_agency_approvals FOR SELECT
 TO timeax_factory_timecards_owner,timeax_payroll_owner USING(true);
CREATE POLICY factory_receipt_approve_once ON timeax_core.factory_receipt_agency_approvals FOR UPDATE
 TO timeax_factory_timecards_owner USING(approved_at IS NULL AND approved_by IS NULL)
 WITH CHECK(approved_at IS NOT NULL AND approved_by IS NOT NULL);

CREATE FUNCTION timeax_core.factory_receipt_require_agency_approval() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog, pg_temp AS $body$
BEGIN
 INSERT INTO timeax_core.factory_receipt_agency_approvals(receipt_id,agency_id) VALUES(NEW.id,NEW.agency_id);
 RETURN NEW;
END
$body$;
REVOKE ALL ON FUNCTION timeax_core.factory_receipt_require_agency_approval()
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_payroll_login,timeax_factory_timecards_owner;
-- Same-event row triggers run alphabetically; initialize before payroll_draft_factory.
CREATE TRIGGER aa_factory_agency_approval AFTER INSERT ON timeax_core.received_factory_timecards
 FOR EACH ROW EXECUTE FUNCTION timeax_core.factory_receipt_require_agency_approval();

-- Temporarily allow the migration operator to replace the payroll-owned view
-- and install a private, payroll-owned trigger hook. Restore prior role/DDL privileges.
CREATE TEMP TABLE payroll_agency_approval_lease ON COMMIT DROP AS
 SELECT has_schema_privilege('timeax_payroll_owner','timeax_core','CREATE') AS had_create,
  m.admin_option,m.inherit_option,m.set_option
 FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_payroll_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 EXECUTE 'GRANT timeax_payroll_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 IF NOT (SELECT had_create FROM pg_temp.payroll_agency_approval_lease) THEN
  EXECUTE 'GRANT CREATE ON SCHEMA timeax_core TO timeax_payroll_owner';
 END IF;
END
$lease$;

DO $view$
DECLARE
 old_def text:=pg_get_viewdef('timeax_core.payroll_sources'::regclass,false);
 needle constant text:=$from$WHERE ((received_factory_timecards.snapshot ->> 'status'::text) = 'received'::text)$from$;
 replacement constant text:=$to$WHERE ((received_factory_timecards.snapshot ->> 'status'::text) = 'received'::text)
  AND NOT EXISTS (
   SELECT 1 FROM timeax_core.factory_receipt_agency_approvals a
   WHERE a.receipt_id=received_factory_timecards.id
    AND (a.agency_id IS DISTINCT FROM received_factory_timecards.agency_id OR a.approved_at IS NULL OR a.approved_by IS NULL)
  )$to$;
BEGIN
 IF length(old_def)-length(replace(old_def,needle,''))<>length(needle) THEN
  RAISE EXCEPTION 'Unexpected factory payroll arm; no changes made';
 END IF;
 EXECUTE 'CREATE OR REPLACE VIEW timeax_core.payroll_sources AS '||replace(old_def,needle,replacement);
END
$view$;

CREATE FUNCTION timeax_core.factory_receipt_auto_draft_after_approval() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog, pg_temp AS $body$
BEGIN
 -- Automatic drafts are optional; confirmation must remain valid if payroll is unavailable.
 BEGIN
  PERFORM 1 FROM timeax_core.payroll_settings WHERE agency_id=NEW.agency_id AND enabled AND auto_draft FOR SHARE;
  IF FOUND THEN PERFORM timeax_core.payroll_make_drafts('factory',NEW.receipt_id,NULL); END IF;
 EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'Timeax automatic factory payroll draft unavailable after approval (SQLSTATE %)',SQLSTATE;
 END;
 RETURN NEW;
END
$body$;
ALTER FUNCTION timeax_core.factory_receipt_auto_draft_after_approval() OWNER TO timeax_payroll_owner;
REVOKE ALL ON FUNCTION timeax_core.factory_receipt_auto_draft_after_approval()
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_payroll_login,timeax_factory_timecards_owner;
CREATE TRIGGER factory_receipt_auto_draft_after_approval AFTER UPDATE OF approved_at
 ON timeax_core.factory_receipt_agency_approvals FOR EACH ROW
 WHEN (OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL)
 EXECUTE FUNCTION timeax_core.factory_receipt_auto_draft_after_approval();

DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO prior FROM pg_temp.payroll_agency_approval_lease;
 IF NOT prior.had_create THEN
  EXECUTE 'REVOKE CREATE ON SCHEMA timeax_core FROM timeax_payroll_owner';
 END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_payroll_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_payroll_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option,prior.inherit_option,prior.set_option);
 END IF;
END
$restore$;
COMMIT;
