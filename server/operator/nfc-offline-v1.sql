-- NFC-only additive deployment. Compatibility release accepting the exact old and new bridge hashes must be live first.
-- This transaction does not activate offline epochs, change hours, change card keys, or change billing.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='60s';
DO $precheck$ BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'Unexpected migration role/version';END IF;
 IF to_regclass('timeax_core.nfc_offline_epochs') IS NOT NULL OR to_regprocedure('timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb)') IS NOT NULL THEN RAISE EXCEPTION 'Offline schema already exists; stop';END IF;
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'81f2a81d7a6f3e44542489350c419c5f92e2409891c4ce9a94666c56498005c6' OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'13e1acff6d53de2dc59aa8d7f36964bb54fceea972c916b160819cf73f70014e' THEN RAISE EXCEPTION 'Unexpected NFC predecessor';END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('timeax_nfc_calendar_owner','timeax_nfc_bridge_owner') AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication)) OR (SELECT count(*) FROM pg_roles WHERE rolname IN ('timeax_nfc_calendar_owner','timeax_nfc_bridge_owner'))<>2 THEN RAISE EXCEPTION 'Unexpected NFC owner role';END IF;
 IF (SELECT count(*) FROM pg_auth_members m WHERE m.roleid IN ('timeax_nfc_calendar_owner'::regrole,'timeax_nfc_bridge_owner'::regrole) AND m.member='postgres'::regrole)<>2 OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid IN ('timeax_nfc_calendar_owner'::regrole,'timeax_nfc_bridge_owner'::regrole) AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)<>2 OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') OR has_schema_privilege('timeax_nfc_bridge_owner','timeax_api','CREATE') THEN RAISE EXCEPTION 'Unexpected existing owner lease; stop';END IF;
END $precheck$;
GRANT timeax_nfc_calendar_owner,timeax_nfc_bridge_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner,timeax_nfc_bridge_owner;
-- ISOLATED TEST DRAFT. Do not apply to production. No grants to API clients.
-- The live NFC reserve function must call consume_online_counter inside its
-- existing card row lock before updating last_counter; without that hook do
-- not enable any offline epochs. Test schema mirrors the card table columns
-- that this ledger needs. Review workflow/role grants are still separate.
CREATE TABLE timeax_core.nfc_offline_epochs (
 card_id uuid NOT NULL REFERENCES timeax_core.nfc_calendar_cards(id),
 generation timestamptz NOT NULL,
 baseline integer NOT NULL CHECK(baseline BETWEEN 0 AND 16777215),
 enabled_at timestamptz NOT NULL,
 disabled_at timestamptz,
 PRIMARY KEY(card_id,generation)
);
CREATE TABLE timeax_core.nfc_offline_consumed (
 card_id uuid NOT NULL,
 generation timestamptz NOT NULL,
 counter integer NOT NULL CHECK(counter BETWEEN 1 AND 16777215),
 source text NOT NULL CHECK(source IN ('online','offline')),
 online_member uuid,online_actor uuid,online_action text CHECK(online_action IN ('start','end')),
 online_offer text UNIQUE CHECK(online_offer ~ '^[0-9a-f]{64}$'),online_result_id uuid,
 offline_receipt_id uuid UNIQUE,offline_receipt_digest text,offline_receipt_observed timestamptz,
 CHECK((online_member IS NULL AND online_actor IS NULL AND online_action IS NULL AND online_offer IS NULL) OR (source='online' AND online_member IS NOT NULL AND online_actor IS NOT NULL AND online_action IS NOT NULL AND online_offer IS NOT NULL)),
 PRIMARY KEY(card_id,generation,counter),
 FOREIGN KEY(card_id,generation) REFERENCES timeax_core.nfc_offline_epochs(card_id,generation)
);
CREATE TABLE timeax_core.nfc_offline_pending (
 id uuid PRIMARY KEY,
 card_id uuid NOT NULL,
 generation timestamptz NOT NULL,
 counter integer NOT NULL,
 membership_id uuid NOT NULL,
 organization_id uuid NOT NULL,
 worksite_id uuid NOT NULL,
 actor_identity uuid NOT NULL,
 tap_digest text NOT NULL CHECK(tap_digest ~ '^[0-9a-f]{64}$'),
 action text NOT NULL CHECK(action IN ('start','end')),
 observed_at timestamptz NOT NULL,
 received_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'pending_review' CHECK(state IN ('pending_review','approved','rejected')),
 UNIQUE(card_id,generation,counter),
 FOREIGN KEY(card_id,generation,counter) REFERENCES timeax_core.nfc_offline_consumed(card_id,generation,counter)
);
CREATE INDEX nfc_offline_pending_scope ON timeax_core.nfc_offline_pending(organization_id,worksite_id,state,observed_at);
ALTER TABLE timeax_core.nfc_offline_epochs ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.nfc_offline_consumed ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.nfc_offline_pending ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.nfc_offline_epochs,timeax_core.nfc_offline_consumed,timeax_core.nfc_offline_pending FROM PUBLIC;

