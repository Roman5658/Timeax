-- Give an authenticated worker a clear reason when their NFC start overlaps
-- an existing recorded shift. The guard, authorization and locks are unchanged.
-- No shift, pairing or offer data is changed by this migration.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $preflight$
BEGIN
 IF current_user<>'postgres'
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')
   <> '30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9'
 THEN RAISE EXCEPTION 'Missing reviewed NFC bridge'; END IF;
END
$preflight$;

CREATE TEMP TABLE nfc_overlap_runtime_lease ON COMMIT DROP AS
 SELECT has_schema_privilege(r.rolname,'timeax_api','CREATE') AS had_create,
    m.admin_option,m.inherit_option,m.set_option
 FROM pg_roles r LEFT JOIN pg_auth_members m
 ON m.roleid=r.oid AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole
 WHERE r.rolname='timeax_nfc_calendar_owner';
GRANT timeax_nfc_calendar_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner;

SET LOCAL ROLE timeax_nfc_calendar_owner;
DO $alter$
DECLARE
 fn constant regprocedure:='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 old_guard constant text:=$old$ IF next_action='start' THEN
  IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts s WHERE s.membership_id=member_id AND s.cancelled_at IS NULL
      AND s.start_at<=started AND s.end_at>started)
   OR EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s WHERE s.membership_id=member_id
      AND s.start_at<=started AND s.end_at>started) THEN RETURN NULL; END IF;
  INSERT INTO timeax_core.nfc_calendar_open$old$;
 new_guard constant text:=$new$ IF next_action='start' THEN
  IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts s WHERE s.membership_id=member_id AND s.cancelled_at IS NULL
      AND s.start_at<=started AND s.end_at>started)
   OR EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s WHERE s.membership_id=member_id
      AND s.start_at<=started AND s.end_at>started) THEN RETURN jsonb_build_object('state','shift-already-recorded'); END IF;
  INSERT INTO timeax_core.nfc_calendar_open$new$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>current_user
   OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'2b628ebae1a6e305fc168b6a73b03e0f5c7285f60cddf60e21504e1688fae8dc'
   OR cardinality(string_to_array(def,old_guard))<>2
 THEN RAISE EXCEPTION 'Unexpected reviewed nfc_calendar definition'; END IF;
 EXECUTE replace(def,old_guard,new_guard);
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'0cb9bff8158ec00a1d64e93039ab7267281e2c0265325e490287a203472b15b6'
 THEN RAISE EXCEPTION 'Unexpected updated nfc_calendar definition'; END IF;
END
$alter$;
RESET ROLE;

DO $lease$
DECLARE old record;
BEGIN
 SELECT * INTO STRICT old FROM pg_temp.nfc_overlap_runtime_lease;
 IF NOT old.had_create THEN
  EXECUTE 'REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner';
 END IF;
 IF old.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_nfc_calendar_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_nfc_calendar_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
    old.admin_option::text,old.inherit_option::text,old.set_option::text);
 END IF;
END
$lease$;
COMMIT;
