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

CREATE TABLE timeax_core.subscription_discount_drafts (
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 percent integer CHECK (percent BETWEEN 1 AND 99),
 revision integer NOT NULL CHECK (revision>0)
);
CREATE TABLE timeax_core.subscription_discount_audit (
 organization_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 revision integer NOT NULL,
 percent integer CHECK (percent BETWEEN 1 AND 99),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(organization_id,revision)
);
ALTER TABLE timeax_core.subscription_trials ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.subscription_discount_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.subscription_discount_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.subscription_trials,timeax_core.subscription_discount_drafts,timeax_core.subscription_discount_audit
 FROM PUBLIC,anon,authenticated,service_role,timeax_subscription_offer_login;
CREATE FUNCTION timeax_api.subscription_offer(p_action text,p_org uuid,p_issuer text,p_subject text,p_gross integer,p_seats integer,p_revision integer,p_percent integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v timeax_core.subscription_offer_drafts%ROWTYPE;
DECLARE rev integer;
DECLARE promo timeax_core.subscription_discount_drafts%ROWTYPE;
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
 ELSIF p_action IN ('read','save','withdraw','discount-save','discount-withdraw') AND p_issuer IS NULL AND p_subject IS NULL THEN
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
 SELECT * INTO promo FROM timeax_core.subscription_discount_drafts WHERE organization_id=p_org;
 IF p_action IN ('discount-save','discount-withdraw') THEN
  rev:=coalesce(promo.revision,0);
  IF rev IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('state','changed'); END IF;
  IF p_action='discount-save' AND (p_percent IS NULL OR p_percent NOT BETWEEN 1 AND 99) THEN
   RAISE EXCEPTION 'Invalid discount' USING ERRCODE='22023'; END IF;
  IF p_action='discount-withdraw' THEN
   IF promo.percent IS NULL THEN RETURN jsonb_build_object('state','changed'); END IF;
   p_percent:=NULL;
  END IF;
  INSERT INTO timeax_core.subscription_discount_drafts VALUES(p_org,p_percent,rev+1)
   ON CONFLICT(organization_id) DO UPDATE SET percent=excluded.percent,revision=excluded.revision
   RETURNING * INTO promo;
  INSERT INTO timeax_core.subscription_discount_audit(organization_id,revision,percent) VALUES(p_org,promo.revision,promo.percent);
 END IF;
 SELECT * INTO trial FROM timeax_core.subscription_trials WHERE organization_id=p_org;
 RETURN jsonb_build_object('organizationId',p_org,'revision',coalesce(v.revision,0),
  'discountRevision',coalesce(promo.revision,0),'discount',CASE WHEN promo.percent IS NOT NULL THEN jsonb_build_object('percent',promo.percent) ELSE NULL END,
  'trial',CASE WHEN trial.starts_at IS NOT NULL THEN jsonb_build_object('startsAt',trial.starts_at,'endsAt',trial.ends_at,'active',now()<trial.ends_at) ELSE NULL END,
  'offer',CASE WHEN v.gross_grosz IS NOT NULL THEN jsonb_build_object('gross',v.gross_grosz,'seats',v.seats) ELSE NULL END);
END $$;
ALTER FUNCTION timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_subscription_offer_login;
GRANT EXECUTE ON FUNCTION timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer,integer) TO timeax_subscription_offer_login;
COMMIT;