-- Operators seed an epoch only after live online replay hook is deployed and
-- tested; the same transaction locks the card and snapshots its high-water.
CREATE FUNCTION timeax_core.nfc_offline_enable_epoch(p_card uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE c timeax_core.nfc_calendar_cards%ROWTYPE;
BEGIN
 SELECT * INTO c FROM timeax_core.nfc_calendar_cards WHERE id=p_card AND active AND direct_calendar AND verified_at IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO timeax_core.nfc_offline_epochs(card_id,generation,baseline,enabled_at) VALUES(c.id,c.verified_at,c.last_counter,clock_timestamp()) ON CONFLICT(card_id,generation) DO UPDATE SET baseline=greatest(timeax_core.nfc_offline_epochs.baseline,EXCLUDED.baseline),enabled_at=EXCLUDED.enabled_at,disabled_at=NULL WHERE timeax_core.nfc_offline_epochs.disabled_at IS NOT NULL;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION timeax_core.nfc_offline_enable_epoch(uuid) FROM PUBLIC;

CREATE FUNCTION timeax_core.nfc_offline_consume_online_counter(p_card uuid,p_counter integer,p_member uuid DEFAULT NULL,p_actor uuid DEFAULT NULL,p_action text DEFAULT NULL,p_offer text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE c timeax_core.nfc_calendar_cards%ROWTYPE; e timeax_core.nfc_offline_epochs%ROWTYPE;
BEGIN
 SELECT * INTO c FROM timeax_core.nfc_calendar_cards WHERE id=p_card AND active AND direct_calendar AND verified_at IS NOT NULL FOR UPDATE;
 IF NOT FOUND OR p_counter IS NULL OR p_counter<=c.last_counter OR p_counter>16777215 THEN RETURN false; END IF;
 SELECT * INTO e FROM timeax_core.nfc_offline_epochs WHERE card_id=c.id AND generation=c.verified_at;
 IF NOT FOUND OR e.disabled_at IS NOT NULL THEN RETURN true; END IF; -- ordinary online path unchanged on non-enabled card
 IF p_member IS NOT NULL OR p_actor IS NOT NULL OR p_action IS NOT NULL OR p_offer IS NOT NULL THEN
  IF p_member IS NULL OR p_actor IS NULL OR COALESCE(p_action,'') NOT IN ('start','end') OR COALESCE(p_offer,'')!~'^[0-9a-f]{64}$' THEN RETURN false;END IF;
 END IF;
 INSERT INTO timeax_core.nfc_offline_consumed(card_id,generation,counter,source,online_member,online_actor,online_action,online_offer) VALUES(c.id,c.verified_at,p_counter,'online',p_member,p_actor,p_action,p_offer) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION timeax_core.nfc_offline_consume_online_counter(uuid,integer,uuid,uuid,text,text) FROM PUBLIC;

-- Call under the same card and worker locks in the existing online transaction.
-- A reservation with no enabled epoch existed before rollout and stays normal.
CREATE FUNCTION timeax_core.nfc_offline_online_can_record(p_card uuid,p_member uuid,p_actor uuid,p_offer text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE x timeax_core.nfc_offline_consumed%ROWTYPE;
BEGIN
 SELECT * INTO x FROM timeax_core.nfc_offline_consumed WHERE online_offer=p_offer FOR UPDATE;
 IF NOT FOUND THEN RETURN true;END IF;
 RETURN x.card_id=p_card AND x.online_member=p_member AND x.online_actor=p_actor AND x.online_result_id IS NULL AND NOT EXISTS(SELECT 1 FROM timeax_core.nfc_offline_pending p WHERE p.card_id=x.card_id AND p.generation=x.generation AND p.counter=x.counter);
END $$;
REVOKE ALL ON FUNCTION timeax_core.nfc_offline_online_can_record(uuid,uuid,uuid,text) FROM PUBLIC;
CREATE FUNCTION timeax_core.nfc_offline_online_committed(p_card uuid,p_member uuid,p_actor uuid,p_offer text,p_result uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF p_result IS NULL THEN RAISE EXCEPTION 'Missing online NFC result';END IF;
 UPDATE timeax_core.nfc_offline_consumed SET online_result_id=p_result WHERE online_offer=p_offer AND card_id=p_card AND online_member=p_member AND online_actor=p_actor AND online_result_id IS NULL;
END $$;
REVOKE ALL ON FUNCTION timeax_core.nfc_offline_online_committed(uuid,uuid,uuid,text,uuid) FROM PUBLIC;

-- This function is a *private ledger write*, not an authenticated API. Its
-- caller must first resolve and lock the exact verified worker/session,
-- assignment, card/site scope and historical grant under canonical locks.
-- Never grant this function to the general web login or public client roles.
CREATE FUNCTION timeax_core.nfc_offline_enqueue_verified(
 p_id uuid,p_card uuid,p_counter integer,p_member uuid,p_org uuid,p_site uuid,p_actor uuid,p_digest text,p_action text,p_observed timestamptz,p_issued timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE c timeax_core.nfc_calendar_cards%ROWTYPE; e timeax_core.nfc_offline_epochs%ROWTYPE; old timeax_core.nfc_offline_pending%ROWTYPE; consumed timeax_core.nfc_offline_consumed%ROWTYPE; t timestamptz:=clock_timestamp();
BEGIN
 IF p_id IS NULL OR p_member IS NULL OR p_actor IS NULL OR p_org IS NULL OR p_site IS NULL OR p_counter IS NULL OR p_counter NOT BETWEEN 1 AND 16777215 OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR coalesce(p_action,'') NOT IN ('start','end') OR p_observed IS NULL OR p_issued IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO c FROM timeax_core.nfc_calendar_cards WHERE id=p_card AND organization_id=p_org AND worksite_id=p_site AND active AND direct_calendar AND verified_at IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO e FROM timeax_core.nfc_offline_epochs WHERE card_id=c.id AND generation=c.verified_at;
 IF NOT FOUND OR e.disabled_at IS NOT NULL OR p_counter<=e.baseline OR p_observed<e.enabled_at OR p_observed<p_issued-interval '60 seconds' OR p_observed>p_issued+interval '3 days' OR p_observed>t+interval '60 seconds' OR p_observed<t-interval '7 days' THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('nfc-offline-event/'||p_id,0));
 SELECT * INTO old FROM timeax_core.nfc_offline_pending WHERE id=p_id;
 IF FOUND THEN
  IF old.card_id=c.id AND old.generation=c.verified_at AND old.counter=p_counter AND old.membership_id=p_member AND old.organization_id=p_org AND old.worksite_id=p_site AND old.actor_identity=p_actor AND old.tap_digest=p_digest AND old.action=p_action AND old.observed_at=p_observed THEN
   RETURN jsonb_build_object('id',p_id,'state','pending_review');
  END IF;
  RETURN NULL;
 END IF;
 SELECT * INTO consumed FROM timeax_core.nfc_offline_consumed WHERE offline_receipt_id=p_id;
 IF FOUND THEN
  IF consumed.card_id=c.id AND consumed.generation=c.verified_at AND consumed.counter=p_counter AND consumed.online_member=p_member AND consumed.online_actor=p_actor AND consumed.online_action=p_action AND consumed.offline_receipt_digest=p_digest AND consumed.offline_receipt_observed=p_observed AND consumed.online_result_id IS NOT NULL THEN RETURN jsonb_build_object('id',p_id,'state','already_recorded');END IF;
  RETURN NULL;
 END IF;
 -- A request may have lost the network after an online reservation or
 -- after that same reservation committed. Reconcile only exact verified
 -- card/counter/member/actor/action. Never accept another worker's proof.
 SELECT * INTO consumed FROM timeax_core.nfc_offline_consumed WHERE card_id=c.id AND generation=c.verified_at AND counter=p_counter FOR UPDATE;
 IF FOUND THEN
  IF consumed.source<>'online' OR consumed.online_member IS DISTINCT FROM p_member OR consumed.online_actor IS DISTINCT FROM p_actor OR consumed.online_action IS DISTINCT FROM p_action THEN RETURN NULL;END IF;
  IF consumed.online_result_id IS NOT NULL THEN
   IF consumed.offline_receipt_id IS NULL THEN
    IF EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.offline_receipt_id=p_id) THEN RETURN NULL;END IF;
    UPDATE timeax_core.nfc_offline_consumed SET offline_receipt_id=p_id,offline_receipt_digest=p_digest,offline_receipt_observed=p_observed WHERE card_id=c.id AND generation=c.verified_at AND counter=p_counter;
   ELSIF consumed.offline_receipt_id<>p_id OR consumed.offline_receipt_digest IS DISTINCT FROM p_digest OR consumed.offline_receipt_observed IS DISTINCT FROM p_observed THEN RETURN NULL;
   END IF;
   RETURN jsonb_build_object('id',p_id,'state','already_recorded');
  END IF;
  IF EXISTS(SELECT 1 FROM timeax_core.nfc_offline_pending q WHERE q.card_id=c.id AND q.generation=c.verified_at AND q.counter=p_counter) THEN RETURN NULL;END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.offline_receipt_id=p_id) THEN RETURN NULL;END IF;
  INSERT INTO timeax_core.nfc_offline_consumed(card_id,generation,counter,source) VALUES(c.id,c.verified_at,p_counter,'offline') ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN NULL;END IF;
 END IF;
 INSERT INTO timeax_core.nfc_offline_pending(id,card_id,generation,counter,membership_id,organization_id,worksite_id,actor_identity,tap_digest,action,observed_at,received_at)
 VALUES(p_id,c.id,c.verified_at,p_counter,p_member,p_org,p_site,p_actor,p_digest,p_action,p_observed,t);
 RETURN jsonb_build_object('id',p_id,'state','pending_review');
END $$;
REVOKE ALL ON FUNCTION timeax_core.nfc_offline_enqueue_verified(uuid,uuid,integer,uuid,uuid,uuid,uuid,text,text,timestamptz,timestamptz) FROM PUBLIC;

-- Opt-in is separate from changing a physical card. A disabled/reused epoch
-- is never made eligible until its current high-water and enable time are set.
CREATE TABLE timeax_core.nfc_offline_control(singleton boolean PRIMARY KEY CHECK(singleton),enabled boolean NOT NULL DEFAULT false);
INSERT INTO timeax_core.nfc_offline_control VALUES(true,false);
ALTER TABLE timeax_core.nfc_offline_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.nfc_offline_control FROM PUBLIC;
CREATE FUNCTION timeax_core.nfc_offline_card_epoch_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.verified_at IS DISTINCT FROM NEW.verified_at OR NOT NEW.active OR NOT NEW.direct_calendar) THEN
  UPDATE timeax_core.nfc_offline_epochs SET disabled_at=COALESCE(disabled_at,clock_timestamp()) WHERE card_id=OLD.id AND generation=OLD.verified_at;
 END IF;
 IF NEW.active AND NEW.direct_calendar AND NEW.verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_control WHERE singleton AND enabled) THEN
  PERFORM timeax_core.nfc_offline_enable_epoch(NEW.id);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION timeax_core.nfc_offline_card_epoch_trigger() FROM PUBLIC;
