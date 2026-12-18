-- Isolated model for private promo rehearsals. Never run as a production migration.
CREATE SCHEMA timeax_promo_rehearsal;
REVOKE ALL ON SCHEMA timeax_promo_rehearsal FROM PUBLIC;

CREATE TABLE timeax_promo_rehearsal.campaign (
  singleton boolean PRIMARY KEY CHECK (singleton),
  allocated smallint NOT NULL DEFAULT 0 CHECK (allocated BETWEEN 0 AND 10)
);
INSERT INTO timeax_promo_rehearsal.campaign(singleton) VALUES (true);
CREATE TABLE timeax_promo_rehearsal.offers (
  slot smallint PRIMARY KEY CHECK (slot BETWEEN 1 AND 10),
  company uuid NOT NULL UNIQUE,
  workspace uuid NOT NULL UNIQUE,
  recipient uuid NOT NULL,
  email_tag text NOT NULL CHECK (email_tag ~ '^[0-9a-f]{64}$'),
  code_tag text NOT NULL UNIQUE CHECK (code_tag ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > issued_at),
  redeemed_at timestamptz CHECK (redeemed_at >= issued_at AND redeemed_at < expires_at)
);
REVOKE ALL ON ALL TABLES IN SCHEMA timeax_promo_rehearsal FROM PUBLIC;

-- Inputs are from the TRUSTED eligibility adapter; this is never a browser RPC.
-- The live adapter must rank new verified canonical completions, not arrival of issue retries.
CREATE FUNCTION timeax_promo_rehearsal.issue(
  p_company uuid, p_workspace uuid, p_recipient uuid, p_email text, p_code text, p_eligible boolean,
  p_now timestamptz, p_expires timestamptz
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE n smallint;
BEGIN
  IF p_eligible IS DISTINCT FROM true OR p_company IS NULL OR p_workspace IS NULL OR p_recipient IS NULL
    OR p_email IS NULL OR p_email !~ '^[0-9a-f]{64}$' OR p_code IS NULL OR p_code !~ '^[0-9a-f]{64}$'
    OR p_now IS NULL OR p_expires IS NULL OR p_expires <= p_now
  THEN RETURN jsonb_build_object('state','ineligible'); END IF;
  SELECT allocated INTO STRICT n FROM timeax_promo_rehearsal.campaign WHERE singleton FOR UPDATE;
  IF EXISTS(SELECT 1 FROM timeax_promo_rehearsal.offers WHERE company=p_company OR workspace=p_workspace)
  THEN RETURN jsonb_build_object('state','already-issued'); END IF;
  IF n >= 10 THEN RETURN jsonb_build_object('state','closed'); END IF;
  INSERT INTO timeax_promo_rehearsal.offers(slot,company,workspace,recipient,email_tag,code_tag,issued_at,expires_at)
  VALUES(n+1,p_company,p_workspace,p_recipient,p_email,p_code,p_now,p_expires);
  UPDATE timeax_promo_rehearsal.campaign SET allocated=n+1 WHERE singleton;
  RETURN jsonb_build_object('state','issued','slot',n+1);
END $$;

CREATE FUNCTION timeax_promo_rehearsal.redeem(
  p_company uuid, p_workspace uuid, p_recipient uuid, p_email text, p_code text, p_now timestamptz
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE offer timeax_promo_rehearsal.offers%ROWTYPE;
BEGIN
  SELECT * INTO offer FROM timeax_promo_rehearsal.offers
  WHERE company=p_company AND workspace=p_workspace AND recipient=p_recipient AND email_tag=p_email AND code_tag=p_code
  FOR UPDATE;
  IF NOT FOUND OR p_now IS NULL OR p_now < offer.issued_at THEN RETURN jsonb_build_object('state','invalid'); END IF;
  IF offer.redeemed_at IS NULL THEN
    IF p_now >= offer.expires_at THEN RETURN jsonb_build_object('state','invalid'); END IF;
    UPDATE timeax_promo_rehearsal.offers SET redeemed_at=p_now WHERE slot=offer.slot;
  END IF;
  RETURN jsonb_build_object('state','accepted','percent',50,'paidMonths',3);
END $$;
-- Non-consuming check for a tentative server-owned checkout quote.
CREATE FUNCTION timeax_promo_rehearsal.inspect(
  p_company uuid, p_workspace uuid, p_recipient uuid, p_email text, p_code text, p_now timestamptz
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT CASE WHEN EXISTS(
    SELECT 1 FROM timeax_promo_rehearsal.offers
    WHERE company=p_company AND workspace=p_workspace AND recipient=p_recipient AND email_tag=p_email AND code_tag=p_code
      AND issued_at <= p_now AND (redeemed_at IS NOT NULL OR p_now < expires_at)
  ) THEN jsonb_build_object('state','eligible','percent',50,'paidMonths',3)
    ELSE jsonb_build_object('state','invalid') END
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA timeax_promo_rehearsal FROM PUBLIC;
