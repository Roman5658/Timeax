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
CREATE FUNCTION timeax_api.subscription_offer(p_action text,p_org uuid,p_issuer text,p_subject text,p_gross integer,p_seats integer,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v timeax_core.subscription_offer_drafts%ROWTYPE;
DECLARE rev integer;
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
 ELSIF p_action IN ('read','save','withdraw') AND p_issuer IS NULL AND p_subject IS NULL THEN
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
 RETURN jsonb_build_object('organizationId',p_org,'revision',coalesce(v.revision,0),
  'offer',CASE WHEN v.gross_grosz IS NOT NULL THEN jsonb_build_object('gross',v.gross_grosz,'seats',v.seats) ELSE NULL END);
END $$;
ALTER FUNCTION timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_subscription_offer_login;
GRANT EXECUTE ON FUNCTION timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer) TO timeax_subscription_offer_login;
COMMIT;