CREATE TRIGGER nfc_offline_card_epoch AFTER INSERT OR UPDATE OF active,direct_calendar,verified_at ON timeax_core.nfc_calendar_cards FOR EACH ROW EXECUTE FUNCTION timeax_core.nfc_offline_card_epoch_trigger();

-- ISOLATED CANDIDATE. Do not apply without reviewing exact live ownership,
-- grants/RLS, online reserve hook, card epoch lifecycle and review writer.
-- Additive ingress only; never writes hours or changes an existing shift.
CREATE FUNCTION timeax_api.nfc_offline_ingress(p_issuer text,p_subject uuid,p_session text,p_cmd text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; member_id uuid; site_owner uuid; card timeax_core.nfc_calendar_cards%ROWTYPE;
 own_factory boolean; connected boolean; at_time timestamptz:=clock_timestamp(); observed timestamptz; issued timestamptz; placement_id uuid;
 counter_value integer; event_id uuid; selected_card uuid;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR
    COALESCE(p_session,'') !~ '^[0-9a-f]{64}$' OR COALESCE(p_cmd,'') NOT IN ('prepare','submit') OR
    jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>512 THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i
 JOIN timeax_core.identity_issuers ii ON ii.issuer=i.issuer
 JOIN timeax_core.web_sessions ws ON ws.subject=p_subject AND ws.token_digest=p_session
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active AND ii.active AND ws.expires_at>at_time FOR SHARE OF i,ii,ws;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM timeax_core.worker_terms_receipts r WHERE r.user_id=p_subject AND r.document_version='2026-11-27'
 AND r.document_sha256='fb3399d1d8a5a9334310091bc247b810e189bbd92a7b2b682be890c099f2559e' FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_cmd='prepare' THEN
  IF p_input<>'{}'::jsonb THEN RETURN NULL; END IF;
  -- Only prepare on users with at least one current exact eligible NFC site.
  -- The signed preparation ticket is not a site grant: submit repeats checks.
  RETURN jsonb_build_object('eligible',EXISTS(
   SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id
   JOIN timeax_core.worksite_membership_grants g ON g.organization_id=o.id AND g.membership_id=m.id AND g.state='active'
   JOIN timeax_core.nfc_calendar_cards c ON c.organization_id=o.id AND c.worksite_id=g.worksite_id AND c.active AND c.direct_calendar
   JOIN timeax_core.nfc_offline_epochs e ON e.card_id=c.id AND e.generation=c.verified_at AND e.disabled_at IS NULL
   JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.active
   WHERE m.identity_id=actor AND m.role='worker' AND m.state='active' AND o.state='active' AND g.valid_from<=at_time AND (g.valid_until IS NULL OR g.valid_until>at_time)
   AND ((o.kind='factory' AND w.owner_organization_id=o.id AND EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_nfc_sites p WHERE p.factory_id=o.id AND p.worksite_id=w.id AND p.enabled))
    OR (o.kind='agency' AND EXISTS(SELECT 1 FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=o.id AND p.worksite_id=w.id AND p.planned_time_mode='nfc_stationary')
     AND (w.owner_organization_id=o.id OR (timeax_core.connected_nfc_site(w.id,o.id,true) AND EXISTS(
      SELECT 1 FROM timeax_core.factory_worker_placements fp WHERE fp.worksite_id=w.id AND fp.agency_id=o.id AND fp.membership_id=m.id AND fp.state='approved' AND fp.starts_at<=at_time)))))));
 END IF;
 IF NOT(p_input ?& ARRAY['id','cardId','counter','tapDigest','action','observedAt','issuedAt']) OR
   (p_input-ARRAY['id','cardId','counter','tapDigest','action','observedAt','issuedAt'])<>'{}'::jsonb OR
   coalesce(p_input->>'tapDigest','') !~ '^[0-9a-f]{64}$' OR coalesce(p_input->>'action','') NOT IN ('start','end') OR
   jsonb_typeof(p_input->'counter') IS DISTINCT FROM 'number' OR p_input->>'counter' !~ '^[1-9][0-9]{0,7}$' OR
   jsonb_typeof(p_input->'observedAt') IS DISTINCT FROM 'number' OR p_input->>'observedAt' !~ '^[0-9]{13}$' OR
   jsonb_typeof(p_input->'issuedAt') IS DISTINCT FROM 'number' OR p_input->>'issuedAt' !~ '^[0-9]{13}$' THEN RETURN NULL; END IF;
 BEGIN
  event_id:=(p_input->>'id')::uuid;selected_card:=(p_input->>'cardId')::uuid;counter_value:=(p_input->>'counter')::integer;
  observed:=to_timestamp((p_input->>'observedAt')::double precision/1000);issued:=to_timestamp((p_input->>'issuedAt')::double precision/1000);
 EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR datetime_field_overflow THEN RETURN NULL; END;
 IF event_id IS NULL OR selected_card IS NULL OR counter_value>16777215 OR observed>at_time+interval '60 seconds' OR observed<at_time-interval '7 days' THEN RETURN NULL; END IF;
 SELECT c.* INTO card FROM timeax_core.nfc_calendar_cards c WHERE c.id=selected_card AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT o.kind='factory' INTO own_factory FROM timeax_core.organizations o WHERE o.id=card.organization_id;
 IF own_factory THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||card.organization_id,0)); END IF;
 SELECT m.id,w.owner_organization_id INTO member_id,site_owner FROM timeax_core.memberships m
 JOIN timeax_core.organizations o ON o.id=m.organization_id
 JOIN timeax_core.worksites w ON w.id=card.worksite_id AND (w.owner_organization_id=o.id OR (NOT own_factory AND timeax_core.connected_nfc_site(w.id,o.id,false)))
 WHERE m.organization_id=card.organization_id AND m.identity_id=actor AND m.role='worker' AND m.state='active'
 AND o.kind=CASE WHEN own_factory THEN 'factory' ELSE 'agency' END AND o.state='active' AND w.active FOR SHARE OF m,o,w;
 IF NOT FOUND THEN RETURN NULL; END IF;
 connected:=site_owner<>card.organization_id;
 IF connected THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||card.worksite_id,0)); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||card.worksite_id,0));
 IF connected AND NOT timeax_core.connected_nfc_site(card.worksite_id,card.organization_id,true) THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||member_id,0));
 -- Exact current mode and historical assignment at the claimed capture time.
 -- An ended grant can be submitted only while its membership remains active;
 -- canonical review must recheck overlap and closed periods separately.
 IF own_factory THEN
  PERFORM 1 FROM timeax_core.factory_own_staff_nfc_sites p WHERE p.factory_id=card.organization_id AND p.worksite_id=card.worksite_id AND p.enabled;
 ELSE
  PERFORM 1 FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=card.organization_id AND p.worksite_id=card.worksite_id AND p.planned_time_mode='nfc_stationary' FOR SHARE;
 END IF;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=card.organization_id AND g.worksite_id=card.worksite_id AND g.membership_id=member_id AND g.state='active'
 AND g.valid_from<=observed AND (g.valid_until IS NULL OR observed<g.valid_until) FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF connected THEN
  SELECT p.id INTO placement_id FROM timeax_core.factory_worker_placements p WHERE p.worksite_id=card.worksite_id AND p.agency_id=card.organization_id AND p.membership_id=member_id AND p.state='approved' AND p.starts_at<=date_trunc('minute',observed) FOR SHARE OF p;
  IF NOT FOUND OR NOT COALESCE((SELECT e.action='approve-placement' AND e.created_at<=observed FROM timeax_core.factory_timecard_events e WHERE e.worksite_id=card.worksite_id AND e.result->>'id'=placement_id::text AND e.action IN ('approve-placement','revoke-placement') ORDER BY e.created_at DESC,e.id DESC LIMIT 1),false) THEN RETURN NULL; END IF;
 END IF;
 RETURN timeax_core.nfc_offline_enqueue_verified(event_id,card.id,counter_value,member_id,card.organization_id,card.worksite_id,actor,p_input->>'tapDigest',p_input->>'action',observed,issued);
