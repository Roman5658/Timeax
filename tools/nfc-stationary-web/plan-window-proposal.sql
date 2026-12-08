-- Additive, review-only NFC plan window. No existing shift or policy row is changed.
-- Use the current shared bridge unchanged; canary in a synthetic DB first.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef('timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'5bdb0f333a783951da66fe7ffed64b1966ed515e1ac0714a2bc2e017a45b699b'
  OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef('timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'062a8211394fdde931098464c9a281944915085e30f4d4f53cc587e305c06029'
  OR (SELECT proowner FROM pg_catalog.pg_proc WHERE oid='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure)<>'timeax_nfc_calendar_owner'::regrole
  OR (SELECT proowner FROM pg_catalog.pg_proc WHERE oid='timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure)<>'timeax_stationary_registry_owner'::regrole
  OR EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members
   WHERE member='postgres'::regrole AND grantor='postgres'::regrole AND roleid IN
     ('timeax_team_owner'::regrole,'timeax_nfc_calendar_owner'::regrole,'timeax_stationary_registry_owner'::regrole))
 THEN RAISE EXCEPTION 'Unexpected NFC baseline; no changes made'; END IF;
END
$guard$;
ALTER TABLE timeax_core.nfc_calendar_offers ADD COLUMN observed_at timestamptz;
ALTER TABLE timeax_core.nfc_calendar_open ADD COLUMN scan_observed_at timestamptz;
CREATE TABLE timeax_core.nfc_site_plan_windows(
 organization_id uuid NOT NULL,
 worksite_id uuid NOT NULL,
 enabled boolean NOT NULL DEFAULT false,
 early_minutes integer NOT NULL CHECK(early_minutes BETWEEN 0 AND 60),
 late_minutes integer NOT NULL CHECK(late_minutes BETWEEN 0 AND 60),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(organization_id,worksite_id),
 FOREIGN KEY(organization_id,worksite_id) REFERENCES timeax_core.worksites(owner_organization_id,id)
);
ALTER TABLE timeax_core.nfc_site_plan_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.nfc_site_plan_windows FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON timeax_core.nfc_site_plan_windows TO timeax_nfc_calendar_owner,timeax_stationary_registry_owner;
CREATE POLICY nfc_plan_windows_read ON timeax_core.nfc_site_plan_windows FOR SELECT
 TO timeax_nfc_calendar_owner,timeax_stationary_registry_owner USING (true);
GRANT INSERT (organization_id,worksite_id,enabled,early_minutes,late_minutes),
 UPDATE(enabled,early_minutes,late_minutes,updated_at) ON timeax_core.nfc_site_plan_windows TO timeax_stationary_registry_owner;
CREATE POLICY nfc_plan_windows_insert ON timeax_core.nfc_site_plan_windows FOR INSERT
 TO timeax_stationary_registry_owner WITH CHECK (true);
CREATE POLICY nfc_plan_windows_update ON timeax_core.nfc_site_plan_windows FOR UPDATE
 TO timeax_stationary_registry_owner USING (true) WITH CHECK (true);

-- These readers belong to the existing restricted NFC procedure owner only.
GRANT timeax_team_owner TO postgres WITH SET TRUE GRANTED BY postgres;
SET LOCAL ROLE timeax_team_owner;
GRANT USAGE ON SCHEMA timeax_team TO timeax_nfc_calendar_owner;
GRANT SELECT (id,sender,kind,site_id,payload,state,updated_at) ON timeax_team.entries TO timeax_nfc_calendar_owner;
GRANT SELECT (entry_id,recipient) ON timeax_team.deliveries TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_schedule_read ON timeax_team.entries FOR SELECT TO timeax_nfc_calendar_owner
 USING(kind='schedule' AND state='active');
CREATE POLICY nfc_schedule_delivery_read ON timeax_team.deliveries FOR SELECT TO timeax_nfc_calendar_owner USING(true);
RESET ROLE;
REVOKE timeax_team_owner FROM postgres GRANTED BY postgres;

-- Not a security definer and not exposed through the HTTP/Data API.
CREATE FUNCTION timeax_core.nfc_plan_proposal(
 org_id uuid, site_id uuid, member_id uuid, seen_start timestamptz, seen_end timestamptz
) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $proposal$
 WITH candidates AS (
  SELECT w.early_minutes,w.late_minutes,p.starts,p.ends
  FROM timeax_core.nfc_site_plan_windows w
  JOIN timeax_core.memberships r ON r.id=$3 AND r.organization_id=$1 AND r.role='worker' AND r.state='active'
  JOIN timeax_team.deliveries d ON d.recipient=r.id
  JOIN timeax_team.entries e ON e.id=d.entry_id AND e.kind='schedule' AND e.state='active' AND e.site_id=w.worksite_id
  JOIN timeax_core.memberships sender ON sender.id=e.sender AND sender.organization_id=$1
     AND sender.role IN ('agency_admin','team_leader') AND sender.state='active'
  CROSS JOIN LATERAL (
   SELECT CASE WHEN e.payload->>'startAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$'
         AND pg_input_is_valid(e.payload->>'startAt','timestamp with time zone') THEN (e.payload->>'startAt')::timestamptz END starts,
          CASE WHEN e.payload->>'endAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$'
         AND pg_input_is_valid(e.payload->>'endAt','timestamp with time zone') THEN (e.payload->>'endAt')::timestamptz END ends
  ) p
  WHERE w.organization_id=$1 AND w.worksite_id=$2 AND w.enabled
    AND $5>$4 AND w.updated_at<=$4 AND e.updated_at<=$4
    AND p.ends>p.starts AND p.ends-p.starts<=interval '24 hours' AND p.starts<$5
    AND $4>=p.starts-make_interval(mins=>w.early_minutes)
    AND $4<=p.starts+make_interval(mins=>w.late_minutes)
  LIMIT 2
 ), matching AS (
  SELECT min(starts) plan_start,min(ends) plan_end,min(early_minutes) early_minutes,min(late_minutes) late_minutes
   FROM candidates HAVING count(*)=1
 )
 SELECT jsonb_build_object('startAt',plan_start,'endAt',
  CASE WHEN $5>=plan_end-make_interval(mins=>early_minutes) AND $5<=plan_end+make_interval(mins=>late_minutes)
       THEN plan_end ELSE NULL END)
 FROM matching;
$proposal$;
REVOKE ALL ON FUNCTION timeax_core.nfc_plan_proposal(uuid,uuid,uuid,timestamptz,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.nfc_plan_proposal(uuid,uuid,uuid,timestamptz,timestamptz) TO timeax_nfc_calendar_owner;

-- Reinstall exactly two previously fingerprinted definitions, preserving
-- owners, callers and the pinned shared bridge. Temporary CREATE is revoked.
GRANT timeax_nfc_calendar_owner,timeax_stationary_registry_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner,timeax_stationary_registry_owner;
SET LOCAL ROLE timeax_nfc_calendar_owner;
CREATE OR REPLACE FUNCTION timeax_api.nfc_calendar(p_issuer text, p_subject uuid, p_session text, p_cmd text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor_id uuid; member_id uuid; card timeax_core.nfc_calendar_cards%ROWTYPE;
 offer timeax_core.nfc_calendar_offers%ROWTYPE; running timeax_core.nfc_calendar_open%ROWTYPE;
 v_card_id uuid; v_digest text; next_action text; v_counter int; at_time timestamptz;
 started timestamptz; finished timestamptz; workday date; end_day date; mins int;
 payload jsonb; shift_id uuid; event_id uuid; lease_end timestamptz; nfc_taps jsonb; plan_proposal jsonb;
BEGIN
 IF session_user NOT IN ('timeax_nfc_calendar_login','timeax_timecards_login') OR p_issuer IS NULL OR p_subject IS NULL OR
    p_session IS NULL OR p_session !~ '^[0-9a-f]{64}$' OR p_cmd NOT IN ('reserve','record') OR p_cmd IS NULL OR
    jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>512 THEN RETURN NULL; END IF;
 v_digest:=p_input->>'offerDigest';
 IF v_digest IS NULL OR v_digest !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;

 IF p_cmd='reserve' THEN
  IF NOT (p_input ?& ARRAY['cardId','counter','offerDigest']) OR
     (p_input-ARRAY['cardId','counter','offerDigest'])<>'{}'::jsonb OR
     p_input->>'cardId' !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' OR
     jsonb_typeof(p_input->'counter') IS DISTINCT FROM 'number' OR p_input->>'counter' !~ '^[1-9][0-9]{0,7}$'
     THEN RETURN NULL; END IF;
  v_card_id:=(p_input->>'cardId')::uuid; v_counter:=(p_input->>'counter')::int;
  IF v_counter>16777215 OR v_card_id IS NULL THEN RETURN NULL; END IF;
 ELSE
  IF NOT (p_input ?& ARRAY['offerDigest','action']) OR
      (p_input-ARRAY['offerDigest','action'])<>'{}'::jsonb OR
      coalesce(p_input->>'action','') NOT IN ('start','end') THEN RETURN NULL; END IF;
  SELECT o.card_id INTO v_card_id FROM timeax_core.nfc_calendar_offers o
   WHERE o.digest=v_digest AND o.session_digest=p_session AND o.expires_at>clock_timestamp();
  IF NOT FOUND THEN RETURN NULL; END IF;
 END IF;

 SELECT i.id INTO actor_id FROM timeax_core.identities i
 JOIN timeax_core.identity_issuers ii ON ii.issuer=i.issuer
 JOIN timeax_core.web_sessions ws ON ws.subject=p_subject AND ws.token_digest=p_session
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active AND ii.active AND ws.expires_at>clock_timestamp()
 FOR SHARE OF i,ii,ws;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM timeax_core.worker_terms_receipts r WHERE r.user_id=p_subject
  AND r.document_version='2026-11-27'
  AND r.document_sha256='fb3399d1d8a5a9334310091bc247b810e189bbd92a7b2b682be890c099f2559e' FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;

 SELECT c.* INTO card FROM timeax_core.nfc_calendar_cards c
  WHERE c.id=v_card_id AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT m.id INTO member_id FROM timeax_core.memberships m
 JOIN timeax_core.organizations o ON o.id=m.organization_id
 JOIN timeax_core.worksites s ON s.id=card.worksite_id AND s.owner_organization_id=o.id
 WHERE m.organization_id=card.organization_id AND m.identity_id=actor_id AND m.role='worker'
   AND m.state='active' AND o.kind='agency' AND o.state='active' AND s.active FOR SHARE OF m,o,s;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||card.worksite_id,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||member_id,0));

 -- Check mode and assignment again at each operation. The card row is an
 -- explicit opt-in, not the existing "planned NFC" selection.
 at_time:=clock_timestamp();
 IF NOT EXISTS(SELECT 1 FROM timeax_core.web_sessions ws WHERE ws.token_digest=p_session
    AND ws.subject=p_subject AND ws.expires_at>at_time) THEN RETURN NULL; END IF;
 SELECT w.* INTO running FROM timeax_core.nfc_calendar_open w WHERE w.membership_id=member_id FOR UPDATE;
 IF FOUND AND running.card_id<>card.id THEN RETURN NULL; END IF;
 next_action:=CASE WHEN running.id IS NULL THEN 'start' ELSE 'end' END;
 -- Start only when this site's administrator has actually switched it to
 -- stationary NFC. An already open shift may still finish after a mode change.
 IF next_action='start' THEN
  PERFORM 1 FROM timeax_core.agency_worksite_preferences p
   WHERE p.organization_id=card.organization_id AND p.worksite_id=card.worksite_id
    AND p.planned_time_mode='nfc_stationary' FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
 END IF;
 PERFORM 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=card.organization_id
  AND g.worksite_id=card.worksite_id AND g.membership_id=member_id AND g.state='active'
  AND g.valid_from<=coalesce(running.start_at,at_time) AND (g.valid_until IS NULL OR at_time<g.valid_until) FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;

 IF p_cmd='reserve' THEN
  -- Highest accepted counter is per registered physical card, durable and
  -- shared across workers. An older unseen counter cannot be used later.
  IF v_counter<=card.last_counter THEN RETURN NULL; END IF;
  UPDATE timeax_core.nfc_calendar_cards c SET last_counter=v_counter WHERE c.id=card.id;
  lease_end:=at_time+interval '9 seconds';
  INSERT INTO timeax_core.nfc_calendar_offers(digest,membership_id,session_digest,card_id,action,expected_open,expires_at,observed_at)
   VALUES(v_digest,member_id,p_session,card.id,next_action,running.id,lease_end,at_time);
  RETURN jsonb_build_object('action',next_action,'expiresAt',floor(extract(epoch from lease_end)*1000)::bigint);
 END IF;

 SELECT o.* INTO offer FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest AND o.session_digest=p_session
  AND o.membership_id=member_id AND o.card_id=card.id AND o.expires_at>at_time FOR UPDATE;
 IF NOT FOUND OR offer.action<>next_action OR offer.action<>p_input->>'action' OR
  offer.expected_open IS DISTINCT FROM running.id THEN RETURN NULL; END IF;

 -- Keep exact proof consumption/time in audit. The existing calendar uses
 -- minute precision and the Warsaw date of the start, including overnight.
 started:=date_trunc('minute',coalesce(running.start_at,at_time));
 finished:=date_trunc('minute',at_time);
 workday:=(started AT TIME ZONE 'Europe/Warsaw')::date;
 end_day:=(finished AT TIME ZONE 'Europe/Warsaw')::date;
 IF EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=card.worksite_id
  AND c.organization_id=card.organization_id AND c.date_from<=end_day AND c.date_to>=workday) THEN RETURN NULL; END IF;
 IF next_action='start' THEN
  IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts s WHERE s.membership_id=member_id AND s.cancelled_at IS NULL
      AND s.start_at<=started AND s.end_at>started)
   OR EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s WHERE s.membership_id=member_id
      AND s.start_at<=started AND s.end_at>started) THEN RETURN NULL; END IF;
  INSERT INTO timeax_core.nfc_calendar_open(membership_id,card_id,start_at,scan_observed_at)
   VALUES(member_id,card.id,at_time,offer.observed_at);
  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','started');
 END IF;

 mins:=extract(epoch from finished-started)::int/60;
 IF mins NOT BETWEEN 1 AND 1440 OR end_day>workday+1 OR
    to_char(started AT TIME ZONE 'Europe/Warsaw','HH24:MI')=to_char(finished AT TIME ZONE 'Europe/Warsaw','HH24:MI') OR
    EXISTS(SELECT 1 FROM timeax_core.timecard_shifts s WHERE s.membership_id=member_id AND s.cancelled_at IS NULL
      AND s.start_at<finished AND s.end_at>started)
    OR EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s WHERE s.membership_id=member_id
      AND s.start_at<finished AND s.end_at>started)
    OR EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q WHERE q.worker_id=member_id AND q.agency_id=card.organization_id
      AND q.state='pending' AND q.input->'data'->>'localDate' IN (workday::text,end_day::text)) THEN RETURN NULL; END IF;
 payload:=jsonb_build_object('localDate',workday::text,'startTime',to_char(started AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
  'endTime',to_char(finished AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
  'startAt',to_char(started AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'endAt',to_char(finished AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'timeZone','Europe/Warsaw',
  'grossMinutes',mins,'paidMinutes',mins,'breakMinutes',0,'breakTreatment','unpaid','breakStatus','not-reported','comment','');
 -- Record verified NFC proof arrival separately from confirmed accounting time.
 -- Legacy in-flight shifts have no trusted tap pair; don't invent one.
 IF running.scan_observed_at IS NOT NULL AND offer.observed_at>running.scan_observed_at THEN
  nfc_taps:=jsonb_build_object('startAt',running.scan_observed_at,'endAt',offer.observed_at);
  -- The optional suggestion must never prevent an otherwise valid end.
  -- Keep this subtransaction limited to the read-only schedule lookup.
  BEGIN
   plan_proposal:=timeax_core.nfc_plan_proposal(card.organization_id,card.worksite_id,member_id,
       running.scan_observed_at,offer.observed_at);
  EXCEPTION WHEN OTHERS THEN
   plan_proposal:=NULL;
  END;
  payload:=payload||jsonb_build_object('nfcTaps',nfc_taps)
   ||CASE WHEN plan_proposal IS NOT NULL THEN jsonb_build_object('nfcPlanProposal',plan_proposal) ELSE '{}'::jsonb END;
 END IF;
 event_id:=gen_random_uuid();
 INSERT INTO timeax_core.timecard_shifts(organization_id,worksite_id,membership_id,local_date,start_at,end_at,data)
  VALUES(card.organization_id,card.worksite_id,member_id,workday,started,finished,payload) RETURNING id INTO shift_id;
 INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason)
  VALUES(shift_id,1,actor_id,event_id,
   jsonb_build_object('source','nfc-stationary-web','cardId',card.id,'startObservedAt',running.start_at,'endObservedAt',at_time,'presenceVerified',false)
    ||CASE WHEN nfc_taps IS NOT NULL THEN jsonb_build_object('nfcTaps',nfc_taps) ELSE '{}'::jsonb END
    ||CASE WHEN plan_proposal IS NOT NULL THEN jsonb_build_object('nfcPlanProposal',plan_proposal) ELSE '{}'::jsonb END,
   payload,'created through stationary NFC');
 DELETE FROM timeax_core.nfc_calendar_open w WHERE w.membership_id=member_id AND w.id=running.id;
 DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
 RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);
END
$function$;
RESET ROLE;
SET LOCAL ROLE timeax_stationary_registry_owner;
CREATE OR REPLACE FUNCTION timeax_api.stationary_site_settings(p_issuer text, p_subject uuid, p_session text, p_org uuid, p_site uuid, p_action text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor uuid; v_card uuid; current_mode text; fallback text; ready boolean;
 config jsonb; proposed_enabled boolean; early_minutes int; late_minutes int;
BEGIN
 IF session_user NOT IN ('timeax_stationary_settings_login','timeax_timecards_login')
   OR p_issuer IS NULL OR p_subject IS NULL OR p_org IS NULL OR p_site IS NULL
   OR p_session IS NULL OR p_session !~ '^[0-9a-f]{64}$'
   OR p_action IS NULL OR p_action NOT IN ('status','activate','disable')
   OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>192
 THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i
 JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session
 JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'
 JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'
 JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active AND j.active AND w.expires_at>clock_timestamp();
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_action='status' THEN
  -- The pinned transport keeps 'status'. Only an explicit validated POST
  -- supplies this nested update; ordinary status reads always send {}.
  IF p_input<>'{}'::jsonb THEN
   IF NOT(p_input?'savePlanWindow') OR (p_input-'savePlanWindow')<>'{}'::jsonb THEN RETURN NULL; END IF;
   config:=p_input->'savePlanWindow';
   IF jsonb_typeof(config) IS DISTINCT FROM 'object'
    OR NOT (config ?& ARRAY['enabled','earlyMinutes','lateMinutes'])
    OR (config-ARRAY['enabled','earlyMinutes','lateMinutes'])<>'{}'::jsonb
    OR jsonb_typeof(config->'enabled') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(config->'earlyMinutes') IS DISTINCT FROM 'number'
    OR jsonb_typeof(config->'lateMinutes') IS DISTINCT FROM 'number'
    OR coalesce(config->>'earlyMinutes','') !~ '^(0|[1-9][0-9]?)$'
    OR coalesce(config->>'lateMinutes','') !~ '^(0|[1-9][0-9]?)$' THEN RETURN NULL; END IF;
   proposed_enabled:=(config->>'enabled')::boolean;
   early_minutes:=(config->>'earlyMinutes')::int;
   late_minutes:=(config->>'lateMinutes')::int;
   IF early_minutes>60 OR late_minutes>60 THEN RETURN NULL; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||p_site,0));
   PERFORM 1 FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
    JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp()
    JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'
    JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'
    JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active
    WHERE i.id=actor AND i.active FOR SHARE OF i,j,w,m,o,s;
   IF NOT FOUND THEN RETURN NULL; END IF;
   IF NOT EXISTS(SELECT 1 FROM timeax_core.agency_worksite_preferences p
    WHERE p.organization_id=p_org AND p.worksite_id=p_site AND p.planned_time_mode='nfc_stationary') THEN RETURN NULL; END IF;
   INSERT INTO timeax_core.nfc_site_plan_windows(organization_id,worksite_id,enabled,early_minutes,late_minutes)
    VALUES(p_org,p_site,proposed_enabled,early_minutes,late_minutes)
    ON CONFLICT(organization_id,worksite_id) DO UPDATE SET enabled=excluded.enabled,early_minutes=excluded.early_minutes,
      late_minutes=excluded.late_minutes,updated_at=clock_timestamp()
    WHERE (nfc_site_plan_windows.enabled,nfc_site_plan_windows.early_minutes,nfc_site_plan_windows.late_minutes)
      IS DISTINCT FROM (excluded.enabled,excluded.early_minutes,excluded.late_minutes);
  END IF;
 ELSE
  IF coalesce(p_input->>'cardId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  v_card:=(p_input->>'cardId')::uuid;
  -- Use the same card-before-site lock order as the recording operation.
  PERFORM 1 FROM timeax_core.nfc_calendar_cards c JOIN timeax_core.nfc_stationary_key_envelopes e ON e.card_id=c.id
   WHERE c.id=v_card AND c.organization_id=p_org AND c.worksite_id=p_site AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL
   FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||p_site,0));
  -- A session or worksite assignment can be revoked while the lock is pending.
  PERFORM 1 FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
   JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp()
   JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'
   JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'
   JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active
   WHERE i.id=actor AND i.active FOR SHARE OF i,j,w,m,o,s;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p
   WHERE p.organization_id=p_org AND p.worksite_id=p_site FOR UPDATE;
  IF p_action='activate' THEN
   IF NOT(p_input ? 'cardId') OR (p_input-'cardId')<>'{}'::jsonb THEN RETURN NULL; END IF;
   INSERT INTO timeax_core.agency_worksite_preferences(organization_id,worksite_id,planned_time_mode) VALUES(p_org,p_site,'nfc_stationary')
    ON CONFLICT(organization_id,worksite_id) DO UPDATE SET planned_time_mode=excluded.planned_time_mode;
  ELSE
   IF NOT(p_input ?& ARRAY['cardId','fallback']) OR (p_input-ARRAY['cardId','fallback'])<>'{}'::jsonb THEN RETURN NULL; END IF;
   fallback:=p_input->>'fallback';
   IF fallback IS NOT NULL AND fallback NOT IN ('leader','manual') THEN RETURN NULL; END IF;
   IF EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_open x WHERE x.card_id=v_card)
    THEN RETURN jsonb_build_object('error','shift-open'); END IF;
   SELECT EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_cards c
     JOIN timeax_core.nfc_stationary_key_envelopes e ON e.card_id=c.id
    WHERE c.organization_id=p_org AND c.worksite_id=p_site AND c.id<>v_card AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL)
   INTO ready;
   IF current_mode='nfc_stationary' AND NOT ready THEN
    IF fallback IS NULL THEN RETURN jsonb_build_object('error','choose-fallback'); END IF;
    UPDATE timeax_core.agency_worksite_preferences
     SET planned_time_mode=fallback WHERE organization_id=p_org AND worksite_id=p_site AND planned_time_mode='nfc_stationary';
   ELSIF fallback IS NOT NULL THEN RETURN jsonb_build_object('error','changed');
   END IF;
   UPDATE timeax_core.nfc_calendar_cards SET active=false
    WHERE id=v_card AND organization_id=p_org AND worksite_id=p_site AND active;
  END IF;
 END IF;
 SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=p_org AND p.worksite_id=p_site;
 RETURN jsonb_build_object('organizationId',p_org,'worksiteId',p_site,'mode',current_mode,
  'planWindow',COALESCE((SELECT jsonb_build_object('enabled',p.enabled,'earlyMinutes',p.early_minutes,'lateMinutes',p.late_minutes)
    FROM timeax_core.nfc_site_plan_windows p WHERE p.organization_id=p_org AND p.worksite_id=p_site),
    jsonb_build_object('enabled',false,'earlyMinutes',20,'lateMinutes',5)),
  'cards',
  (SELECT coalesce(jsonb_agg(a.card ORDER BY a.verified DESC),'[]'::jsonb) FROM
   (SELECT jsonb_build_object('id',c.id,'verifiedAt',c.verified_at) AS card,c.verified_at AS verified
    FROM timeax_core.nfc_calendar_cards c JOIN timeax_core.nfc_stationary_key_envelopes e ON e.card_id=c.id
    WHERE c.organization_id=p_org AND c.worksite_id=p_site AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL
    ORDER BY c.verified_at DESC,c.id LIMIT 50) a));
END
$function$;
RESET ROLE;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner,timeax_stationary_registry_owner;
REVOKE timeax_nfc_calendar_owner,timeax_stationary_registry_owner FROM postgres GRANTED BY postgres;
COMMIT;
