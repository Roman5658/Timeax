-- Detached direct-calendar pilot; no grants, no enrollment, and no production use as-is.
-- Run in synthetic database first. An operator must create/own a least-privilege
-- function owner and provision only a single scoped service login by separate runbook.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE TABLE timeax_core.nfc_calendar_cards (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES timeax_core.organizations(id),
 worksite_id uuid NOT NULL REFERENCES timeax_core.worksites(id),
 active boolean NOT NULL DEFAULT false,
 direct_calendar boolean NOT NULL DEFAULT false,
 verified_at timestamptz,
 last_counter integer NOT NULL DEFAULT 0 CHECK(last_counter BETWEEN 0 AND 16777215)
);
CREATE TABLE timeax_core.nfc_calendar_open (
 membership_id uuid PRIMARY KEY REFERENCES timeax_core.memberships(id),
 id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 card_id uuid NOT NULL REFERENCES timeax_core.nfc_calendar_cards(id),
 start_at timestamptz NOT NULL
);
CREATE TABLE timeax_core.nfc_calendar_offers (
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 membership_id uuid NOT NULL REFERENCES timeax_core.memberships(id),
 session_digest text NOT NULL CHECK(session_digest ~ '^[0-9a-f]{64}$'),
 card_id uuid NOT NULL REFERENCES timeax_core.nfc_calendar_cards(id),
 action text NOT NULL CHECK(action IN ('start','end')),
 expected_open uuid,
 expires_at timestamptz NOT NULL
);
CREATE INDEX nfc_calendar_offers_expiry ON timeax_core.nfc_calendar_offers(expires_at);
ALTER TABLE timeax_core.nfc_calendar_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.nfc_calendar_open ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.nfc_calendar_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.nfc_calendar_cards,timeax_core.nfc_calendar_open,timeax_core.nfc_calendar_offers
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION timeax_api.nfc_calendar(p_issuer text,p_subject uuid,p_session text,p_cmd text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $clock$
DECLARE actor_id uuid; member_id uuid; card timeax_core.nfc_calendar_cards%ROWTYPE;
 offer timeax_core.nfc_calendar_offers%ROWTYPE; running timeax_core.nfc_calendar_open%ROWTYPE;
 v_card_id uuid; v_digest text; next_action text; v_counter int; at_time timestamptz;
 started timestamptz; finished timestamptz; workday date; end_day date; mins int;
 payload jsonb; shift_id uuid; event_id uuid; lease_end timestamptz;
BEGIN
 IF session_user<>'timeax_nfc_calendar_login' OR p_issuer IS NULL OR p_subject IS NULL OR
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
  INSERT INTO timeax_core.nfc_calendar_offers(digest,membership_id,session_digest,card_id,action,expected_open,expires_at)
   VALUES(v_digest,member_id,p_session,card.id,next_action,running.id,lease_end);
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
  INSERT INTO timeax_core.nfc_calendar_open(membership_id,card_id,start_at) VALUES(member_id,card.id,at_time);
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
 event_id:=gen_random_uuid();
 INSERT INTO timeax_core.timecard_shifts(organization_id,worksite_id,membership_id,local_date,start_at,end_at,data)
  VALUES(card.organization_id,card.worksite_id,member_id,workday,started,finished,payload) RETURNING id INTO shift_id;
 INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason)
  VALUES(shift_id,1,actor_id,event_id,
   jsonb_build_object('source','nfc-stationary-web','cardId',card.id,'startObservedAt',running.start_at,'endObservedAt',at_time,'presenceVerified',false),
   payload,'created through stationary NFC');
 DELETE FROM timeax_core.nfc_calendar_open w WHERE w.membership_id=member_id AND w.id=running.id;
 DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
 RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);
END
$clock$;
REVOKE ALL ON FUNCTION timeax_api.nfc_calendar(text,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- This check runs only on the explicit NFC mode, not on normal mode saves.
-- A pending or unverified physical card must never disable worker entry.
CREATE FUNCTION timeax_core.require_ready_stationary_card()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $guard$
BEGIN
 IF NEW.planned_time_mode IS DISTINCT FROM 'nfc_stationary' THEN RETURN NEW; END IF;
 IF NOT EXISTS (
   SELECT 1 FROM timeax_core.nfc_calendar_cards c
   JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.owner_organization_id=c.organization_id AND w.active
   WHERE c.organization_id=NEW.organization_id AND c.worksite_id=NEW.worksite_id
     AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL
 ) THEN
   RAISE EXCEPTION 'Stationary NFC card has not been verified' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END
$guard$;
REVOKE ALL ON FUNCTION timeax_core.require_ready_stationary_card() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER require_ready_stationary_card BEFORE INSERT OR UPDATE OF planned_time_mode
 ON timeax_core.agency_worksite_preferences FOR EACH ROW
 WHEN (NEW.planned_time_mode='nfc_stationary')
 EXECUTE FUNCTION timeax_core.require_ready_stationary_card();
COMMIT;
