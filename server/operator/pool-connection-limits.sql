-- Raise per-role CONNECTION LIMITs to match the scoped-pg pool ceilings
-- (server/lib/scoped-pg.mjs) with room for an overlapping Render deploy:
-- pool 4 lanes need old(4) + new(4) + spare, pool 2 lanes old(2) + new(2)
-- + spare. Apply BEFORE deploying the larger pools. Until this runs, the
-- existing caps (workspace 2, team 3, others as created) still win and
-- excess concurrency fails closed with 53300 instead of queueing.
-- Roles that do not exist in this database are skipped, so the file is
-- safe to re-run. This changes no grants, policies or function bodies.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='40s';
DO $limits$
DECLARE
 entry record;
BEGIN
 FOR entry IN
  SELECT * FROM (VALUES
   ('timeax_workspace_read_login',10),
   ('timeax_team_login',10),
   ('timeax_payroll_login',6),
   ('timeax_factory_registration_login',6),
   ('timeax_account_login',6),
   ('timeax_worker_enrollment_login',6),
   ('timeax_timecards_login',6),
   ('timeax_factory_timecards_login',6),
   ('timeax_member_names_login',6),
   ('timeax_worker_terms_login',6),
   ('timeax_agency_profile_login',6),
   ('timeax_pay_notice_login',6),
   ('timeax_pay_estimate_login',6),
   ('timeax_inbox_login',6),
   ('timeax_web_push_login',6),
   ('timeax_web_session_login',10),
   ('timeax_device_session_login',10)
  ) AS v(role_name,connection_limit)
 LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=entry.role_name) THEN
   EXECUTE format('ALTER ROLE %I CONNECTION LIMIT %s',entry.role_name,entry.connection_limit);
  END IF;
 END LOOP;
END
$limits$;
COMMIT;