END $$;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb) FROM PUBLIC;
-- Production ownership and bridge-only EXECUTE grants must be reviewed first.

-- ISOLATED candidate. Requires final least-privilege ownership and RLS review,
-- authenticated bridge/UI integration, review list/status, and production
-- compatibility tests. Do not execute against production as-is.
ALTER TABLE timeax_core.nfc_offline_pending ADD COLUMN reviewed_by uuid,
 ADD COLUMN reviewed_at timestamptz, ADD COLUMN canonical_shift_id uuid,
 ADD COLUMN canonical_kind text CHECK(canonical_kind IN ('internal','connected','own-factory')),
 ADD COLUMN paired_start_id uuid;

CREATE FUNCTION timeax_api.nfc_offline_decide(p_issuer text,p_subject uuid,p_session text,p_org uuid,p_cmd text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; reviewer uuid; org_kind text; site_owner uuid; worker uuid; end_id uuid; start_id uuid;
 e timeax_core.nfc_offline_pending%ROWTYPE; s timeax_core.nfc_offline_pending%ROWTYPE;
 opened timeax_core.nfc_calendar_open%ROWTYPE; missing_id uuid; missing_start timestamptz;
 c timeax_core.nfc_calendar_cards%ROWTYPE; connected boolean; own_factory boolean; new_shift_id uuid; kind text;
 raw_start timestamptz; raw_end timestamptz; started timestamptz; finished timestamptz; t timestamptz:=clock_timestamp();
 d date; end_day date; mins integer; data jsonb; audit jsonb; shift_state text;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR p_org IS NULL OR
    COALESCE(p_session,'') !~ '^[a-f0-9]{64}$' OR COALESCE(p_cmd,'') NOT IN ('approve','reject') OR
    jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>512 THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>t
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active FOR SHARE OF i,j,w;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT m.id,o.kind INTO reviewer,org_kind FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.state='active'
 WHERE m.identity_id=actor AND m.organization_id=p_org AND m.state='active' AND
 ((o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin')) FOR SHARE OF m,o;
 IF NOT FOUND THEN RETURN NULL; END IF;
 own_factory:=org_kind='factory';
 IF p_cmd='reject' THEN
  IF NOT(p_input?'id') OR (p_input-'id')<>'{}'::jsonb THEN RETURN NULL; END IF;
  BEGIN end_id:=(p_input->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN RETURN NULL; END;
 ELSE
  IF NOT(p_input ?& ARRAY['startId','startSource','endId']) OR (p_input-ARRAY['startId','startSource','endId'])<>'{}'::jsonb OR
     COALESCE(p_input->>'startSource','') NOT IN ('offline','online') THEN RETURN NULL; END IF;
  BEGIN end_id:=(p_input->>'endId')::uuid;start_id:=(p_input->>'startId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;END;
  IF end_id IS NULL OR start_id IS NULL OR end_id=start_id THEN RETURN NULL; END IF;
 END IF;
 -- Find exact reviewer-owned scope first. Lock card before the canonical
 -- site/worker lane in the same order as the live NFC calendar path.
 SELECT * INTO e FROM timeax_core.nfc_offline_pending WHERE id=end_id AND organization_id=p_org;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO c FROM timeax_core.nfc_calendar_cards WHERE id=e.card_id AND organization_id=p_org AND worksite_id=e.worksite_id FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF own_factory THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||p_org,0)); END IF;
 SELECT w.owner_organization_id INTO site_owner FROM timeax_core.worksites w WHERE w.id=e.worksite_id AND w.active FOR SHARE;
 IF NOT FOUND OR (own_factory AND site_owner<>p_org) THEN RETURN NULL; END IF;
 connected:=site_owner<>p_org;
 IF connected THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||e.worksite_id,0)); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||e.worksite_id,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||e.membership_id,0));
 SELECT * INTO e FROM timeax_core.nfc_offline_pending WHERE id=end_id AND organization_id=p_org;
 IF NOT FOUND THEN RETURN NULL; END IF;
 t:=clock_timestamp();
 IF p_cmd='reject' THEN
  IF e.state='rejected' THEN RETURN jsonb_build_object('id',e.id,'state','rejected'); END IF;
  IF e.state<>'pending_review' THEN RETURN NULL; END IF;
  UPDATE timeax_core.nfc_offline_pending SET state='rejected',reviewed_by=reviewer,reviewed_at=t WHERE id=e.id;
  RETURN jsonb_build_object('id',e.id,'state','rejected');
 END IF;
 IF e.state='approved' THEN
  IF e.paired_start_id=start_id AND e.canonical_shift_id IS NOT NULL THEN RETURN jsonb_build_object('id',e.id,'state','approved','shiftId',e.canonical_shift_id); END IF;
  RETURN NULL;
 END IF;
 IF e.state<>'pending_review' OR e.action<>'end' THEN RETURN NULL; END IF;
 SELECT m.id INTO worker FROM timeax_core.memberships m WHERE m.id=e.membership_id AND m.organization_id=p_org AND m.role='worker' AND m.state='active' AND m.identity_id=e.actor_identity FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 raw_end:=e.observed_at;
 IF p_input->>'startSource'='offline' THEN
  SELECT * INTO s FROM timeax_core.nfc_offline_pending WHERE id=start_id AND organization_id=p_org AND worksite_id=e.worksite_id AND membership_id=worker AND card_id=e.card_id AND generation=e.generation AND actor_identity=e.actor_identity AND action='start' AND state='pending_review' FOR UPDATE;
  IF NOT FOUND OR s.counter>=e.counter THEN RETURN NULL; END IF;
  raw_start:=s.observed_at;
 ELSE
  SELECT * INTO opened FROM timeax_core.nfc_calendar_open x WHERE x.id=start_id AND x.membership_id=worker AND x.card_id=e.card_id FOR UPDATE;
  IF FOUND THEN raw_start:=opened.start_at;
  ELSE SELECT x.open_id,x.started_at INTO missing_id,missing_start FROM timeax_core.nfc_missing_ends x WHERE x.open_id=start_id AND x.membership_id=worker AND x.card_id=e.card_id AND x.worksite_id=e.worksite_id AND x.review_state IN ('needs-end','submitted') FOR UPDATE;
   IF NOT FOUND THEN RETURN NULL; END IF;raw_start:=missing_start;
  END IF;
 END IF;
 started:=date_trunc('minute',raw_start);finished:=date_trunc('minute',raw_end);
 d:=(started AT TIME ZONE 'Europe/Warsaw')::date;end_day:=(finished AT TIME ZONE 'Europe/Warsaw')::date;
 mins:=floor(extract(epoch FROM finished-started)/60)::integer;
 IF raw_start>=raw_end OR raw_end>t OR mins NOT BETWEEN 1 AND 1440 OR end_day>d+1 OR to_char(started AT TIME ZONE 'Europe/Warsaw','HH24:MI')=to_char(finished AT TIME ZONE 'Europe/Warsaw','HH24:MI') THEN RETURN NULL; END IF;
 -- A reviewer must resolve ambiguous local marks separately, never auto-pair
 -- overlapping shifts or silently ignore another observed start/end.
 IF EXISTS(SELECT 1 FROM timeax_core.nfc_offline_pending p WHERE p.membership_id=worker AND p.state='pending_review' AND p.id NOT IN (start_id,end_id) AND p.observed_at BETWEEN raw_start AND raw_end) THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=p_org AND g.worksite_id=e.worksite_id AND g.membership_id=worker AND g.state='active' AND g.valid_from<=raw_start AND (g.valid_until IS NULL OR raw_end<=g.valid_until)) THEN RETURN NULL; END IF;
 IF connected AND (NOT timeax_core.connected_nfc_site(e.worksite_id,p_org,false) OR NOT EXISTS(
 SELECT 1 FROM timeax_core.factory_worker_placements fp WHERE fp.worksite_id=e.worksite_id AND fp.agency_id=p_org AND fp.membership_id=worker AND fp.state='approved' AND fp.starts_at<=started AND COALESCE((SELECT ev.action='approve-placement' AND ev.created_at<=raw_start FROM timeax_core.factory_timecard_events ev WHERE ev.worksite_id=e.worksite_id AND ev.result->>'id'=fp.id::text AND ev.action IN ('approve-placement','revoke-placement') ORDER BY ev.created_at DESC,ev.id DESC LIMIT 1),false))) THEN RETURN NULL; END IF;
 IF (NOT connected AND NOT own_factory AND EXISTS(SELECT 1 FROM timeax_core.internal_timecards x WHERE x.organization_id=p_org AND x.worksite_id=e.worksite_id AND x.date_from<=end_day AND x.date_to>=d)) OR
 (connected AND (timeax_core.factory_receipt_locks_shift(e.worksite_id,p_org,d,NULL::uuid) OR timeax_core.factory_receipt_locks_shift(e.worksite_id,p_org,end_day,NULL::uuid))) THEN RETURN NULL; END IF;
 IF own_factory AND timeax_core.factory_own_staff_nfc_admit(p_org,e.worksite_id,worker,started,finished) IS DISTINCT FROM 'allowed' THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts x WHERE x.membership_id=worker AND x.cancelled_at IS NULL AND x.start_at<finished AND x.end_at>started)
 OR EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts x WHERE x.membership_id=worker AND x.cancelled_at IS NULL AND x.start_at<finished AND x.end_at>started)
 OR EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_open x WHERE x.membership_id=worker AND x.id IS DISTINCT FROM opened.id AND x.start_at<finished)
 OR EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests x WHERE x.worker_id=worker AND x.agency_id=p_org AND x.state='pending' AND x.input->'data'->>'localDate' IN (d::text,end_day::text)) THEN RETURN NULL; END IF;
 -- Client time is not a trusted online NFC observation. Preserve it as
 -- reviewed-offline metadata, without forging nfcTaps or presenceVerified.
 data:=jsonb_build_object('localDate',d::text,'startTime',to_char(started AT TIME ZONE 'Europe/Warsaw','HH24:MI'),'endTime',to_char(finished AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
 'startAt',to_char(started AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'endAt',to_char(finished AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'timeZone','Europe/Warsaw',
 'grossMinutes',mins,'paidMinutes',mins,'breakMinutes',0,'breakTreatment','unpaid','breakStatus','not-reported','comment','',
 'nfcOffline',jsonb_build_object('startAt',raw_start,'endAt',raw_end,'startSource',p_input->>'startSource','reviewedAt',t,'confirmedByReviewer',true));
 audit:=jsonb_build_object('source','reviewed-offline-nfc','startId',start_id,'endId',end_id,'cardId',e.card_id,'presenceVerified',false,'nfcOffline',data->'nfcOffline');
 IF own_factory THEN
  kind:='own-factory';
  -- Own factory's usual NFC output remains pending for its normal payroll
  -- approval. Do not turn a client-reported timestamp into issued pay.
  INSERT INTO timeax_core.factory_own_staff_shifts(id,factory_id,worksite_id,member_id,work_day,started_at,ended_at,data,status,revision,source)
  VALUES(end_id,p_org,e.worksite_id,worker,d,started,finished,data,'pending',1,'nfc') RETURNING id INTO new_shift_id;
 ELSIF connected THEN
  kind:='connected';shift_state:='needs-review';
  -- Keep the factory-side review/presence path for a delayed mark.
  INSERT INTO timeax_core.factory_timecard_shifts(worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision,created_at)
  VALUES(e.worksite_id,p_org,worker,d,started,finished,data,'self',shift_state,1,t) RETURNING id INTO new_shift_id;
  INSERT INTO timeax_core.factory_timecard_events(worksite_id,shift_id,actor_identity,operation_id,action,input,result,before_record,after_record)
  VALUES(e.worksite_id,new_shift_id,actor,end_id,'create',audit,jsonb_build_object('id',new_shift_id,'revision',1,'state',shift_state),NULL,
    jsonb_build_object('id',new_shift_id,'worksite_id',e.worksite_id,'agency_id',p_org,'membership_id',worker,'local_date',d,'start_at',started,'end_at',finished,'data',data,'source','self','state',shift_state,'revision',1,'created_at',t));
 ELSE
  kind:='internal';
  INSERT INTO timeax_core.timecard_shifts(organization_id,worksite_id,membership_id,local_date,start_at,end_at,data) VALUES(p_org,e.worksite_id,worker,d,started,finished,data) RETURNING id INTO new_shift_id;
  INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason) VALUES(new_shift_id,1,actor,end_id,audit,data,'reviewed offline NFC');
 END IF;
 IF opened.id IS NOT NULL THEN DELETE FROM timeax_core.nfc_calendar_open x WHERE x.id=opened.id AND x.membership_id=worker; END IF;
 IF missing_id IS NOT NULL THEN UPDATE timeax_core.nfc_missing_ends SET review_state='approved',reviewer_id=reviewer,reviewed_at=t,reviewed_end=finished,shift_id=new_shift_id WHERE open_id=missing_id; END IF;
 UPDATE timeax_core.nfc_offline_pending p SET state='approved',reviewed_by=reviewer,reviewed_at=t,canonical_shift_id=new_shift_id,canonical_kind=kind,paired_start_id=start_id
 WHERE p.id=end_id OR (s.id IS NOT NULL AND p.id=s.id);
 RETURN jsonb_build_object('id',e.id,'state','approved','shiftId',new_shift_id);
END $$;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb) FROM PUBLIC;

-- ISOLATED candidate, grant execution only through reviewed bridge.
CREATE FUNCTION timeax_api.nfc_offline_status(p_issuer text,p_subject uuid,p_session text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR COALESCE(p_session,'')!~'^[a-f0-9]{64}$' OR
 jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR (p_input-'ids')<>'{}'::jsonb OR jsonb_typeof(p_input->'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'ids')>12 OR
 EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'ids') x WHERE jsonb_typeof(x) IS DISTINCT FROM 'string' OR trim(both '"' from x::text)!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$') THEN RETURN NULL;END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp() WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active;
 IF NOT FOUND THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('items',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'state',p.state)) FROM timeax_core.nfc_offline_pending p WHERE p.actor_identity=actor AND p.id IN (SELECT value::uuid FROM jsonb_array_elements_text(p_input->'ids'))),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_status(text,uuid,text,jsonb) FROM PUBLIC;

