-- Worker shift history successor. Apply worker-shift-history-page.sql and factory-receipt-history-page.sql before this migration.
BEGIN;
SET LOCAL search_path TO pg_catalog, pg_temp;
SET LOCAL lock_timeout TO '5s';

CREATE TEMP TABLE receipt_page_role_lease ON COMMIT DROP AS
 SELECT m.admin_option,m.inherit_option,m.set_option FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Expected Timeax migration operator'; END IF;
 EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
END
$lease$;

DO $migration$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_timecards_owner'
 OR to_regprocedure('timeax_core.read_worker_shift_page(text,text,uuid,uuid,jsonb)') IS NULL
 OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'3ab06d9fac7358ce9cd1c3abb75272fd55014a9ff52d510567a58be113a5cfda'
 THEN RAISE EXCEPTION 'Unexpected factory history contract or missing worker helper';END IF;
 d:=replace(d,$from$ IF p_action='receipt-history' THEN$from$,$to$ IF p_action='worker-shift-page' THEN
  IF mem.role<>'worker' THEN RAISE EXCEPTION 'Worker history unavailable' USING ERRCODE='42501'; END IF;
  RETURN timeax_core.read_worker_shift_page(p_issuer,p_subject,org,mem.id,p_input);
 END IF;

 IF p_action='receipt-history' THEN$to$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'e42dda16f6ab043fbb3a9ca70c703ed5875a85a52565878465c5fca19dee2e99'
 THEN RAISE EXCEPTION 'Unexpected worker history RPC definition';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'e42dda16f6ab043fbb3a9ca70c703ed5875a85a52565878465c5fca19dee2e99'
 THEN RAISE EXCEPTION 'Unexpected worker history RPC fingerprint';END IF;
END
$migration$;

DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO prior FROM pg_temp.receipt_page_role_lease;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   CASE WHEN prior.admin_option THEN 'TRUE' ELSE 'FALSE' END,CASE WHEN prior.inherit_option THEN 'TRUE' ELSE 'FALSE' END,CASE WHEN prior.set_option THEN 'TRUE' ELSE 'FALSE' END);
 END IF;
END
$restore$;
COMMIT;
