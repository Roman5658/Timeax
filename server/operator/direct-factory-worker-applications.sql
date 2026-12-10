-- Direct worker applications after the role-scoped factory team/own-staff migration.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='3s';
CREATE TABLE timeax_core.factory_worker_applications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 factory_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 identity_id uuid NOT NULL REFERENCES timeax_core.identities(id) ON DELETE CASCADE,
 first_name text NOT NULL CHECK(char_length(first_name) BETWEEN 1 AND 80 AND first_name !~ '[[:cntrl:]]'),
 last_name text NOT NULL CHECK(char_length(last_name) BETWEEN 1 AND 80 AND last_name !~ '[[:cntrl:]]'),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), decided_at timestamptz,
 decided_by uuid REFERENCES timeax_core.memberships(id) ON DELETE SET NULL,
 grant_proof uuid REFERENCES timeax_core.factory_owned_worker_invitations(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX factory_worker_applications_pending ON timeax_core.factory_worker_applications(factory_id,identity_id) WHERE state='pending';
CREATE INDEX factory_worker_applications_worker ON timeax_core.factory_worker_applications(identity_id,created_at DESC,id);
CREATE INDEX factory_worker_applications_queue ON timeax_core.factory_worker_applications(factory_id,created_at,id) WHERE state='pending';
ALTER TABLE timeax_core.factory_worker_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.factory_worker_applications FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login,timeax_factory_setup_owner;

CREATE FUNCTION timeax_core.factory_worker_application(p_issuer text,p_subject text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $body$
DECLARE
 v_identity uuid; v_factory uuid; v_site uuid; v_actor uuid; v_member uuid;
 proof uuid; first_name_input text; last_name_input text; v_nip text;
 v_now timestamptz; applicant timeax_core.factory_worker_applications%ROWTYPE;
BEGIN
 IF session_user<>'timeax_factory_setup_login' OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'unavailable' USING ERRCODE='42501';
 END IF;
 IF p_action IN ('worker-factory-search','worker-factory-apply','worker-factory-status') THEN
  IF NOT timeax_core.worker_terms_current(p_issuer,p_subject) THEN RAISE EXCEPTION 'worker terms required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM auth.users u WHERE u.id=p_subject::uuid AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL
    AND NOT u.is_anonymous AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp()) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker unavailable' USING ERRCODE='42501'; END IF;

  IF p_action='worker-factory-search' THEN
   IF (p_input-ARRAY['nip'])<>'{}'::jsonb OR NOT COALESCE(p_input->>'nip'~'^[0-9]{10}$',false) THEN
    RAISE EXCEPTION 'invalid NIP' USING ERRCODE='22023';
   END IF;
   RETURN jsonb_build_object('matches',COALESCE((SELECT jsonb_agg(to_jsonb(c)) FROM (
    SELECT org_id AS id,org_name AS name,business_address AS address FROM timeax_core.company_connection_candidates('factory',p_input->>'nip')
     ORDER BY org_name,org_id LIMIT 10) c),'[]'));
  END IF;

  IF p_action='worker-factory-status' THEN
   IF p_input<>'{}'::jsonb THEN RAISE EXCEPTION 'invalid request' USING ERRCODE='22023'; END IF;
   RETURN jsonb_build_object('applications',COALESCE((
    SELECT jsonb_agg(q.item ORDER BY q.created_at DESC,q.id) FROM (
     SELECT a.id,a.created_at,jsonb_build_object('id',a.id,'factoryId',a.factory_id,'factoryName',f.name,'state',a.state,
      'active',EXISTS(SELECT 1 FROM timeax_core.factory_owned_worker_invitations v
       JOIN timeax_core.memberships m ON m.id=v.membership_id AND m.identity_id=a.identity_id AND m.role='worker' AND m.state='active'
       JOIN timeax_core.worksites w ON w.id=v.worksite_id AND w.active AND w.owner_organization_id=a.factory_id
       JOIN timeax_core.worksite_membership_grants g ON g.organization_id=a.factory_id AND g.worksite_id=v.worksite_id
        AND g.membership_id=v.membership_id AND g.state='active' AND g.valid_from<=clock_timestamp()
        AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp())
       WHERE v.id=a.grant_proof AND v.claimed_identity=a.identity_id AND v.factory_id=a.factory_id
        AND v.claimed_at IS NOT NULL AND NOT v.revoked AND f.state='active')) AS item
     FROM timeax_core.factory_worker_applications a JOIN timeax_core.identities i ON i.id=a.identity_id AND i.active
     JOIN timeax_core.organizations f ON f.id=a.factory_id
     WHERE i.issuer=p_issuer AND i.subject=p_subject ORDER BY a.created_at DESC,a.id LIMIT 30
    ) q),'[]'));
  END IF;

  v_factory:=(p_input->>'factoryId')::uuid; v_nip:=p_input->>'nip';
  first_name_input:=btrim(p_input->>'firstName');last_name_input:=btrim(p_input->>'lastName');
  IF (p_input-ARRAY['factoryId','nip','firstName','lastName'])<>'{}'::jsonb
    OR NOT COALESCE(v_nip~'^[0-9]{10}$',false) OR v_factory IS NULL
    OR COALESCE(char_length(first_name_input),0) NOT BETWEEN 1 AND 80 OR COALESCE(char_length(last_name_input),0) NOT BETWEEN 1 AND 80
    OR first_name_input~'[[:cntrl:]]' OR last_name_input~'[[:cntrl:]]' THEN RAISE EXCEPTION 'invalid application' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM timeax_core.company_connection_candidates('factory',v_nip) c WHERE c.org_id=v_factory) THEN
   RAISE EXCEPTION 'factory unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-application/'||p_issuer||'/'||p_subject,0));
  INSERT INTO timeax_core.identities(issuer,subject) VALUES(p_issuer,p_subject) ON CONFLICT(issuer,subject) DO NOTHING;
  SELECT id INTO v_identity FROM timeax_core.identities WHERE issuer=p_issuer AND subject=p_subject AND active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'identity unavailable' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM timeax_core.memberships m WHERE m.identity_id=v_identity AND m.organization_id=v_factory) THEN
   RAISE EXCEPTION 'factory membership already exists' USING ERRCODE='23505';
  END IF;
  SELECT * INTO applicant FROM timeax_core.factory_worker_applications a WHERE a.identity_id=v_identity AND a.factory_id=v_factory AND a.state='pending';
  IF FOUND THEN RETURN jsonb_build_object('id',applicant.id,'state',applicant.state); END IF;
  IF (SELECT count(*) FROM timeax_core.factory_worker_applications a WHERE a.identity_id=v_identity AND a.created_at>statement_timestamp()-interval '1 day')>=10 THEN
   RAISE EXCEPTION 'application limit' USING ERRCODE='22023';
  END IF;
  INSERT INTO timeax_core.factory_worker_applications(factory_id,identity_id,first_name,last_name)
   VALUES(v_factory,v_identity,first_name_input,last_name_input) RETURNING * INTO applicant;
  RETURN jsonb_build_object('id',applicant.id,'state','pending');
 END IF;

 v_factory:=(p_input->>'organizationId')::uuid;
 -- Existing setup_admin is executable by the wrapper owner, not necessarily
 -- by the managed data owner. Verify the same exact issuer/role here.
 SELECT m.id INTO v_actor FROM timeax_core.memberships m
  JOIN timeax_core.organizations f ON f.id=m.organization_id AND f.kind='factory' AND f.state='active'
  JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
  JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
  WHERE m.organization_id=v_factory AND m.role='factory_admin' AND m.state='active'
   AND i.issuer=p_issuer AND i.subject=p_subject FOR SHARE OF m,f,i,j;
 IF NOT FOUND THEN RAISE EXCEPTION 'factory administrator required' USING ERRCODE='42501'; END IF;
 IF p_action='factory-worker-applications' THEN
  IF (p_input-ARRAY['organizationId'])<>'{}'::jsonb THEN RAISE EXCEPTION 'invalid request' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('organizationId',v_factory,'applications',COALESCE((
   SELECT jsonb_agg(q.item ORDER BY q.created_at,q.id) FROM (
    SELECT a.id,a.created_at,jsonb_build_object('id',a.id,'firstName',a.first_name,'lastName',a.last_name,'createdAt',a.created_at) item
    FROM timeax_core.factory_worker_applications a JOIN timeax_core.identities i ON i.id=a.identity_id AND i.active
    WHERE a.factory_id=v_factory AND a.state='pending' ORDER BY a.created_at,a.id LIMIT 50
   ) q),'[]'));
 END IF;
 IF p_action<>'factory-worker-decide' OR (p_input-ARRAY['organizationId','id','decision','worksiteId','confirmed'])<>'{}'::jsonb
  OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR NOT COALESCE(p_input->>'decision' IN ('approve','reject'),false)
  OR (p_input->>'worksiteId' IS NULL) IS DISTINCT FROM (p_input->>'decision'='reject') THEN
  RAISE EXCEPTION 'invalid decision' USING ERRCODE='22023';
 END IF;
 SELECT * INTO applicant FROM timeax_core.factory_worker_applications a
  WHERE a.id=(p_input->>'id')::uuid AND a.factory_id=v_factory FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'application unavailable' USING ERRCODE='42501'; END IF;
 IF applicant.state<>'pending' THEN
  IF applicant.state=(CASE WHEN p_input->>'decision'='approve' THEN 'approved' ELSE 'rejected' END)
   AND (applicant.state='rejected' OR EXISTS(SELECT 1 FROM timeax_core.factory_owned_worker_invitations v
    WHERE v.id=applicant.grant_proof AND v.worksite_id=(p_input->>'worksiteId')::uuid)) THEN
   RETURN jsonb_build_object('id',applicant.id,'state',applicant.state);
  END IF;
  RAISE EXCEPTION 'application already decided' USING ERRCODE='23505';
 END IF;
 IF p_input->>'decision'='reject' THEN
  UPDATE timeax_core.factory_worker_applications SET state='rejected',decided_by=v_actor,decided_at=clock_timestamp() WHERE id=applicant.id;
  RETURN jsonb_build_object('id',applicant.id,'state','rejected');
 END IF;

 v_site:=(p_input->>'worksiteId')::uuid;
 PERFORM 1 FROM timeax_core.worksites w WHERE w.id=v_site AND w.owner_organization_id=v_factory AND w.active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'owned worksite required' USING ERRCODE='42501'; END IF;
 DECLARE worker_issuer text;worker_subject text;
 BEGIN
  SELECT i.issuer,i.subject INTO worker_issuer,worker_subject FROM timeax_core.identities i
   JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
   WHERE i.id=applicant.identity_id AND i.active FOR SHARE OF i,j;
  IF NOT FOUND OR NOT timeax_core.worker_terms_current(worker_issuer,worker_subject) THEN
   RAISE EXCEPTION 'worker unavailable' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM auth.users u WHERE u.id=worker_subject::uuid AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL
    AND NOT u.is_anonymous AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp()) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker unavailable' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-worker/'||v_factory||'/'||worker_issuer||'/'||worker_subject,0));
 END;
 v_now:=clock_timestamp();
 INSERT INTO timeax_core.memberships(organization_id,organization_kind,identity_id,role)
 VALUES(v_factory,'factory',applicant.identity_id,'worker') ON CONFLICT(organization_id,identity_id) DO NOTHING RETURNING id INTO v_member;
 IF v_member IS NULL THEN RAISE EXCEPTION 'factory membership already exists' USING ERRCODE='23505'; END IF;
 INSERT INTO timeax_core.worksite_membership_grants(organization_id,worksite_id,membership_id,valid_from)
 VALUES(v_factory,v_site,v_member,v_now);
 -- Reuse the canonical direct-staff proof. This proof is already claimed and
 -- no claim code, credential, email or auth identity leaves the database.
 INSERT INTO timeax_core.factory_owned_worker_invitations(factory_id,worksite_id,issued_by,code_digest,expires_at,starts_at,claimed_identity,membership_id,claimed_at)
 VALUES(v_factory,v_site,v_actor,sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')),v_now+interval '1 hour',v_now,
        applicant.identity_id,v_member,v_now) RETURNING id INTO proof;
 UPDATE timeax_core.member_display_names SET display_name=btrim(left(applicant.first_name,119-length(applicant.last_name)))||' '||applicant.last_name,
   revision=revision+1,checked_by=v_actor,checked_at=v_now WHERE organization_id=v_factory AND membership_id=v_member AND display_name IS NULL;
 UPDATE timeax_core.factory_worker_applications SET state='approved',decided_by=v_actor,decided_at=v_now,grant_proof=proof WHERE id=applicant.id;
 RETURN jsonb_build_object('id',applicant.id,'state','approved');
