-- Scoped foreman provisioning, independent of the existing factory_setup fingerprint.
-- Install only after a dedicated timeax_leader_access_login role is provisioned.
BEGIN;
DO $gate$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='timeax_leader_access_login'
  AND rolcanlogin AND NOT(rolsuper OR rolbypassrls OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication))
  THEN RAISE EXCEPTION 'Isolated foreman service role required'; END IF;
END $gate$;
CREATE TABLE timeax_core.factory_leader_access_pending(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 -- Revalidated against the live objects at activation. An expired request must not
 -- hold a worksite/organization in place or retain a plaintext email/password.
 factory_id uuid NOT NULL, worksite_id uuid NOT NULL, issued_by uuid NOT NULL,
 email_tag text NOT NULL CHECK(email_tag ~ '^[0-9a-f]{64}$'),
 access_tag text NOT NULL CHECK(access_tag ~ '^[0-9a-f]{64}$'),
 starts_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT (statement_timestamp()+interval '24 hours'),
 UNIQUE (factory_id,worksite_id,email_tag),
 UNIQUE (email_tag,access_tag)
);
CREATE INDEX factory_leader_access_email ON timeax_core.factory_leader_access_pending(email_tag,expires_at);
ALTER TABLE timeax_core.factory_leader_access_pending ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.factory_leader_access_pending FROM PUBLIC,anon,authenticated,service_role,timeax_leader_access_login;
GRANT SELECT,INSERT,DELETE ON timeax_core.factory_leader_access_pending TO timeax_factory_setup_owner;
CREATE POLICY leader_access_owner ON timeax_core.factory_leader_access_pending TO timeax_factory_setup_owner USING(true) WITH CHECK(true);