CREATE FUNCTION timeax_api.nfc_offline_review_list(p_issuer text,p_subject uuid,p_session text,p_org uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; member_id uuid; member_role text; admin boolean;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR p_org IS NULL OR COALESCE(p_session,'') !~ '^[a-f0-9]{64}$' OR p_input IS DISTINCT FROM '{}'::jsonb THEN RETURN NULL;END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp() WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT m.id,m.role INTO member_id,member_role FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.state='active'
 WHERE m.identity_id=actor AND m.organization_id=p_org AND m.state='active' AND (m.role='worker' OR (o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin'));
 IF NOT FOUND THEN RETURN NULL;END IF;
 admin:=member_role IN ('agency_admin','factory_admin');
 RETURN jsonb_build_object('role',member_role,'pendingCount',(SELECT count(*) FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.state='pending_review' AND (admin OR p.membership_id=member_id)),
 'items',COALESCE((SELECT jsonb_agg(q.item ORDER BY q.sort_group,q.observed,q.id) FROM (
  SELECT p.id,p.observed_at observed,CASE WHEN p.state='pending_review' THEN 0 ELSE 1 END sort_group,jsonb_build_object('id',p.id,'memberId',p.membership_id,'siteId',p.worksite_id,'cardId',p.card_id,'generation',p.generation,'site',w.name,'action',p.action,'observedAt',p.observed_at,'state',p.state,'source','offline') item
   FROM timeax_core.nfc_offline_pending p JOIN timeax_core.worksites w ON w.id=p.worksite_id
   WHERE p.organization_id=p_org AND (admin OR p.membership_id=member_id) AND (p.state='pending_review' OR p.reviewed_at>clock_timestamp()-interval '7 days')
  UNION ALL
  SELECT x.id,x.start_at,0,jsonb_build_object('id',x.id,'memberId',x.membership_id,'siteId',c.worksite_id,'cardId',c.id,'generation',c.verified_at,'site',w.name,'action','start','observedAt',x.start_at,'state','pending_review','source','online')
   FROM timeax_core.nfc_calendar_open x JOIN timeax_core.nfc_calendar_cards c ON c.id=x.card_id AND c.organization_id=p_org JOIN timeax_core.worksites w ON w.id=c.worksite_id
   WHERE admin AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.membership_id=x.membership_id AND p.card_id=x.card_id AND p.action='end' AND p.state='pending_review' AND p.observed_at>x.start_at AND p.observed_at<=x.start_at+interval '24 hours')
  UNION ALL
  SELECT x.open_id,x.started_at,0,jsonb_build_object('id',x.open_id,'memberId',x.membership_id,'siteId',x.worksite_id,'cardId',c.id,'generation',c.verified_at,'site',w.name,'action','start','observedAt',x.started_at,'state','pending_review','source','online')
   FROM timeax_core.nfc_missing_ends x JOIN timeax_core.nfc_calendar_cards c ON c.id=x.card_id AND c.organization_id=p_org JOIN timeax_core.worksites w ON w.id=x.worksite_id
   WHERE admin AND x.review_state IN ('needs-end','submitted') AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.membership_id=x.membership_id AND p.card_id=x.card_id AND p.action='end' AND p.state='pending_review' AND p.observed_at>x.started_at AND p.observed_at<=x.started_at+interval '24 hours')
  ORDER BY sort_group,observed,id LIMIT 100
 )q),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb) FROM PUBLIC;

-- DRAFT ONLY. Apply as part of tested transaction after tables/functions are
-- present; production schema introspection on Dec 24 checked these columns,
-- ownership and pre-existing policies. Keep login role grants unchanged.
REVOKE ALL ON timeax_core.nfc_offline_epochs,timeax_core.nfc_offline_consumed,timeax_core.nfc_offline_pending,timeax_core.nfc_offline_control FROM PUBLIC,anon,authenticated,service_role,timeax_timecards_login,timeax_nfc_calendar_login;
GRANT SELECT ON timeax_core.nfc_offline_epochs TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_epoch_read ON timeax_core.nfc_offline_epochs FOR SELECT TO timeax_nfc_calendar_owner USING(true);
GRANT SELECT,INSERT,UPDATE(online_result_id,offline_receipt_id,offline_receipt_digest,offline_receipt_observed) ON timeax_core.nfc_offline_consumed TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_consumed_read ON timeax_core.nfc_offline_consumed FOR SELECT TO timeax_nfc_calendar_owner USING(true);
CREATE POLICY nfc_offline_consumed_insert ON timeax_core.nfc_offline_consumed FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(online_result_id IS NULL AND offline_receipt_id IS NULL AND offline_receipt_digest IS NULL AND offline_receipt_observed IS NULL);
CREATE POLICY nfc_offline_consumed_receipt ON timeax_core.nfc_offline_consumed FOR UPDATE TO timeax_nfc_calendar_owner USING(source='online') WITH CHECK(source='online');
GRANT SELECT,INSERT,UPDATE(state,reviewed_by,reviewed_at,canonical_shift_id,canonical_kind,paired_start_id) ON timeax_core.nfc_offline_pending TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_pending_read ON timeax_core.nfc_offline_pending FOR SELECT TO timeax_nfc_calendar_owner USING(true);
CREATE POLICY nfc_offline_pending_insert ON timeax_core.nfc_offline_pending FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(state='pending_review' AND reviewed_by IS NULL AND reviewed_at IS NULL AND canonical_shift_id IS NULL AND canonical_kind IS NULL AND paired_start_id IS NULL);
CREATE POLICY nfc_offline_pending_decide ON timeax_core.nfc_offline_pending FOR UPDATE TO timeax_nfc_calendar_owner USING(state='pending_review') WITH CHECK(state IN ('approved','rejected') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND ((state='approved' AND canonical_shift_id IS NOT NULL AND canonical_kind IS NOT NULL AND paired_start_id IS NOT NULL) OR (state='rejected' AND canonical_shift_id IS NULL AND canonical_kind IS NULL AND paired_start_id IS NULL)));
-- SELECT FOR UPDATE on a previously decided row must still permit idempotent
-- receipt reads. UPDATE policy above must not make it invisible to ordinary SELECT.
GRANT EXECUTE ON FUNCTION timeax_core.nfc_offline_consume_online_counter(uuid,integer,uuid,uuid,text,text),timeax_core.nfc_offline_online_can_record(uuid,uuid,uuid,text),timeax_core.nfc_offline_online_committed(uuid,uuid,uuid,text,uuid),timeax_core.nfc_offline_enqueue_verified(uuid,uuid,integer,uuid,uuid,uuid,uuid,text,text,timestamptz,timestamptz) TO timeax_nfc_calendar_owner;

-- Extend only the existing narrowly scoped non-login calendar owner; the
-- timecards login still has only its original fingerprinted bridge EXECUTE.
GRANT SELECT(name) ON timeax_core.worksites TO timeax_nfc_calendar_owner;
GRANT SELECT(cancelled_at) ON timeax_core.factory_timecard_shifts TO timeax_nfc_calendar_owner;
GRANT SELECT(open_id,membership_id,card_id,worksite_id,started_at,review_state),UPDATE(review_state,reviewer_id,reviewed_at,reviewed_end,shift_id) ON timeax_core.nfc_missing_ends TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_missing_end_read ON timeax_core.nfc_missing_ends FOR SELECT TO timeax_nfc_calendar_owner USING(review_state IN ('needs-end','submitted','approved'));
CREATE POLICY nfc_offline_missing_end_approve ON timeax_core.nfc_missing_ends FOR UPDATE TO timeax_nfc_calendar_owner USING(review_state IN ('needs-end','submitted')) WITH CHECK(review_state='approved' AND reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_end IS NOT NULL AND shift_id IS NOT NULL);
GRANT INSERT(id,factory_id,worksite_id,member_id,work_day,started_at,ended_at,data,status,revision,source),SELECT(id) ON timeax_core.factory_own_staff_shifts TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_own_insert ON timeax_core.factory_own_staff_shifts FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(source='nfc' AND status='pending' AND revision=1 AND data->'nfcOffline'->'confirmedByReviewer'='true'::jsonb);
CREATE POLICY nfc_offline_own_read_id ON timeax_core.factory_own_staff_shifts FOR SELECT TO timeax_nfc_calendar_owner USING(source='nfc' AND data->'nfcOffline'->'confirmedByReviewer'='true'::jsonb);
CREATE POLICY nfc_offline_revision_insert ON timeax_core.timecard_revisions FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(revision=1 AND input->>'source'='reviewed-offline-nfc' AND input->'nfcOffline'->'confirmedByReviewer'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='true'::jsonb);
CREATE POLICY nfc_offline_factory_event_insert ON timeax_core.factory_timecard_events FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(action='create' AND shift_id IS NOT NULL AND before_record IS NULL AND input->>'source'='reviewed-offline-nfc' AND input->'nfcOffline'->'confirmedByReviewer'='true'::jsonb);

ALTER FUNCTION timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb) OWNER TO timeax_nfc_calendar_owner;
ALTER FUNCTION timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb) OWNER TO timeax_nfc_calendar_owner;
ALTER FUNCTION timeax_api.nfc_offline_status(text,uuid,text,jsonb) OWNER TO timeax_nfc_calendar_owner;
ALTER FUNCTION timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb) OWNER TO timeax_nfc_calendar_owner;
SET LOCAL ROLE timeax_nfc_calendar_owner;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb),timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb),timeax_api.nfc_offline_status(text,uuid,text,jsonb),timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role,timeax_timecards_login,timeax_nfc_calendar_login;
GRANT EXECUTE ON FUNCTION timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb),timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb),timeax_api.nfc_offline_status(text,uuid,text,jsonb),timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb) TO timeax_nfc_bridge_owner;

