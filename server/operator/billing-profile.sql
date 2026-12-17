-- Optional configuration; no payments, invoice generation or other account changes.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
CREATE ROLE timeax_billing_profile_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1;
CREATE TABLE timeax_core.billing_profiles (
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0),
 profile jsonb NOT NULL CHECK(jsonb_typeof(profile)='object'),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE timeax_core.billing_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.billing_profiles FROM PUBLIC,anon,authenticated,service_role,timeax_billing_profile_login;

CREATE FUNCTION timeax_api.billing_profile(p_org uuid,p_issuer text,p_subject text,p_revision integer,p_profile jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v timeax_core.billing_profiles%ROWTYPE;
DECLARE k text;
DECLARE n text;
BEGIN
 IF session_user<>'timeax_billing_profile_login' OR p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1' THEN
  RAISE EXCEPTION 'Billing profile denied' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM timeax_core.identities i JOIN timeax_core.identity_issuers u ON u.issuer=i.issuer
  JOIN timeax_core.memberships m ON m.identity_id=i.id JOIN timeax_core.organizations o ON o.id=m.organization_id
  WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active AND u.active
   AND m.state='active' AND o.state='active' AND o.id=p_org
   AND ((o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin'))
  FOR SHARE OF i,u,m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Billing profile denied' USING ERRCODE='42501'; END IF;
 IF p_profile IS NOT NULL THEN
  PERFORM 1 FROM timeax_core.organizations WHERE id=p_org AND state='active' FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Billing profile denied' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_profile) IS DISTINCT FROM 'object' OR p_revision IS NULL OR p_revision NOT BETWEEN 0 AND 2147483646 THEN
   RAISE EXCEPTION 'Invalid billing profile' USING ERRCODE='22023'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(p_profile))<>6 THEN
   RAISE EXCEPTION 'Invalid billing profile' USING ERRCODE='22023'; END IF;
  FOREACH k IN ARRAY ARRAY['name','nip','street','postalCode','city','email'] LOOP
   n:=p_profile->>k;
   IF jsonb_typeof(p_profile->k) IS DISTINCT FROM 'string' OR n<>btrim(n) OR n ~ '[[:cntrl:]]'
     OR (CASE k WHEN 'name' THEN length(n) NOT BETWEEN 2 AND 180 WHEN 'street' THEN length(n) NOT BETWEEN 2 AND 180
         WHEN 'city' THEN length(n) NOT BETWEEN 1 AND 100 WHEN 'nip' THEN n !~ '^[0-9]{10}$'
         WHEN 'postalCode' THEN n !~ '^[0-9]{2}-[0-9]{3}$'
         ELSE length(n)>254 OR (n<>'' AND n !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') END) THEN
    RAISE EXCEPTION 'Invalid billing profile' USING ERRCODE='22023'; END IF;
  END LOOP;
  SELECT * INTO v FROM timeax_core.billing_profiles WHERE organization_id=p_org;
  IF coalesce(v.revision,0)<>p_revision THEN RETURN jsonb_build_object('state','changed'); END IF;
  INSERT INTO timeax_core.billing_profiles(organization_id,revision,profile) VALUES(p_org,p_revision+1,p_profile)
  ON CONFLICT(organization_id) DO UPDATE SET revision=excluded.revision,profile=excluded.profile,updated_at=clock_timestamp()
  RETURNING * INTO v;
 ELSE
  SELECT * INTO v FROM timeax_core.billing_profiles WHERE organization_id=p_org;
 END IF;
 RETURN jsonb_build_object('organizationId',p_org,'revision',coalesce(v.revision,0),'profile',v.profile);
END $$;
ALTER FUNCTION timeax_api.billing_profile(uuid,text,text,integer,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_api.billing_profile(uuid,text,text,integer,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_billing_profile_login;
GRANT EXECUTE ON FUNCTION timeax_api.billing_profile(uuid,text,text,integer,jsonb) TO timeax_billing_profile_login;
