-- Requires the direct factory staff ledger. No existing card or worker row is
-- altered. The fingerprint-pinned shared bridge itself is not replaced.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $pre$
BEGIN
 IF current_user<>'postgres'
  OR to_regclass('timeax_core.factory_own_staff_shifts') IS NULL
  OR to_regclass('timeax_core.factory_own_staff_payslips') IS NULL
  OR to_regprocedure('timeax_core.factory_own_staff_assigned(uuid,uuid,uuid,timestamptz,timestamptz)') IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_proc p
   WHERE p.oid=to_regprocedure('timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)')
    AND p.proowner='postgres'::regrole AND p.prosecdef)
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')
   <> '30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9'
 THEN RAISE EXCEPTION 'Missing reviewed direct-factory NFC dependencies'; END IF;
END
$pre$;

CREATE TABLE timeax_core.factory_own_staff_nfc_sites (
 factory_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 worksite_id uuid NOT NULL REFERENCES timeax_core.worksites(id) ON DELETE CASCADE,
 enabled boolean NOT NULL,
 PRIMARY KEY(factory_id,worksite_id)
);
ALTER TABLE timeax_core.factory_own_staff_nfc_sites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.factory_own_staff_nfc_sites FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE(enabled) ON timeax_core.factory_own_staff_nfc_sites TO timeax_stationary_registry_owner;
CREATE POLICY own_nfc_registry_select ON timeax_core.factory_own_staff_nfc_sites FOR SELECT TO timeax_stationary_registry_owner USING(true);
CREATE POLICY own_nfc_registry_enable ON timeax_core.factory_own_staff_nfc_sites FOR INSERT TO timeax_stationary_registry_owner
 WITH CHECK (enabled);
CREATE POLICY own_nfc_registry_toggle ON timeax_core.factory_own_staff_nfc_sites FOR UPDATE TO timeax_stationary_registry_owner
 USING(true) WITH CHECK(true);
GRANT SELECT ON timeax_core.factory_own_staff_nfc_sites TO timeax_nfc_calendar_owner;
CREATE POLICY own_nfc_calendar_select ON timeax_core.factory_own_staff_nfc_sites FOR SELECT TO timeax_nfc_calendar_owner USING(enabled);