RESET ROLE;

-- DRAFT ONLY. Requires reviewed production migration transaction, actual
-- scoped role/RLS grants, epoch lifecycle, review decisions/status and test.
-- The online hook is intentionally narrow. Current live fingerprints read
-- 2026-12-24; stop on drift; never overwrite another deployment's changes.
SET LOCAL ROLE timeax_nfc_calendar_owner;
DO $nfc_patch$
DECLARE f regprocedure:='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 a constant text:=$old$  IF v_counter<=card.last_counter THEN RETURN NULL; END IF;
  UPDATE timeax_core.nfc_calendar_cards c SET last_counter=v_counter WHERE c.id=card.id;$old$;
 b constant text:=$new$  IF (SELECT p.action='start' OR running.id IS NOT NULL FROM timeax_core.nfc_offline_pending p
    WHERE p.card_id=card.id AND p.generation=card.verified_at AND p.membership_id=member_id AND p.state='pending_review'
    ORDER BY p.observed_at DESC,p.id DESC LIMIT 1) THEN RETURN jsonb_build_object('state','offline-review-required'); END IF;
  IF v_counter<=card.last_counter THEN RETURN NULL; END IF;
  IF NOT timeax_core.nfc_offline_consume_online_counter(card.id,v_counter,member_id,actor_id,next_action,v_digest) THEN RETURN NULL; END IF;
  UPDATE timeax_core.nfc_calendar_cards c SET last_counter=v_counter WHERE c.id=card.id;$new$;
 a2 constant text:=$a2$  offer.expected_open IS DISTINCT FROM running.id THEN RETURN NULL; END IF;$a2$;
 b2 constant text:=$b2$  offer.expected_open IS DISTINCT FROM running.id THEN RETURN NULL; END IF;
 IF NOT timeax_core.nfc_offline_online_can_record(card.id,member_id,actor_id,v_digest) THEN RETURN NULL;END IF;$b2$;
 a3 constant text:=$a3$   VALUES(member_id,card.id,at_time,offer.observed_at);
  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','started');$a3$;
 b3 constant text:=$b3$   VALUES(member_id,card.id,at_time,offer.observed_at) RETURNING id INTO shift_id;
  PERFORM timeax_core.nfc_offline_online_committed(card.id,member_id,actor_id,v_digest,shift_id);
  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','started');$b3$;
 a4 constant text:=$a4$  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);$a4$;
 b4 constant text:=$b4$  PERFORM timeax_core.nfc_offline_online_committed(card.id,member_id,actor_id,v_digest,shift_id);
  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);$b4$;
 a5 constant text:=$a5$ DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
 RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);$a5$;
 b5 constant text:=$b5$ PERFORM timeax_core.nfc_offline_online_committed(card.id,member_id,actor_id,v_digest,shift_id);
 DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
 RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);$b5$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'timeax_nfc_calendar_owner' OR
    encode(sha256(convert_to(d,'UTF8')),'hex')<>'81f2a81d7a6f3e44542489350c419c5f92e2409891c4ce9a94666c56498005c6' OR
    cardinality(string_to_array(d,a))<>2 OR cardinality(string_to_array(d,a2))<>2 OR cardinality(string_to_array(d,a3))<>2 OR cardinality(string_to_array(d,a4))<>2 OR cardinality(string_to_array(d,a5))<>2 THEN RAISE EXCEPTION 'Unexpected reviewed online NFC predecessor'; END IF;
 EXECUTE replace(replace(replace(replace(replace(d,a,b),a2,b2),a3,b3),a4,b4),a5,b5);
