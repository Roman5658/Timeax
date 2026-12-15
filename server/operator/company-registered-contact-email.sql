-- Additive. Never backfills from login, old agency_contact_settings or invoices.
BEGIN;
CREATE ROLE timeax_company_contact_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 2;
CREATE TABLE timeax_core.company_registered_contact_emails(
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' AND email !~ '[[:cntrl:]]')
);
ALTER TABLE timeax_core.company_registered_contact_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.company_registered_contact_emails FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION timeax_core.capture_company_registered_contact()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_email text;
BEGIN
 IF session_user NOT IN ('timeax_agency_onboarding_login','timeax_factory_registration_login','timeax_location_self_signup_login')
   OR NEW.kind NOT IN ('agency','factory') THEN RETURN NEW; END IF;
 v_email:=nullif(current_setting('timeax.registration_company_email',true),'');
 IF v_email IS NOT NULL THEN
  INSERT INTO timeax_core.company_registered_contact_emails(organization_id,email) VALUES (NEW.id,v_email);
 END IF;
 RETURN NEW;
END $$;
ALTER FUNCTION timeax_core.capture_company_registered_contact() OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_core.capture_company_registered_contact() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER capture_company_registered_contact AFTER INSERT ON timeax_core.organizations
 FOR EACH ROW EXECUTE FUNCTION timeax_core.capture_company_registered_contact();

CREATE FUNCTION timeax_api.company_contact_email(p_issuer text,p_subject text,p_org uuid,p_email text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_email text;
BEGIN
 IF session_user<>'timeax_company_contact_login' OR p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1' THEN
  RAISE EXCEPTION 'company contact denied' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM timeax_core.identities i JOIN timeax_core.identity_issuers u ON u.issuer=i.issuer
 JOIN timeax_core.memberships m ON m.identity_id=i.id
 JOIN timeax_core.organizations o ON o.id=m.organization_id
 WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active AND u.active
  AND m.state='active' AND o.state='active' AND o.id=p_org
  AND ((o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin'))
 FOR SHARE OF i,u,m,o;
 IF NOT FOUND THEN RAISE EXCEPTION 'company contact denied' USING ERRCODE='42501'; END IF;
 IF p_email IS NOT NULL THEN
  IF length(p_email) NOT BETWEEN 3 AND 254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' OR p_email ~ '[[:cntrl:]]' THEN
   RAISE EXCEPTION 'invalid contact email' USING ERRCODE='22023'; END IF;
  INSERT INTO timeax_core.company_registered_contact_emails(organization_id,email) VALUES(p_org,p_email)
   ON CONFLICT(organization_id) DO UPDATE SET email=excluded.email;
 END IF;
 SELECT email INTO v_email FROM timeax_core.company_registered_contact_emails WHERE organization_id=p_org;
 RETURN jsonb_build_object('organizationId',p_org,'companyEmail',v_email);
END $$;
ALTER FUNCTION timeax_api.company_contact_email(text,text,uuid,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_api.company_contact_email(text,text,uuid,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_company_contact_login;
GRANT EXECUTE ON FUNCTION timeax_api.company_contact_email(text,text,uuid,text) TO timeax_company_contact_login;
COMMIT;
