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