END $nfc_patch$;
RESET ROLE;
SET LOCAL ROLE timeax_nfc_bridge_owner;
DO $bridge_patch$
DECLARE f regprocedure:='timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 a constant text:=$old$ CASE kind
  WHEN 'missing-end' THEN$old$;
 b constant text:=$new$ CASE kind
  WHEN 'offline' THEN
   IF org IS NOT NULL OR site IS NOT NULL OR command IS NULL OR command NOT IN ('prepare','submit','status') THEN RETURN NULL; END IF;
   IF command='status' THEN RETURN timeax_api.nfc_offline_status(issuer,subject,digest,payload);END IF;
   RETURN timeax_api.nfc_offline_ingress(issuer,subject,digest,command,payload);
  WHEN 'offline-review' THEN
   IF org IS NULL OR site IS NOT NULL OR command IS NULL OR command NOT IN ('list','approve','reject') THEN RETURN NULL; END IF;
   IF command='list' THEN RETURN timeax_api.nfc_offline_review_list(issuer,subject,digest,org,payload);END IF;
   RETURN timeax_api.nfc_offline_decide(issuer,subject,digest,org,command,payload);
  WHEN 'missing-end' THEN$new$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'timeax_nfc_bridge_owner' OR
    encode(sha256(convert_to(d,'UTF8')),'hex')<>'13e1acff6d53de2dc59aa8d7f36964bb54fceea972c916b160819cf73f70014e' OR
    cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected reviewed NFC bridge predecessor'; END IF;
 EXECUTE replace(d,a,b);
