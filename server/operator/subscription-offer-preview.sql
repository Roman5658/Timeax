-- Quote-only migration. Does not enable subscriptions, billing, checkout or restrictions.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE ROLE timeax_subscription_offer_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
CREATE TABLE timeax_core.subscription_offer_drafts (
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 gross_grosz integer CHECK (gross_grosz BETWEEN 100 AND 100000000),
 seats integer CHECK (seats BETWEEN 1 AND 1000000),
 revision integer NOT NULL CHECK (revision>0),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK ((gross_grosz IS NULL)=(seats IS NULL))
);
CREATE TABLE timeax_core.subscription_offer_audit (
 organization_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 revision integer NOT NULL,
 action text NOT NULL CHECK(action IN ('save','withdraw')),
 gross_grosz integer,
 seats integer,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(organization_id,revision)
);
ALTER TABLE timeax_core.subscription_offer_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.subscription_offer_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.subscription_offer_drafts,timeax_core.subscription_offer_audit FROM PUBLIC,anon,authenticated,service_role,timeax_subscription_offer_login;
-- This is prospective: existing organizations get no new or reset trial.
CREATE TABLE timeax_core.subscription_trials (
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL,
 CHECK (ends_at=starts_at+interval '336 hours')
);
CREATE FUNCTION timeax_core.record_subscription_trial()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE registered timestamptz:=statement_timestamp();
BEGIN
 IF NEW.kind IN ('agency','factory') THEN
  INSERT INTO timeax_core.subscription_trials VALUES(NEW.id,registered,registered+interval '336 hours');
 END IF;
 RETURN NEW;
END $$;
ALTER FUNCTION timeax_core.record_subscription_trial() OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_core.record_subscription_trial() FROM PUBLIC,anon,authenticated,service_role,timeax_subscription_offer_login;
CREATE TRIGGER record_subscription_trial AFTER INSERT ON timeax_core.organizations
 FOR EACH ROW EXECUTE FUNCTION timeax_core.record_subscription_trial();

