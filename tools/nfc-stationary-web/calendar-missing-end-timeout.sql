-- Close unattended NFC starts without fabricating a clock-out or paid shift.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF current_user<>'postgres'
 OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure))<>'timeax_nfc_calendar_owner'
 OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'1c867ea9bb22fc0dc80955d99f5a1690bdedceec6930d1646f5dd21453ce9a7c'
 OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9'
 THEN RAISE EXCEPTION 'Unexpected reviewed NFC calendar baseline'; END IF;
END
$guard$;
CREATE TABLE timeax_core.nfc_missing_ends(
 open_id uuid PRIMARY KEY,
 membership_id uuid NOT NULL REFERENCES timeax_core.memberships(id) ON DELETE CASCADE,
 card_id uuid NOT NULL,
 worksite_id uuid NOT NULL,
 started_at timestamptz NOT NULL,
 scan_observed_at timestamptz,
 closed_at timestamptz NOT NULL,
 CONSTRAINT timeout_is_not_a_clock_out CHECK (closed_at=started_at+interval '24 hours')
);
CREATE INDEX nfc_missing_ends_by_worker ON timeax_core.nfc_missing_ends(membership_id,started_at DESC);
CREATE INDEX nfc_open_deadline ON timeax_core.nfc_calendar_open(start_at,id);
ALTER TABLE timeax_core.nfc_missing_ends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE timeax_core.nfc_missing_ends FROM PUBLIC,anon,authenticated,service_role,timeax_timecards_login,timeax_nfc_calendar_login;

CREATE FUNCTION timeax_core.nfc_clock_expired_24h(p_started timestamptz,p_now timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog,pg_temp AS $f$
 SELECT p_now>=p_started+interval '24 hours'
$f$;
REVOKE ALL ON FUNCTION timeax_core.nfc_clock_expired_24h(timestamptz,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.nfc_clock_expired_24h(timestamptz,timestamptz) TO timeax_nfc_calendar_owner;

-- Internal only. The bounded maintenance run and an authenticated fresh tap
-- use the same archival operation. Row locks arbitrate with verified clock-out.
CREATE FUNCTION timeax_core.nfc_archive_expired_open(p_member uuid,p_limit int)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
 WITH cutoff AS MATERIALIZED (SELECT clock_timestamp()-interval '24 hours' AS deadline),
 due AS MATERIALIZED (
  SELECT x.id FROM timeax_core.nfc_calendar_open x
  WHERE (p_member IS NULL OR x.membership_id=p_member)
   AND x.start_at<=(SELECT deadline FROM cutoff)
  ORDER BY x.start_at,x.id LIMIT LEAST(200,GREATEST(0,COALESCE(p_limit,0))) FOR UPDATE OF x SKIP LOCKED
 ), archived AS (
  INSERT INTO timeax_core.nfc_missing_ends(open_id,membership_id,card_id,worksite_id,started_at,scan_observed_at,closed_at)
   SELECT x.id,x.membership_id,x.card_id,c.worksite_id,x.start_at,x.scan_observed_at,x.start_at+interval '24 hours'
   FROM due JOIN timeax_core.nfc_calendar_open x ON x.id=due.id
   JOIN timeax_core.nfc_calendar_cards c ON c.id=x.card_id
   RETURNING open_id
 ), cleared AS (
  DELETE FROM timeax_core.nfc_calendar_open x USING archived q WHERE x.id=q.open_id RETURNING 1
 )
 SELECT count(*)::int FROM cleared
$f$;
REVOKE ALL ON FUNCTION timeax_core.nfc_archive_expired_open(uuid,int)
 FROM PUBLIC,anon,authenticated,service_role,timeax_timecards_login,timeax_nfc_calendar_login;
GRANT EXECUTE ON FUNCTION timeax_core.nfc_archive_expired_open(uuid,int) TO timeax_nfc_calendar_owner;

CREATE TEMP TABLE nfc_expiry_lease ON COMMIT DROP AS
 SELECT has_schema_privilege(r.rolname,'timeax_api','CREATE') AS had_create,
  m.admin_option,m.inherit_option,m.set_option
 FROM pg_roles r LEFT JOIN pg_auth_members m
 ON m.roleid=r.oid AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole
 WHERE r.rolname='timeax_nfc_calendar_owner';
GRANT timeax_nfc_calendar_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner;
SET LOCAL ROLE timeax_nfc_calendar_owner;
DO $patch$
DECLARE
 fn constant regprocedure:='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 old constant text:=$a$ IF FOUND AND running.card_id<>card.id THEN RETURN NULL; END IF;$a$;
 fresh constant text:=$b$ IF FOUND AND timeax_core.nfc_clock_expired_24h(running.start_at,at_time) THEN
  -- The worker lock and the open row are already locked. Store the verified
  -- start as a missing-end record, not as paid or clocked-out time.
  IF timeax_core.nfc_archive_expired_open(member_id,1)=1 THEN running:=NULL; END IF;
 END IF;
 IF running.id IS NOT NULL AND running.card_id<>card.id THEN RETURN NULL; END IF;$b$;
BEGIN
 IF cardinality(string_to_array(def,old))<>2 THEN RAISE EXCEPTION 'Unexpected NFC clock anchor'; END IF;
 def:=replace(def,old,fresh);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'81f2a81d7a6f3e44542489350c419c5f92e2409891c4ce9a94666c56498005c6' THEN RAISE EXCEPTION 'Unexpected NFC clock projection'; END IF;
 EXECUTE def;
END
$patch$;
RESET ROLE;
DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO STRICT prior FROM pg_temp.nfc_expiry_lease;
 IF NOT prior.had_create THEN
  REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner;
 END IF;
 IF prior.admin_option IS NULL THEN
  REVOKE timeax_nfc_calendar_owner FROM postgres GRANTED BY postgres;
 ELSE
  EXECUTE format('GRANT timeax_nfc_calendar_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END
$restore$;
COMMIT;