END $body$;
ALTER FUNCTION timeax_core.factory_worker_application(text,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_core.factory_worker_application(text,text,text,jsonb)
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT EXECUTE ON FUNCTION timeax_core.factory_worker_application(text,text,text,jsonb) TO timeax_factory_setup_owner;

DO $migration$
DECLARE
 fn constant regprocedure:='timeax_api.factory_setup(text,text,text,jsonb)'::regprocedure;
 ddl text:=pg_get_functiondef(fn); prior record;
 lease boolean:=NOT pg_has_role(current_user,'timeax_factory_setup_owner','USAGE');
 mark constant text:=$a0$ IF p_action='context' THEN

 RETURN jsonb_build_object($a0$;
 expected constant text:='852c22b19a51573a275fdc9a0d700a356d631c945fabb214256bf76fa03a5e7c';
 successor constant text:='fba15cd02b34954d416921fde082397cf740291d4fef8a9185095a1d4deceece';
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>'timeax_factory_setup_owner'
   OR encode(sha256(convert_to(ddl,'UTF8')),'hex')<>expected OR cardinality(string_to_array(ddl,mark))<>2 THEN
  RAISE EXCEPTION 'Unexpected factory application predecessor; nothing changed';
 END IF;
 ddl:=replace(ddl,mark,$b0$ IF p_action IN ('worker-factory-search','worker-factory-apply','worker-factory-status','factory-worker-applications','factory-worker-decide') THEN
  RETURN timeax_core.factory_worker_application(p_issuer,p_subject,p_action,p_input);
 END IF;

 IF p_action='context' THEN

 RETURN jsonb_build_object(

 'factoryWorkerApplications',true,$b0$);
 IF encode(sha256(convert_to(ddl,'UTF8')),'hex')<>successor THEN
  RAISE EXCEPTION 'Unexpected factory application candidate; nothing changed';
 END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid='timeax_factory_setup_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole;
  EXECUTE 'GRANT timeax_factory_setup_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 END IF;
 EXECUTE ddl;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>successor THEN RAISE EXCEPTION 'Unexpected persisted factory application definition'; END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_factory_setup_owner FROM postgres GRANTED BY postgres';
  ELSE EXECUTE format('GRANT timeax_factory_setup_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
    prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END $migration$;
COMMIT;
