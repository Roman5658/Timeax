-- Factory-managed business address for the opt-in Timeax connection directory.
-- Requires the separately provisioned, unprivileged timeax_factory_profile_login.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $gate$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM pg_roles r WHERE rolname='timeax_factory_profile_login'
     AND rolcanlogin AND NOT(rolsuper OR rolbypassrls OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication)
     AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)
 ) THEN RAISE EXCEPTION 'Isolated factory profile role required'; END IF;
END $gate$;

CREATE TABLE timeax_core.factory_connection_profiles(
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 business_address text NOT NULL DEFAULT '' CHECK (
   business_address=btrim(business_address) AND char_length(business_address)<=200
   AND business_address !~ '[[:cntrl:]@]'
 ),
 directory_visible boolean NOT NULL DEFAULT false,
 CHECK (NOT directory_visible OR business_address<>'')
);
ALTER TABLE timeax_core.factory_connection_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE timeax_core.factory_connection_profiles
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_profile_login;
GRANT SELECT, INSERT, UPDATE ON TABLE timeax_core.factory_connection_profiles TO timeax_factory_setup_owner;
CREATE POLICY factory_profile_service ON timeax_core.factory_connection_profiles
 TO timeax_factory_setup_owner USING(true) WITH CHECK(true);

GRANT SELECT(self_reported_nip) ON timeax_core.organizations TO timeax_factory_setup_owner;
GRANT SELECT(organization_id,nip,state) ON timeax_core.factory_registration_requests TO timeax_factory_setup_owner;
CREATE POLICY factory_profile_legacy_nip ON timeax_core.factory_registration_requests FOR SELECT
 TO timeax_factory_setup_owner USING (state='approved');

CREATE FUNCTION timeax_api.factory_profile(p_issuer text,p_subject text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $function$
DECLARE
 v_factory uuid;
 v_actor uuid;
 v_name text;
 v_nip text;
 v_address text;
 v_visible boolean;
 v_keys text[];
BEGIN
 IF session_user<>'timeax_factory_profile_login' THEN
  RAISE EXCEPTION 'runtime unavailable' USING ERRCODE='42501';
 END IF;
 IF p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1'
    OR NOT COALESCE(p_subject ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false) THEN
  RAISE EXCEPTION 'profile denied' USING ERRCODE='42501';
 END IF;
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR NOT COALESCE(p_action IN ('read','save'),false)
   OR NOT COALESCE((p_input->>'organizationId') ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false) THEN
  RAISE EXCEPTION 'invalid request' USING ERRCODE='22023';
 END IF;
 SELECT array_agg(k ORDER BY k) INTO v_keys FROM jsonb_object_keys(p_input) AS keys(k);
 IF v_keys IS DISTINCT FROM (CASE WHEN p_action='read' THEN ARRAY['organizationId']
                                   ELSE ARRAY['businessAddress','directoryVisible','organizationId'] END) THEN
  RAISE EXCEPTION 'invalid request' USING ERRCODE='22023';
 END IF;
 v_factory:=(p_input->>'organizationId')::uuid;
 v_actor:=timeax_core.setup_admin(p_issuer,p_subject,v_factory,'factory');
 IF v_actor IS NULL THEN RAISE EXCEPTION 'profile denied' USING ERRCODE='42501'; END IF;
 SELECT o.name, COALESCE(o.self_reported_nip,(SELECT CASE WHEN count(DISTINCT r.nip)=1 THEN min(r.nip) END
    FROM timeax_core.factory_registration_requests r WHERE r.organization_id=o.id AND r.state='approved'))
  INTO v_name,v_nip FROM timeax_core.organizations o WHERE o.id=v_factory AND o.kind='factory' AND o.state='active';
 IF NOT FOUND THEN RAISE EXCEPTION 'profile denied' USING ERRCODE='42501'; END IF;
 IF p_action='save' THEN
  IF jsonb_typeof(p_input->'businessAddress') IS DISTINCT FROM 'string'
   OR jsonb_typeof(p_input->'directoryVisible') IS DISTINCT FROM 'boolean' THEN
     RAISE EXCEPTION 'invalid request' USING ERRCODE='22023';
  END IF;
  v_address:=btrim(p_input->>'businessAddress');
  v_visible:=(p_input->>'directoryVisible')::boolean;
  IF char_length(v_address)>200 OR v_address ~ '[[:cntrl:]@]'
     OR (v_visible AND (v_address='' OR v_nip IS NULL)) THEN
     RAISE EXCEPTION 'invalid profile' USING ERRCODE='22023';
  END IF;
  INSERT INTO timeax_core.factory_connection_profiles(organization_id,business_address,directory_visible)
   VALUES(v_factory,v_address,v_visible) ON CONFLICT(organization_id) DO UPDATE
   SET business_address=EXCLUDED.business_address,directory_visible=EXCLUDED.directory_visible;
 ELSE
  SELECT p.business_address,p.directory_visible INTO v_address,v_visible
   FROM timeax_core.factory_connection_profiles p WHERE p.organization_id=v_factory;
 END IF;
 RETURN jsonb_build_object('organizationId',v_factory,'name',v_name,'nip',v_nip,
   'businessAddress',COALESCE(v_address,''),'directoryVisible',COALESCE(v_visible,false));
END $function$;
ALTER FUNCTION timeax_api.factory_profile(text,text,text,jsonb) OWNER TO timeax_factory_setup_owner;
REVOKE ALL ON FUNCTION timeax_api.factory_profile(text,text,text,jsonb)
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_profile_login;
GRANT EXECUTE ON FUNCTION timeax_api.factory_profile(text,text,text,jsonb) TO timeax_factory_profile_login;
COMMIT;