CREATE FUNCTION timeax_api.leader_access(p_issuer text,p_subject text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $function$
DECLARE
 v_site uuid; v_factory uuid; v_actor uuid; v_principal uuid; v_member uuid;
 v_email text:=p_input->>'emailTag'; v_access text:=p_input->>'accessTag';
 v_start timestamptz; v_pending timeax_core.factory_leader_access_pending%ROWTYPE;
BEGIN
 IF session_user<>'timeax_leader_access_login' THEN RAISE EXCEPTION 'runtime unavailable' USING ERRCODE='42501'; END IF;
 IF NOT COALESCE(v_email ~ '^[0-9a-f]{64}$',false) THEN RAISE EXCEPTION 'invalid request' USING ERRCODE='22023'; END IF;
 IF p_action='check' THEN
  -- Internal-only yes/no; used by the existing rate-limited code-to-email flow.
  IF p_issuer<>'' OR p_subject<>'' THEN RAISE EXCEPTION 'invalid request' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('pending',EXISTS(
   SELECT 1 FROM timeax_core.factory_leader_access_pending p WHERE p.email_tag=v_email AND p.expires_at>statement_timestamp()
   AND (v_access IS NULL OR p.access_tag=v_access)));
 END IF;
 PERFORM timeax_core.check_worker_principal(p_issuer,p_subject);
 IF p_action NOT IN ('prepare','activate') OR NOT COALESCE(v_access ~ '^[0-9a-f]{64}$',false)
  THEN RAISE EXCEPTION 'invalid request' USING ERRCODE='22023'; END IF;
 IF p_action='prepare' THEN
  v_site:=(p_input->>'worksiteId')::uuid; v_factory:=(p_input->>'organizationId')::uuid;
  v_start:=(p_input->>'startsAt')::timestamptz;
  IF v_start IS NULL THEN RAISE EXCEPTION 'invalid start' USING ERRCODE='22023';END IF;
  v_actor:=timeax_core.setup_admin(p_issuer,p_subject,v_factory,'factory');
 ELSE
  PERFORM pg_advisory_xact_lock(hashtextextended('leader-access-use/'||v_email||v_access,0));
  SELECT * INTO v_pending FROM timeax_core.factory_leader_access_pending p
   WHERE p.email_tag=v_email AND p.access_tag=v_access AND p.expires_at>statement_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'access unavailable' USING ERRCODE='42501';END IF;
  v_site:=v_pending.worksite_id;v_factory:=v_pending.factory_id;v_actor:=v_pending.issued_by;
  v_start:=v_pending.starts_at;
 END IF;
 -- Lock and revalidate the original authorizer and exact owned site. Do not rely
 -- on context/listing checks or on edits to a browser request.
 PERFORM 1 FROM timeax_core.worksites w JOIN timeax_core.organizations o ON o.id=w.owner_organization_id
   JOIN timeax_core.memberships m ON m.organization_id=o.id JOIN timeax_core.identities i ON i.id=m.identity_id
 WHERE w.id=v_site AND w.owner_organization_id=v_factory AND w.active AND o.kind='factory' AND o.state='active'
   AND m.id=v_actor AND m.role='factory_admin' AND m.state='active' AND i.active
 FOR SHARE OF w,o,m,i;
 IF NOT FOUND THEN RAISE EXCEPTION 'factory authority unavailable' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM timeax_core.worksite_organization_grants g JOIN timeax_core.organizations a ON a.id=g.organization_id
 WHERE g.worksite_id=v_site AND g.owner_organization_id=v_factory AND g.state='active' AND a.kind='agency' AND a.state='active'
 FOR SHARE OF g,a;
 IF NOT FOUND THEN RAISE EXCEPTION 'confirmed factory connection required' USING ERRCODE='42501';END IF;
 IF p_action='prepare' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('leader-access-factory/'||v_factory::text,0));
  DELETE FROM timeax_core.factory_leader_access_pending p WHERE p.expires_at<=statement_timestamp()
     AND (p.factory_id=v_factory OR p.email_tag=v_email);
  IF (SELECT count(*) FROM timeax_core.factory_leader_access_pending p WHERE p.factory_id=v_factory)>=100
    THEN RAISE EXCEPTION 'capacity reached' USING ERRCODE='22023';END IF;
  INSERT INTO timeax_core.factory_leader_access_pending(factory_id,worksite_id,issued_by,email_tag,access_tag,starts_at)
   VALUES(v_factory,v_site,v_actor,v_email,v_access,v_start);
  RETURN jsonb_build_object('state','prepared');
 END IF;
 IF v_pending.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'access expired' USING ERRCODE='42501';END IF;
 INSERT INTO timeax_core.identities(issuer,subject) VALUES(p_issuer,p_subject) ON CONFLICT(issuer,subject) DO NOTHING;
 SELECT i.id INTO v_principal FROM timeax_core.identities i WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'identity unavailable' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('leader/'||v_principal::text||v_factory::text,0));
 -- Existing organization memberships are never silently repurposed.
 IF EXISTS(SELECT 1 FROM timeax_core.memberships m WHERE m.identity_id=v_principal AND m.organization_id=v_factory)
  THEN RAISE EXCEPTION 'existing organization membership' USING ERRCODE='42501';END IF;
 INSERT INTO timeax_core.memberships(organization_id,organization_kind,identity_id,role)
 VALUES(v_factory,'factory',v_principal,'team_leader') RETURNING id INTO v_member;
 INSERT INTO timeax_core.worksite_membership_grants(organization_id,worksite_id,membership_id,valid_from)
 VALUES(v_factory,v_site,v_member,v_start);
 DELETE FROM timeax_core.factory_leader_access_pending WHERE id=v_pending.id;
 RETURN jsonb_build_object('membershipId',v_member,'worksiteId',v_site);
END $function$;
ALTER FUNCTION timeax_api.leader_access(text,text,text,jsonb) OWNER TO timeax_factory_setup_owner;
REVOKE ALL ON FUNCTION timeax_api.leader_access(text,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT USAGE ON SCHEMA timeax_api TO timeax_leader_access_login;
GRANT EXECUTE ON FUNCTION timeax_api.leader_access(text,text,text,jsonb) TO timeax_leader_access_login;
COMMIT;