-- Bounded, serialized campaign; disabled until an explicit, approved launch.
CREATE TABLE timeax_core.subscription_pilot_config (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 opened_at timestamptz NOT NULL
);
-- Mark exact test cabinets before checkout. Do not copy exclusions by NIP.
CREATE TABLE timeax_core.subscription_pilot_exclusions (
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 reason text NOT NULL CHECK(reason IN ('test','prelaunch')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE timeax_core.subscription_pilot_exclusions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.subscription_pilot_exclusions FROM PUBLIC,anon,authenticated,service_role,timeax_subscription_offer_login;
-- Only a billing workflow with a verified payer tax ID may reserve a slot.
-- No foreign key on the claims: deleting a customer cannot reopen a paid slot.
CREATE TABLE timeax_core.subscription_pilot_slots (
 slot smallint PRIMARY KEY CHECK(slot BETWEEN 1 AND 10),
 nip text NOT NULL UNIQUE CHECK(nip ~ '^[0-9]{10}$'),
 organization_id uuid NOT NULL UNIQUE,
 attempt_id uuid NOT NULL UNIQUE,
 confirmed boolean NOT NULL DEFAULT false
);
CREATE TABLE timeax_core.subscription_pilot_cycles (
 slot smallint NOT NULL REFERENCES timeax_core.subscription_pilot_slots(slot),
 cycle_id uuid NOT NULL UNIQUE,
 payment_id uuid NOT NULL UNIQUE,
 cycle_no smallint NOT NULL CHECK(cycle_no BETWEEN 1 AND 3),
 PRIMARY KEY(slot,cycle_no)
);
CREATE TABLE timeax_core.subscription_free_grants (
 organization_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0),
 days integer NOT NULL CHECK(days BETWEEN 1 AND 365),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL CHECK(ends_at=starts_at+days*interval '24 hours'),
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(organization_id,revision)
);
ALTER TABLE timeax_core.subscription_trials ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.subscription_pilot_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.subscription_pilot_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.subscription_pilot_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.subscription_free_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.subscription_trials,timeax_core.subscription_pilot_config,timeax_core.subscription_pilot_slots,
 timeax_core.subscription_pilot_cycles,timeax_core.subscription_free_grants FROM PUBLIC,anon,authenticated,service_role,timeax_subscription_offer_login;

-- Internal only. Not executable by the preview or customer roles. The future
-- payment integration must bind the verified NIP and immutable attempt to the
-- exact organization, and call release only upon definitive provider cancellation.
CREATE FUNCTION timeax_core.subscription_pilot_event(p_action text,p_org uuid,p_nip text,p_attempt uuid,
 p_cycle uuid DEFAULT NULL,p_payment uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE v timeax_core.subscription_pilot_slots%ROWTYPE;
DECLARE open_time timestamptz;
DECLARE idx smallint;
BEGIN
 SELECT opened_at INTO open_time FROM timeax_core.subscription_pilot_config WHERE singleton FOR UPDATE;
 IF NOT FOUND OR open_time>now() OR p_nip IS NULL OR p_nip !~ '^[0-9]{10}$' OR p_org IS NULL OR p_attempt IS NULL THEN
  RETURN false; END IF;
 SELECT * INTO v FROM timeax_core.subscription_pilot_slots WHERE nip=p_nip OR organization_id=p_org ORDER BY slot LIMIT 1;
 IF p_action='reserve' THEN
  IF EXISTS(SELECT 1 FROM timeax_core.subscription_pilot_exclusions WHERE organization_id=p_org) THEN RETURN false; END IF;
  IF v.slot IS NOT NULL THEN
   RETURN v.organization_id=p_org AND v.nip=p_nip AND (v.confirmed OR v.attempt_id=p_attempt)
    AND (SELECT count(*) FROM timeax_core.subscription_pilot_cycles WHERE slot=v.slot)<3;
  END IF;
  PERFORM 1 FROM timeax_core.organizations o JOIN timeax_core.subscription_trials t ON t.organization_id=o.id
    WHERE o.id=p_org AND o.kind IN ('agency','factory') AND o.state='active' AND t.starts_at>=open_time;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT min(g) INTO idx FROM generate_series(1,10) g WHERE NOT EXISTS
    (SELECT 1 FROM timeax_core.subscription_pilot_slots WHERE slot=g);
  IF idx IS NULL THEN RETURN false; END IF;
  INSERT INTO timeax_core.subscription_pilot_slots(slot,nip,organization_id,attempt_id)
   VALUES(idx,p_nip,p_org,p_attempt) ON CONFLICT DO NOTHING;
  RETURN FOUND;
 END IF;
 IF v.slot IS NULL OR v.organization_id<>p_org OR v.nip<>p_nip THEN RETURN false; END IF;
 IF p_action='release' AND NOT v.confirmed AND v.attempt_id=p_attempt THEN
  DELETE FROM timeax_core.subscription_pilot_slots WHERE slot=v.slot;
  RETURN FOUND;
 END IF;
 IF p_action='settle' AND NOT EXISTS(SELECT 1 FROM timeax_core.subscription_pilot_exclusions WHERE organization_id=p_org) AND (v.confirmed OR v.attempt_id=p_attempt) AND p_cycle IS NOT NULL AND p_payment IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM timeax_core.subscription_pilot_cycles WHERE slot=v.slot AND cycle_id=p_cycle AND payment_id=p_payment)
   THEN RETURN true; END IF;
  SELECT (count(*)+1)::smallint INTO idx FROM timeax_core.subscription_pilot_cycles WHERE slot=v.slot;
  IF idx>3 THEN RETURN false; END IF;
  INSERT INTO timeax_core.subscription_pilot_cycles VALUES(v.slot,p_cycle,p_payment,idx) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE timeax_core.subscription_pilot_slots SET confirmed=true WHERE slot=v.slot;
  RETURN true;
 END IF;
 RETURN false;
END $$;
ALTER FUNCTION timeax_core.subscription_pilot_event(text,uuid,text,uuid,uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_core.subscription_pilot_event(text,uuid,text,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,timeax_subscription_offer_login;
CREATE FUNCTION timeax_api.subscription_offer(p_action text,p_org uuid,p_issuer text,p_subject text,p_gross integer,p_seats integer,p_revision integer,p_days integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v timeax_core.subscription_offer_drafts%ROWTYPE;
DECLARE rev integer;
DECLARE promo_remaining integer;
DECLARE gift timeax_core.subscription_free_grants%ROWTYPE;
DECLARE start_free timestamptz;
DECLARE trial timeax_core.subscription_trials%ROWTYPE;
BEGIN
 IF session_user<>'timeax_subscription_offer_login' THEN
  RAISE EXCEPTION 'Offer denied' USING ERRCODE='42501'; END IF;
 IF p_action='view' THEN
  IF p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1' THEN
   RAISE EXCEPTION 'Offer denied' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM timeax_core.identities i JOIN timeax_core.identity_issuers u ON u.issuer=i.issuer
   JOIN timeax_core.memberships m ON m.identity_id=i.id JOIN timeax_core.organizations o ON o.id=m.organization_id
   WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active AND u.active
    AND m.state='active' AND o.state='active' AND o.id=p_org
    AND ((o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin'))
   FOR SHARE OF i,u,m,o;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer denied' USING ERRCODE='42501'; END IF;
 ELSIF p_action IN ('read','save','withdraw','free-grant') AND p_issuer IS NULL AND p_subject IS NULL THEN
  IF p_action='read' THEN
   PERFORM 1 FROM timeax_core.organizations o WHERE o.id=p_org AND o.kind IN ('agency','factory') AND o.state='active' FOR SHARE;
  ELSE
   -- Serialize the first insert as well as future edits for this exact location.
   PERFORM 1 FROM timeax_core.organizations o WHERE o.id=p_org AND o.kind IN ('agency','factory') AND o.state='active' FOR NO KEY UPDATE;
  END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','missing'); END IF;
 ELSE
  RAISE EXCEPTION 'Offer denied' USING ERRCODE='42501';
 END IF;
 SELECT * INTO v FROM timeax_core.subscription_offer_drafts WHERE organization_id=p_org;
 rev:=coalesce(v.revision,0);
 IF p_action IN ('save','withdraw') THEN
  IF rev IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('state','changed'); END IF;
  IF p_action='save' AND (p_gross IS NULL OR p_gross NOT BETWEEN 100 AND 100000000 OR p_seats IS NULL OR p_seats NOT BETWEEN 1 AND 1000000) THEN
   RAISE EXCEPTION 'Invalid offer' USING ERRCODE='22023'; END IF;
  IF p_action='withdraw' THEN
   IF v.gross_grosz IS NULL THEN RETURN jsonb_build_object('state','changed'); END IF;
   p_gross:=NULL; p_seats:=NULL;
  END IF;
  INSERT INTO timeax_core.subscription_offer_drafts(organization_id,gross_grosz,seats,revision)
   VALUES(p_org,p_gross,p_seats,rev+1)
   ON CONFLICT(organization_id) DO UPDATE SET gross_grosz=excluded.gross_grosz,seats=excluded.seats,revision=excluded.revision,updated_at=clock_timestamp()
   RETURNING * INTO v;
  INSERT INTO timeax_core.subscription_offer_audit(organization_id,revision,action,gross_grosz,seats)
   VALUES(p_org,v.revision,p_action,v.gross_grosz,v.seats);
 END IF;
 SELECT * INTO trial FROM timeax_core.subscription_trials WHERE organization_id=p_org;
 SELECT * INTO gift FROM timeax_core.subscription_free_grants WHERE organization_id=p_org ORDER BY revision DESC LIMIT 1;
 IF p_action='free-grant' THEN
  rev:=coalesce(gift.revision,0);
  IF rev IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('state','changed'); END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 365 THEN
   RAISE EXCEPTION 'Invalid free period' USING ERRCODE='22023'; END IF;
  start_free:=greatest(now(),trial.ends_at,gift.ends_at);
  INSERT INTO timeax_core.subscription_free_grants(organization_id,revision,days,starts_at,ends_at)
   VALUES(p_org,rev+1,p_days,start_free,start_free+p_days*interval '24 hours') RETURNING * INTO gift;
 END IF;
 SELECT (3-count(c.cycle_no))::integer INTO promo_remaining
 FROM timeax_core.subscription_pilot_slots s LEFT JOIN timeax_core.subscription_pilot_cycles c ON c.slot=s.slot
 WHERE s.organization_id=p_org GROUP BY s.slot;
 RETURN jsonb_build_object('organizationId',p_org,'revision',coalesce(v.revision,0),
  'freeRevision',coalesce(gift.revision,0),'freePeriod',CASE WHEN gift.revision IS NOT NULL
   THEN jsonb_build_object('startsAt',gift.starts_at,'endsAt',gift.ends_at,'days',gift.days,'active',now()<gift.ends_at) ELSE NULL END,
  'discount',CASE WHEN promo_remaining>0 THEN jsonb_build_object('percent',50,'paidMonths',promo_remaining) ELSE NULL END,
  'trial',CASE WHEN trial.starts_at IS NOT NULL THEN jsonb_build_object('startsAt',trial.starts_at,'endsAt',trial.ends_at,'active',now()<trial.ends_at) ELSE NULL END,
  'offer',CASE WHEN v.gross_grosz IS NOT NULL THEN jsonb_build_object('gross',v.gross_grosz,'seats',v.seats) ELSE NULL END);
END $$;
ALTER FUNCTION timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_subscription_offer_login;
GRANT EXECUTE ON FUNCTION timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer,integer) TO timeax_subscription_offer_login;
COMMIT;