-- Worker self-entry policy can consume this private preference while
-- holding factory-own-staff/<org>; admin and foreman edits are independent.
CREATE FUNCTION timeax_core.factory_own_staff_nfc_manual_off(p_factory uuid,p_site uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $fn$
 SELECT EXISTS(
  SELECT 1 FROM timeax_core.factory_own_staff_nfc_sites p
  JOIN timeax_core.organizations o ON o.id=p.factory_id AND o.kind='factory' AND o.state='active'
  JOIN timeax_core.worksites s ON s.id=p.worksite_id AND s.owner_organization_id=p.factory_id AND s.active
  WHERE p.factory_id=p_factory AND p.worksite_id=p_site AND p.enabled
 )
$fn$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_nfc_manual_off(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.factory_own_staff_nfc_manual_off(uuid,uuid) TO postgres;

-- Private helper for the own-staff month approval/finalization path only.
-- Caller holds the same factory lock; callers cannot inspect another tenant from HTTP.
CREATE FUNCTION timeax_core.factory_own_staff_nfc_has_open(p_factory uuid,p_worker uuid,p_month date)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $fn$
 SELECT EXISTS(
  SELECT 1 FROM timeax_core.nfc_calendar_open n
  JOIN timeax_core.nfc_calendar_cards c ON c.id=n.card_id AND c.organization_id=p_factory
  JOIN timeax_core.worksites s ON s.id=c.worksite_id AND s.owner_organization_id=p_factory
  JOIN timeax_core.organizations f ON f.id=p_factory AND f.kind='factory'
  JOIN timeax_core.memberships m ON m.id=n.membership_id AND m.organization_id=p_factory AND m.role='worker'
  WHERE (p_worker IS NULL OR n.membership_id=p_worker) AND p_month IS NOT NULL
   AND p_month IN (date_trunc('month',n.start_at AT TIME ZONE 'Europe/Warsaw')::date,
    date_trunc('month',(n.start_at+interval '24 hours') AT TIME ZONE 'Europe/Warsaw')::date)
 )
$fn$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_nfc_has_open(uuid,uuid,date) FROM PUBLIC,anon,authenticated,service_role;
-- Exact DEFINER of the own staff ledger. Do not grant the general factory lane.
GRANT EXECUTE ON FUNCTION timeax_core.factory_own_staff_nfc_has_open(uuid,uuid,date) TO postgres;


-- The own staff ledger consults this under the factory advisory lock before
-- saving a manual interval; an earlier non-overlapping interval still works.
CREATE FUNCTION timeax_core.factory_own_staff_nfc_has_conflict(p_factory uuid,p_member uuid,p_start timestamptz,p_end timestamptz)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $fn$
 SELECT p_start<p_end AND EXISTS(
  SELECT 1 FROM timeax_core.nfc_calendar_open n
  JOIN timeax_core.nfc_calendar_cards c ON c.id=n.card_id AND c.organization_id=p_factory
  JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.owner_organization_id=p_factory
  JOIN timeax_core.organizations f ON f.id=c.organization_id AND f.kind='factory'
  JOIN timeax_core.memberships m ON m.id=n.membership_id AND m.organization_id=p_factory AND m.role='worker'
  WHERE n.membership_id=p_member AND date_trunc('minute',n.start_at)<p_end
 )
$fn$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_nfc_has_conflict(uuid,uuid,timestamptz,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.factory_own_staff_nfc_has_conflict(uuid,uuid,timestamptz,timestamptz) TO postgres;

-- The existing factory-registration handler changes state on revocation.
-- NFC already locks the exact staff grant FOR SHARE before creating an open
-- clock, so the UPDATE and this check, on the same row, serialize with start.
CREATE FUNCTION timeax_core.factory_own_staff_nfc_guard_grant()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $fn$
BEGIN
 IF EXISTS(
  SELECT 1 FROM timeax_core.nfc_calendar_open n
  JOIN timeax_core.nfc_calendar_cards c ON c.id=n.card_id AND c.organization_id=OLD.organization_id AND c.worksite_id=OLD.worksite_id
  JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.owner_organization_id=c.organization_id
  JOIN timeax_core.organizations f ON f.id=c.organization_id AND f.kind='factory'
  JOIN timeax_core.memberships m ON m.id=n.membership_id AND m.organization_id=c.organization_id AND m.role='worker'
  WHERE n.membership_id=OLD.membership_id
 ) THEN
  RAISE EXCEPTION 'Close the own-factory NFC shift before removing this worker' USING ERRCODE='23505';
 END IF;
 RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_nfc_guard_grant() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER factory_own_nfc_guard_grant BEFORE UPDATE OF state,valid_until ON timeax_core.worksite_membership_grants
 FOR EACH ROW WHEN(OLD.state='active' AND (NEW.state IS DISTINCT FROM OLD.state
   OR (NEW.valid_until IS NOT NULL AND (OLD.valid_until IS NULL OR NEW.valid_until<OLD.valid_until))))
 EXECUTE FUNCTION timeax_core.factory_own_staff_nfc_guard_grant();

-- Scope and month guard; caller holds factory-own-staff/<org> so manual shifts,
-- NFC start/end and closing an issued month cannot pass each other.
CREATE FUNCTION timeax_core.factory_own_staff_nfc_admit(p_factory uuid,p_site uuid,p_worker uuid,p_start timestamptz,p_end timestamptz)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $fn$
BEGIN
 IF session_user NOT IN ('timeax_nfc_calendar_login','timeax_timecards_login')
  OR p_factory IS NULL OR p_site IS NULL OR p_worker IS NULL OR p_start IS NULL
  OR NOT isfinite(p_start) OR (p_end IS NOT NULL AND (NOT isfinite(p_end) OR p_end<p_start))
  OR NOT EXISTS(SELECT 1 FROM timeax_core.organizations f WHERE f.id=p_factory AND f.kind='factory' AND f.state='active')
  OR NOT COALESCE(timeax_core.factory_own_staff_assigned(p_factory,p_worker,p_site,p_start,COALESCE(p_end,p_start)),false)
 THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_payslips p WHERE p.factory_id=p_factory AND p.member_id=p_worker
    AND p.issued_at IS NOT NULL AND p.month IN (
      date_trunc('month',p_start AT TIME ZONE 'Europe/Warsaw')::date,
      date_trunc('month',COALESCE(p_end,p_start) AT TIME ZONE 'Europe/Warsaw')::date))
 THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_shifts s WHERE s.factory_id=p_factory AND s.member_id=p_worker
   AND s.status<>'cancelled' AND s.ended_at>p_start
   AND ((p_end IS NULL AND s.started_at<=p_start) OR (p_end IS NOT NULL AND s.started_at<p_end)))
 THEN RETURN 'overlap'; END IF;
 RETURN 'allowed';
END
$fn$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_nfc_admit(uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.factory_own_staff_nfc_admit(uuid,uuid,uuid,timestamptz,timestamptz) TO timeax_nfc_calendar_owner;

-- Never accept time or verification from the browser. The already-consumed
-- reservation, current open row and card are checked again with exact scope.
-- The immutable open-row id doubles as the completion id for idempotence.
CREATE FUNCTION timeax_core.factory_own_staff_nfc_finish(p_factory uuid,p_site uuid,p_member uuid,p_open uuid,p_digest text,p_finished timestamptz)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $fn$
DECLARE raw_start timestamptz; raw_end timestamptz; started timestamptz; finishes timestamptz;
 workday date; minutes int; proof jsonb; shift_data jsonb; completed uuid;
BEGIN
 IF session_user NOT IN ('timeax_nfc_calendar_login','timeax_timecards_login')
  OR p_factory IS NULL OR p_site IS NULL OR p_member IS NULL OR p_open IS NULL
  OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_finished IS NULL OR NOT isfinite(p_finished)
 THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||p_factory,0));
 SELECT n.scan_observed_at,o.observed_at,date_trunc('minute',n.start_at),date_trunc('minute',p_finished)
 INTO raw_start,raw_end,started,finishes
 FROM timeax_core.nfc_calendar_open n
 JOIN timeax_core.nfc_calendar_cards c ON c.id=n.card_id AND c.organization_id=p_factory AND c.worksite_id=p_site
   AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL
 JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_factory AND s.active
 JOIN timeax_core.nfc_calendar_offers o ON o.card_id=c.id AND o.membership_id=p_member AND o.expected_open=n.id
   AND o.digest=p_digest AND o.action='end' AND o.expires_at>p_finished AND o.observed_at<=p_finished
 WHERE n.id=p_open AND n.membership_id=p_member;
 IF NOT FOUND OR raw_start IS NULL OR raw_end IS NULL OR raw_end<=raw_start THEN RETURN NULL; END IF;
 workday:=(started AT TIME ZONE 'Europe/Warsaw')::date;
 minutes:=extract(epoch FROM finishes-started)::int/60;
 IF minutes NOT BETWEEN 1 AND 1440 OR (finishes AT TIME ZONE 'Europe/Warsaw')::date>workday+1 THEN RETURN NULL; END IF;
 -- Return an existing exact completion only, never modify an existing row.
 SELECT x.id INTO completed FROM timeax_core.factory_own_staff_shifts x
 WHERE x.id=p_open AND x.factory_id=p_factory AND x.worksite_id=p_site AND x.member_id=p_member
  AND x.source='nfc' AND x.status='pending' AND x.revision=1 AND x.started_at=started AND x.ended_at=finishes;
 IF FOUND THEN RETURN completed; END IF;
 IF timeax_core.factory_own_staff_nfc_admit(p_factory,p_site,p_member,started,finishes) IS DISTINCT FROM 'allowed'
 THEN RETURN NULL; END IF;
 proof:=jsonb_build_object('startAt',raw_start,'endAt',raw_end);
 shift_data:=jsonb_build_object('localDate',workday::text,'startTime',to_char(started AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
  'endTime',to_char(finishes AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
  'startAt',to_char(started AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'endAt',to_char(finishes AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'timeZone','Europe/Warsaw',
  'grossMinutes',minutes,'paidMinutes',minutes,'breakMinutes',0,'breakTreatment','unpaid','breakStatus','not-reported','comment','',
  'nfcTaps',proof);
 INSERT INTO timeax_core.factory_own_staff_shifts(id,factory_id,worksite_id,member_id,work_day,started_at,ended_at,data,status,revision,source)
 VALUES(p_open,p_factory,p_site,p_member,workday,started,finishes,shift_data,'pending',1,'nfc')
 RETURNING id INTO completed;
 RETURN completed;
END
$fn$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_nfc_finish(uuid,uuid,uuid,uuid,text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.factory_own_staff_nfc_finish(uuid,uuid,uuid,uuid,text,timestamptz) TO timeax_nfc_calendar_owner;


-- Separate immutable audit of owned open clocks explicitly cleared by the
-- factory admin. A recovery clears only transient state, never paid hours.
CREATE TABLE timeax_core.factory_own_staff_nfc_abandons (
 open_id uuid PRIMARY KEY,
 factory_id uuid NOT NULL, worksite_id uuid NOT NULL, member_id uuid NOT NULL, card_id uuid NOT NULL,
 started_at timestamptz NOT NULL, scan_observed_at timestamptz,
 actor_id uuid NOT NULL, reason text NOT NULL CHECK(char_length(reason) BETWEEN 3 AND 120),
 cleared_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE timeax_core.factory_own_staff_nfc_abandons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.factory_own_staff_nfc_abandons FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION timeax_core.factory_own_staff_nfc_recover(
 p_issuer text,p_subject uuid,p_session text,p_factory uuid,p_site uuid,p_data jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $fn$
DECLARE actor uuid; picked uuid; card0 uuid; member0 uuid; expected bigint; why text; running record;
BEGIN
 IF session_user<>'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR p_factory IS NULL OR p_site IS NULL
  OR p_session IS NULL OR p_session !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_data) IS DISTINCT FROM 'object'
  OR octet_length(p_data::text)>512 THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i
 JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp()
 JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_factory AND m.role='factory_admin' AND m.state='active'
 JOIN timeax_core.organizations o ON o.id=p_factory AND o.kind='factory' AND o.state='active'
 JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_factory AND s.active
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active FOR SHARE OF i,j,w,m,o,s;
 IF NOT FOUND THEN RETURN NULL; END IF;

 IF p_data='{"readAbandoned":true}'::jsonb THEN
  RETURN jsonb_build_object('state','overdue','items',COALESCE((SELECT jsonb_agg(q.item ORDER BY q.begun,q.id) FROM (
   SELECT n.id,n.start_at AS begun,jsonb_build_object('id',n.id,'memberId',n.membership_id,
     'startMs',floor(extract(epoch FROM n.start_at)*1000)::bigint) AS item
   FROM timeax_core.nfc_calendar_open n
   JOIN timeax_core.nfc_calendar_cards c ON c.id=n.card_id AND c.organization_id=p_factory AND c.worksite_id=p_site
    AND c.direct_calendar AND c.verified_at IS NOT NULL
   JOIN timeax_core.memberships m ON m.id=n.membership_id AND m.organization_id=p_factory AND m.role='worker'
   WHERE n.start_at<clock_timestamp()-interval '24 hours'
   ORDER BY n.start_at,n.id LIMIT 30
  ) q),'[]'::jsonb));
 END IF;

 IF jsonb_typeof(p_data->'clearAbandoned') IS DISTINCT FROM 'object' OR (p_data-'clearAbandoned')<>'{}'::jsonb THEN RETURN NULL; END IF;
 p_data:=p_data->'clearAbandoned';
 IF NOT(p_data ?& ARRAY['id','startMs','reason']) OR (p_data-ARRAY['id','startMs','reason'])<>'{}'::jsonb
  OR coalesce(p_data->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  OR jsonb_typeof(p_data->'startMs') IS DISTINCT FROM 'number' OR coalesce(p_data->>'startMs','') !~ '^[1-9][0-9]{12}$'
  OR jsonb_typeof(p_data->'reason') IS DISTINCT FROM 'string' THEN RETURN NULL; END IF;
 picked:=(p_data->>'id')::uuid; expected:=(p_data->>'startMs')::bigint; why:=p_data->>'reason';
 IF why<>btrim(why) OR char_length(why) NOT BETWEEN 3 AND 120 OR octet_length(why)>240 OR why ~ '[[:cntrl:]]' THEN RETURN NULL; END IF;
 -- Same lock order as the recording transaction, preserving replay and
 -- allowing normal closure to win first if it already holds the card lock.
 SELECT c.id,n.membership_id INTO card0,member0
 FROM timeax_core.nfc_calendar_open n
 JOIN timeax_core.nfc_calendar_cards c ON c.id=n.card_id AND c.organization_id=p_factory AND c.worksite_id=p_site
  AND c.direct_calendar AND c.verified_at IS NOT NULL
 JOIN timeax_core.memberships m ON m.id=n.membership_id AND m.organization_id=p_factory AND m.role='worker'
 WHERE n.id=picked FOR UPDATE OF c;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','changed'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||p_factory,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||p_site,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||member0,0));
 IF NOT EXISTS(SELECT 1 FROM timeax_core.web_sessions w
  WHERE w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp()) THEN RETURN NULL; END IF;

 SELECT n.start_at,n.scan_observed_at INTO running FROM timeax_core.nfc_calendar_open n
 WHERE n.id=picked AND n.card_id=card0 AND n.membership_id=member0
  AND n.start_at<clock_timestamp()-interval '24 hours' AND floor(extract(epoch FROM n.start_at)*1000)::bigint=expected FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','changed'); END IF;
 INSERT INTO timeax_core.factory_own_staff_nfc_abandons(open_id,factory_id,worksite_id,member_id,card_id,started_at,scan_observed_at,actor_id,reason)
 VALUES(picked,p_factory,p_site,member0,card0,running.start_at,running.scan_observed_at,actor,why);
 DELETE FROM timeax_core.nfc_calendar_offers WHERE card_id=card0 AND membership_id=member0 AND expected_open=picked;
 DELETE FROM timeax_core.nfc_calendar_open WHERE id=picked AND card_id=card0 AND membership_id=member0;
 RETURN jsonb_build_object('state','cleared','id',picked);
END
$fn$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_nfc_recover(text,uuid,text,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.factory_own_staff_nfc_recover(text,uuid,text,uuid,uuid,jsonb) TO timeax_stationary_registry_owner;

-- Managed postgres is not treated as a superuser. Lease only the exact
-- function owners' schema CREATE/SET powers and restore prior role options.
CREATE TEMP TABLE factory_own_nfc_lease ON COMMIT DROP AS
 SELECT r.rolname,has_schema_privilege(r.rolname,'timeax_api','CREATE') AS had_create,
  m.admin_option,m.inherit_option,m.set_option
 FROM pg_roles r LEFT JOIN pg_auth_members m
 ON m.roleid=r.oid AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole
 WHERE r.rolname IN ('timeax_stationary_registry_owner','timeax_nfc_calendar_owner');
GRANT timeax_stationary_registry_owner,timeax_nfc_calendar_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_stationary_registry_owner,timeax_nfc_calendar_owner;
SET LOCAL ROLE timeax_stationary_registry_owner;
DO $rewrite$
DECLARE fn constant regprocedure:='timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>'timeax_stationary_registry_owner'
  OR encode(sha256(convert_to(src,'UTF8')),'hex')<>'f31895b321f7fe7e2a94dd125aa8564bdd812cd0160567b503640ea284bf2d40'
 THEN RAISE EXCEPTION 'Unexpected reviewed stationary_site_pair definition'; END IF;
 IF cardinality(string_to_array(src,replace($old0$counter_value int;$old0$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_pair marker 1'; END IF;
 src:=replace(src,replace($old0$counter_value int;$old0$,chr(13),''),replace($new0$counter_value int; own_factory boolean:=false;$new0$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old1$ tok:=p_input->>'tokenDigest';$old1$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_pair marker 2'; END IF;
 src:=replace(src,replace($old1$ tok:=p_input->>'tokenDigest';$old1$,chr(13),''),replace($new1$ IF p_input ? 'factoryOwn' THEN
  IF session_user<>'timeax_timecards_login' OR p_input->'factoryOwn' IS DISTINCT FROM 'true'::jsonb THEN RETURN NULL; END IF;
  own_factory:=true;
  p_input:=p_input-'factoryOwn';
 END IF;
 tok:=p_input->>'tokenDigest';$new1$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old2$JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'$old2$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_pair marker 3'; END IF;
 src:=replace(src,replace($old2$JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'$old2$,chr(13),''),replace($new2$JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org
  AND m.role=CASE WHEN own_factory THEN 'factory_admin' ELSE 'agency_admin' END AND m.state='active'$new2$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old3$JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'$old3$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_pair marker 4'; END IF;
 src:=replace(src,replace($old3$JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'$old3$,chr(13),''),replace($new3$JOIN timeax_core.organizations o ON o.id=p_org AND o.kind=CASE WHEN own_factory THEN 'factory' ELSE 'agency' END AND o.state='active'$new3$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old4$(s.owner_organization_id=p_org OR timeax_core.connected_nfc_site(p_site,p_org,true))$old4$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_pair marker 5'; END IF;
 src:=replace(src,replace($old4$(s.owner_organization_id=p_org OR timeax_core.connected_nfc_site(p_site,p_org,true))$old4$,chr(13),''),replace($new4$(s.owner_organization_id=p_org OR (NOT own_factory AND timeax_core.connected_nfc_site(p_site,p_org,true)))$new4$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old5$ IF p_action='evidence' AND p_input ? 'recoveryId' THEN$old5$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_pair marker 6'; END IF;
 src:=replace(src,replace($old5$ IF p_action='evidence' AND p_input ? 'recoveryId' THEN$old5$,chr(13),''),replace($new5$ IF p_action='evidence' AND p_input ? 'recoveryId' THEN
  IF own_factory THEN RETURN NULL; END IF;$new5$,chr(13),''));
 EXECUTE src;
END
$rewrite$;

DO $rewrite$
DECLARE fn constant regprocedure:='timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>'timeax_stationary_registry_owner'
  OR encode(sha256(convert_to(src,'UTF8')),'hex')<>'5287bb291b6b00a90fb3e1b68b781010d4d350f15390ae5941ccb4744a9a7fbb'
 THEN RAISE EXCEPTION 'Unexpected reviewed stationary_site_settings definition'; END IF;
 IF cardinality(string_to_array(src,replace($old0$ready boolean; connected boolean;$old0$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 1'; END IF;
 src:=replace(src,replace($old0$ready boolean; connected boolean;$old0$,chr(13),''),replace($new0$ready boolean; connected boolean; own_factory boolean:=false;$new0$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old1$ SELECT i.id,s.owner_organization_id<>p_org INTO actor,connected FROM$old1$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 2'; END IF;
 src:=replace(src,replace($old1$ SELECT i.id,s.owner_organization_id<>p_org INTO actor,connected FROM$old1$,chr(13),''),replace($new1$ IF p_input ? 'factoryOwn' THEN
  IF session_user<>'timeax_timecards_login' OR p_input->'factoryOwn' IS DISTINCT FROM 'true'::jsonb THEN RETURN NULL; END IF;
  own_factory:=true;
  p_input:=p_input-'factoryOwn';
 END IF;
 SELECT i.id,s.owner_organization_id<>p_org INTO actor,connected FROM$new1$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old2$JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'$old2$,chr(13),'')))<>4
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 3'; END IF;
 src:=replace(src,replace($old2$JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'$old2$,chr(13),''),replace($new2$JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org
  AND m.role=CASE WHEN own_factory THEN 'factory_admin' ELSE 'agency_admin' END AND m.state='active'$new2$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old3$JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'$old3$,chr(13),'')))<>4
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 4'; END IF;
 src:=replace(src,replace($old3$JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'$old3$,chr(13),''),replace($new3$JOIN timeax_core.organizations o ON o.id=p_org AND o.kind=CASE WHEN own_factory THEN 'factory' ELSE 'agency' END AND o.state='active'$new3$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old4$(s.owner_organization_id=p_org OR timeax_core.connected_nfc_site(p_site,p_org,false))$old4$,chr(13),'')))<>4
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 5'; END IF;
 src:=replace(src,replace($old4$(s.owner_organization_id=p_org OR timeax_core.connected_nfc_site(p_site,p_org,false))$old4$,chr(13),''),replace($new4$(s.owner_organization_id=p_org OR (NOT own_factory AND timeax_core.connected_nfc_site(p_site,p_org,false)))$new4$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old5$   IF connected THEN RETURN NULL; END IF;$old5$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 6'; END IF;
 src:=replace(src,replace($old5$   IF connected THEN RETURN NULL; END IF;$old5$,chr(13),''),replace($new5$   IF connected OR own_factory THEN RETURN NULL; END IF;$new5$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old6$  IF connected THEN
   PERFORM pg_advisory_xact_lock$old6$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 7'; END IF;
 src:=replace(src,replace($old6$  IF connected THEN
   PERFORM pg_advisory_xact_lock$old6$,chr(13),''),replace($new6$  IF own_factory THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||p_org,0)); END IF;
  IF connected THEN
   PERFORM pg_advisory_xact_lock$new6$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old7$  SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p
   WHERE p.organization_id=p_org AND p.worksite_id=p_site FOR UPDATE;$old7$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 8'; END IF;
 src:=replace(src,replace($old7$  SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p
   WHERE p.organization_id=p_org AND p.worksite_id=p_site FOR UPDATE;$old7$,chr(13),''),replace($new7$  IF own_factory THEN
   SELECT CASE WHEN p.enabled THEN 'nfc_stationary' ELSE 'manual' END INTO current_mode
    FROM timeax_core.factory_own_staff_nfc_sites p WHERE p.factory_id=p_org AND p.worksite_id=p_site FOR UPDATE;
  ELSE
   SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p
    WHERE p.organization_id=p_org AND p.worksite_id=p_site FOR UPDATE;
  END IF;$new7$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old8$   INSERT INTO timeax_core.agency_worksite_preferences(organization_id,worksite_id,planned_time_mode) VALUES(p_org,p_site,'nfc_stationary')
    ON CONFLICT(organization_id,worksite_id) DO UPDATE SET planned_time_mode=excluded.planned_time_mode;$old8$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 9'; END IF;
 src:=replace(src,replace($old8$   INSERT INTO timeax_core.agency_worksite_preferences(organization_id,worksite_id,planned_time_mode) VALUES(p_org,p_site,'nfc_stationary')
    ON CONFLICT(organization_id,worksite_id) DO UPDATE SET planned_time_mode=excluded.planned_time_mode;$old8$,chr(13),''),replace($new8$   IF own_factory THEN
    INSERT INTO timeax_core.factory_own_staff_nfc_sites(factory_id,worksite_id,enabled) VALUES(p_org,p_site,true)
     ON CONFLICT(factory_id,worksite_id) DO UPDATE SET enabled=true;
   ELSE
    INSERT INTO timeax_core.agency_worksite_preferences(organization_id,worksite_id,planned_time_mode) VALUES(p_org,p_site,'nfc_stationary')
     ON CONFLICT(organization_id,worksite_id) DO UPDATE SET planned_time_mode=excluded.planned_time_mode;
   END IF;$new8$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old9$   IF fallback IS NOT NULL AND fallback NOT IN ('leader','manual') THEN RETURN NULL; END IF;$old9$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 10'; END IF;
 src:=replace(src,replace($old9$   IF fallback IS NOT NULL AND fallback NOT IN ('leader','manual') THEN RETURN NULL; END IF;$old9$,chr(13),''),replace($new9$   IF fallback IS NOT NULL AND (fallback NOT IN ('leader','manual') OR (own_factory AND fallback<>'manual')) THEN RETURN NULL; END IF;$new9$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old10$    UPDATE timeax_core.agency_worksite_preferences
     SET planned_time_mode=fallback WHERE organization_id=p_org AND worksite_id=p_site AND planned_time_mode='nfc_stationary';$old10$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 11'; END IF;
 src:=replace(src,replace($old10$    UPDATE timeax_core.agency_worksite_preferences
     SET planned_time_mode=fallback WHERE organization_id=p_org AND worksite_id=p_site AND planned_time_mode='nfc_stationary';$old10$,chr(13),''),replace($new10$    IF own_factory THEN
     UPDATE timeax_core.factory_own_staff_nfc_sites SET enabled=false WHERE factory_id=p_org AND worksite_id=p_site AND enabled;
    ELSE
     UPDATE timeax_core.agency_worksite_preferences
      SET planned_time_mode=fallback WHERE organization_id=p_org AND worksite_id=p_site AND planned_time_mode='nfc_stationary';
    END IF;$new10$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old11$ SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=p_org AND p.worksite_id=p_site;$old11$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 12'; END IF;
 src:=replace(src,replace($old11$ SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=p_org AND p.worksite_id=p_site;$old11$,chr(13),''),replace($new11$ IF own_factory THEN
  SELECT CASE WHEN p.enabled THEN 'nfc_stationary' ELSE 'manual' END INTO current_mode
   FROM timeax_core.factory_own_staff_nfc_sites p WHERE p.factory_id=p_org AND p.worksite_id=p_site;
 ELSE
  SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=p_org AND p.worksite_id=p_site;
 END IF;$new11$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old12$'planWindow',CASE WHEN connected THEN NULL$old12$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings marker 13'; END IF;
 src:=replace(src,replace($old12$'planWindow',CASE WHEN connected THEN NULL$old12$,chr(13),''),replace($new12$'planWindow',CASE WHEN connected OR own_factory THEN NULL$new12$,chr(13),''));
 IF cardinality(string_to_array(src,'octet_length(p_input::text)>192'))<>2
   OR cardinality(string_to_array(src,$addon$ IF p_action='status' THEN$addon$))<>2
 THEN RAISE EXCEPTION 'Unexpected own NFC recovery marker'; END IF;
 src:=replace(src,'octet_length(p_input::text)>192',
   $size$octet_length(p_input::text)>(CASE WHEN p_input->'factoryOwn'='true'::jsonb THEN 512 ELSE 192 END)$size$);
 src:=replace(src,$addon$ IF p_action='status' THEN$addon$,replace($recovery$ IF p_action='status' THEN
  IF own_factory AND (p_input ? 'readAbandoned' OR p_input ? 'clearAbandoned') THEN
   RETURN timeax_core.factory_own_staff_nfc_recover(p_issuer,p_subject,p_session,p_org,p_site,p_input);
  END IF;$recovery$,chr(13),''));
 EXECUTE src;
END
$rewrite$;

DO $rewrite$
DECLARE fn constant regprocedure:='timeax_api.stationary_active_envelope(text)'::regprocedure;
 src text:=pg_get_functiondef(fn);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>'timeax_stationary_registry_owner'
  OR encode(sha256(convert_to(src,'UTF8')),'hex')<>'30fb64a98067049a889906e3d41548219dbd7967f539e225f0971f1f96acc470'
 THEN RAISE EXCEPTION 'Unexpected reviewed stationary_active_envelope definition'; END IF;
 IF cardinality(string_to_array(src,replace($old0$JOIN timeax_core.organizations o ON o.id=c.organization_id AND o.kind='agency' AND o.state='active'$old0$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_active_envelope marker 1'; END IF;
 src:=replace(src,replace($old0$JOIN timeax_core.organizations o ON o.id=c.organization_id AND o.kind='agency' AND o.state='active'$old0$,chr(13),''),replace($new0$JOIN timeax_core.organizations o ON o.id=c.organization_id AND o.state='active'
  AND (o.kind='agency' OR (o.kind='factory' AND w.owner_organization_id=o.id))$new0$,chr(13),''));
 EXECUTE src;
END
$rewrite$;

RESET ROLE;
SET LOCAL ROLE timeax_nfc_calendar_owner;
DO $rewrite$
DECLARE fn constant regprocedure:='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure;
 src text:=pg_get_functiondef(fn);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>'timeax_nfc_calendar_owner'
  OR encode(sha256(convert_to(src,'UTF8')),'hex')<>'c8b07c236f6863c07b7baddae7a20ed41ce558c6852eaa45791db5b37f0d4f71'
 THEN RAISE EXCEPTION 'Unexpected reviewed nfc_calendar definition'; END IF;
 IF cardinality(string_to_array(src,replace($old0$nfc_shift_state text;$old0$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 1'; END IF;
 src:=replace(src,replace($old0$nfc_shift_state text;$old0$,chr(13),''),replace($new0$nfc_shift_state text; own_factory boolean:=false; own_admit text;$new0$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old1$ SELECT m.id,s.owner_organization_id INTO member_id,site_owner FROM$old1$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 2'; END IF;
 src:=replace(src,replace($old1$ SELECT m.id,s.owner_organization_id INTO member_id,site_owner FROM$old1$,chr(13),''),replace($new1$ SELECT o.kind='factory' INTO own_factory FROM timeax_core.organizations o WHERE o.id=card.organization_id;
 IF own_factory THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||card.organization_id,0));
 END IF;
 SELECT m.id,s.owner_organization_id INTO member_id,site_owner FROM$new1$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old2$(s.owner_organization_id=o.id OR timeax_core.connected_nfc_site(card.worksite_id,o.id,false))$old2$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 3'; END IF;
 src:=replace(src,replace($old2$(s.owner_organization_id=o.id OR timeax_core.connected_nfc_site(card.worksite_id,o.id,false))$old2$,chr(13),''),replace($new2$(s.owner_organization_id=o.id OR (NOT own_factory AND timeax_core.connected_nfc_site(card.worksite_id,o.id,false)))$new2$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old3$AND m.state='active' AND o.kind='agency' AND o.state='active' AND s.active FOR SHARE OF m,o,s;$old3$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 4'; END IF;
 src:=replace(src,replace($old3$AND m.state='active' AND o.kind='agency' AND o.state='active' AND s.active FOR SHARE OF m,o,s;$old3$,chr(13),''),replace($new3$AND m.state='active' AND o.kind=CASE WHEN own_factory THEN 'factory' ELSE 'agency' END AND o.state='active' AND s.active FOR SHARE OF m,o,s;$new3$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old4$  PERFORM 1 FROM timeax_core.agency_worksite_preferences p
   WHERE p.organization_id=card.organization_id AND p.worksite_id=card.worksite_id
    AND p.planned_time_mode='nfc_stationary' FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;$old4$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 5'; END IF;
 src:=replace(src,replace($old4$  PERFORM 1 FROM timeax_core.agency_worksite_preferences p
   WHERE p.organization_id=card.organization_id AND p.worksite_id=card.worksite_id
    AND p.planned_time_mode='nfc_stationary' FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;$old4$,chr(13),''),replace($new4$  IF own_factory THEN
   PERFORM 1 FROM timeax_core.factory_own_staff_nfc_sites p
    WHERE p.factory_id=card.organization_id AND p.worksite_id=card.worksite_id AND p.enabled;
  ELSE
   PERFORM 1 FROM timeax_core.agency_worksite_preferences p
    WHERE p.organization_id=card.organization_id AND p.worksite_id=card.worksite_id
     AND p.planned_time_mode='nfc_stationary' FOR SHARE;
  END IF;
  IF NOT FOUND THEN RETURN NULL; END IF;$new4$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old5$CASE WHEN connected THEN date_trunc('minute',coalesce(running.start_at,at_time))$old5$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 6'; END IF;
 src:=replace(src,replace($old5$CASE WHEN connected THEN date_trunc('minute',coalesce(running.start_at,at_time))$old5$,chr(13),''),replace($new5$CASE WHEN connected OR own_factory THEN date_trunc('minute',coalesce(running.start_at,at_time))$new5$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old6$ IF p_cmd='reserve' THEN
  -- Highest accepted counter$old6$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 7'; END IF;
 src:=replace(src,replace($old6$ IF p_cmd='reserve' THEN
  -- Highest accepted counter$old6$,chr(13),''),replace($new6$ IF own_factory THEN
  own_admit:=timeax_core.factory_own_staff_nfc_admit(card.organization_id,card.worksite_id,member_id,
   date_trunc('minute',coalesce(running.start_at,at_time)),CASE WHEN running.id IS NOT NULL THEN date_trunc('minute',at_time) END);
  IF own_admit IS NULL OR (next_action='end' AND own_admit<>'allowed') THEN RETURN NULL; END IF;
 END IF;

 IF p_cmd='reserve' THEN
  -- Highest accepted counter$new6$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old7$ IF NOT connected AND EXISTS(SELECT 1 FROM timeax_core.internal_timecards$old7$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 8'; END IF;
 src:=replace(src,replace($old7$ IF NOT connected AND EXISTS(SELECT 1 FROM timeax_core.internal_timecards$old7$,chr(13),''),replace($new7$ IF NOT connected AND NOT own_factory AND EXISTS(SELECT 1 FROM timeax_core.internal_timecards$new7$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old8$ IF next_action='start' THEN
  IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts$old8$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 9'; END IF;
 src:=replace(src,replace($old8$ IF next_action='start' THEN
  IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts$old8$,chr(13),''),replace($new8$ IF next_action='start' THEN
  IF own_admit='overlap' THEN RETURN jsonb_build_object('state','shift-already-recorded'); END IF;
  IF NOT own_factory AND (EXISTS(SELECT 1 FROM timeax_core.timecard_shifts$new8$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old9$AND s.start_at<=started AND s.end_at>started) THEN RETURN jsonb_build_object('state','shift-already-recorded'); END IF;$old9$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 10'; END IF;
 src:=replace(src,replace($old9$AND s.start_at<=started AND s.end_at>started) THEN RETURN jsonb_build_object('state','shift-already-recorded'); END IF;$old9$,chr(13),''),replace($new9$AND s.start_at<=started AND s.end_at>started)) THEN RETURN jsonb_build_object('state','shift-already-recorded'); END IF;$new9$,chr(13),''));
 IF cardinality(string_to_array(src,replace($old10$ mins:=extract(epoch from finished-started)::int/60;$old10$,chr(13),'')))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar marker 11'; END IF;
 src:=replace(src,replace($old10$ mins:=extract(epoch from finished-started)::int/60;$old10$,chr(13),''),replace($new10$ IF own_factory THEN
  shift_id:=timeax_core.factory_own_staff_nfc_finish(card.organization_id,card.worksite_id,member_id,running.id,v_digest,at_time);
  IF shift_id IS NULL THEN RETURN NULL; END IF;
  DELETE FROM timeax_core.nfc_calendar_open w WHERE w.membership_id=member_id AND w.id=running.id;
  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);
 END IF;

 mins:=extract(epoch from finished-started)::int/60;$new10$,chr(13),''));
 EXECUTE src;
END
$rewrite$;

RESET ROLE;
DO $restore$
DECLARE prior record;
BEGIN
 FOR prior IN SELECT * FROM factory_own_nfc_lease LOOP
  IF NOT prior.had_create THEN EXECUTE format('REVOKE CREATE ON SCHEMA timeax_api FROM %I',prior.rolname); END IF;
  IF prior.set_option IS NULL THEN
   EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',prior.rolname);
  ELSE
   EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.rolname,
    CASE WHEN prior.admin_option THEN 'TRUE' ELSE 'FALSE' END,
    CASE WHEN prior.inherit_option THEN 'TRUE' ELSE 'FALSE' END,
    CASE WHEN prior.set_option THEN 'TRUE' ELSE 'FALSE' END);
  END IF;
 END LOOP;
END
$restore$;
COMMIT;