END $bridge_patch$;
-- Do NOT initialize epochs until BOTH hooks are verified in the final
-- transaction and the reviewer path is ready. New/retired cards need a
-- generation lifecycle policy. The existing pinned bridge hash will change;
-- compatibility/deploy sequence must keep the original NFC route usable.

RESET ROLE;

REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner,timeax_nfc_bridge_owner;
REVOKE timeax_nfc_calendar_owner,timeax_nfc_bridge_owner FROM postgres GRANTED BY postgres;
DO $postcheck$ BEGIN
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'78d346f7c079592925c38fd5b03ce10af7ee19f6493b867f79c8b5b87616e842' OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'5202c5692b9fed03e5ab4942feab836811d4eec7cfde118d7c3b96530d7da824' THEN RAISE EXCEPTION 'Unexpected new NFC fingerprint';END IF;
 IF (SELECT count(*) FROM pg_auth_members m WHERE m.roleid IN ('timeax_nfc_calendar_owner'::regrole,'timeax_nfc_bridge_owner'::regrole) AND m.member='postgres'::regrole)<>2 OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid IN ('timeax_nfc_calendar_owner'::regrole,'timeax_nfc_bridge_owner'::regrole) AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)<>2 OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') OR has_schema_privilege('timeax_nfc_bridge_owner','timeax_api','CREATE') THEN RAISE EXCEPTION 'Temporary lease not restored';END IF;
 IF has_function_privilege('timeax_timecards_login','timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb)','EXECUTE') OR has_function_privilege('anon','timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb)','EXECUTE') OR EXISTS(SELECT 1 FROM timeax_core.nfc_offline_control WHERE enabled) THEN RAISE EXCEPTION 'Unexpected offline authority/activation';END IF;
END $postcheck$;
COMMIT;
