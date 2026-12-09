-- Direct signup creates a private factory cabinet; unverified NIP never becomes searchable.
BEGIN;
ALTER TABLE timeax_core.organizations
 ADD COLUMN self_reported_nip text CHECK (self_reported_nip IS NULL OR (kind='factory' AND self_reported_nip ~ '^[0-9]{10}$')),
 ADD COLUMN self_signup_terms_version text,
 ADD COLUMN self_signup_terms_accepted_at timestamptz;
COMMENT ON COLUMN timeax_core.organizations.self_reported_nip IS 'Customer-provided only; not an authority check or organization lookup key.';

DO $migration$
DECLARE
 fn constant regprocedure:='timeax_api.factory_registration(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 owner_role constant text:='timeax_factory_registration_owner';
 actor_name constant text:=current_user;
 can_use boolean:=pg_has_role(current_user,owner_role,'USAGE');
 can_set boolean:=pg_has_role(current_user,owner_role,'SET');
 old_submit constant text:=$anchor$ IF p_action='submit' THEN$anchor$;
 old_context constant text:=$context$'reviewer',reviewer,$context$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>owner_role
    OR encode(sha256(convert_to(def,'UTF8')),'hex') <> '5a4e97f3cbf10ac9a90be3fe892f5baca3566072824e0a2e1a5f7db14511e3b4'
    OR cardinality(string_to_array(def,old_submit))<>2
    OR cardinality(string_to_array(def,old_context))<>2 THEN
  RAISE EXCEPTION 'Unexpected factory registration definition; nothing changed';
 END IF;
 def:=replace(def,old_submit,$branch$ IF p_action='create-private' THEN
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object'
     OR (p_input - ARRAY['name','nip','siteName','termsVersion']) <> '{}'::jsonb
     OR jsonb_typeof(p_input->'name') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_input->'siteName') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_input->'nip') IS DISTINCT FROM 'string'
     OR p_input->'termsVersion' IS DISTINCT FROM '"2026-11-27"'::jsonb
     OR length(btrim(p_input->>'name')) NOT BETWEEN 2 AND 120 OR (p_input->>'name') ~ '[[:cntrl:]]'
     OR length(btrim(p_input->>'siteName')) NOT BETWEEN 2 AND 120 OR (p_input->>'siteName') ~ '[[:cntrl:]]'
     OR NOT COALESCE((p_input->>'nip') ~ '^[0-9]{10}$',false)
  THEN RAISE EXCEPTION 'invalid workspace details' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-request/'||p_issuer||'/'||p_subject,0));
  INSERT INTO timeax_core.identities(issuer,subject) VALUES(p_issuer,p_subject) ON CONFLICT(issuer,subject) DO NOTHING;
  SELECT id INTO principal FROM timeax_core.identities WHERE issuer=p_issuer AND subject=p_subject AND active;
  IF principal IS NULL THEN RAISE EXCEPTION 'identity unavailable' USING ERRCODE='42501'; END IF;
  SELECT m.organization_id INTO org FROM timeax_core.memberships m
   JOIN timeax_core.organizations o ON o.id=m.organization_id
   WHERE m.identity_id=principal AND m.role='factory_admin' AND m.state='active' AND o.kind='factory' AND o.state='active'
   ORDER BY (o.self_signup_terms_version IS NULL),m.organization_id LIMIT 1;
  IF org IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM timeax_api.my_membership(p_issuer,p_subject,org) m WHERE m.role='factory_admin') THEN
    RAISE EXCEPTION 'workspace unavailable' USING ERRCODE='42501';
   END IF;
   RETURN jsonb_build_object('organizationId',org);
  END IF;
  INSERT INTO timeax_core.organizations(name,kind,self_reported_nip,self_signup_terms_version,self_signup_terms_accepted_at)
  VALUES(btrim(p_input->>'name'),'factory',p_input->>'nip',p_input->>'termsVersion',clock_timestamp()) RETURNING id INTO org;
  INSERT INTO timeax_core.memberships(organization_id,organization_kind,identity_id,role) VALUES(org,'factory',principal,'factory_admin');
  INSERT INTO timeax_core.worksites(owner_organization_id,name) VALUES(org,btrim(p_input->>'siteName'));
  RETURN jsonb_build_object('organizationId',org);
 END IF;

 IF p_action='submit' THEN$branch$);
 def:=replace(def,old_context,$extra$'reviewer',reviewer,'privateRegistration',true,'privateWorkspaceId',(
   SELECT m.organization_id FROM timeax_core.memberships m
   JOIN timeax_core.organizations o ON o.id=m.organization_id
   WHERE m.identity_id=principal AND m.role='factory_admin' AND m.state='active' AND o.kind='factory' AND o.state='active'
   ORDER BY (o.self_signup_terms_version IS NULL),m.organization_id LIMIT 1
  ),$extra$);
 IF NOT can_use THEN EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE',owner_role,actor_name); END IF;
 EXECUTE def;
 IF NOT can_use THEN
  EXECUTE format('GRANT %I TO %I WITH INHERIT FALSE, SET %s',owner_role,actor_name,CASE WHEN can_set THEN 'TRUE' ELSE 'FALSE' END);
 END IF;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex') <> '80b228f9e3ef354f7e2aff1ece4ca92ff5059db59ff624fb63a9c645970991d7' THEN
  RAISE EXCEPTION 'Unexpected private factory registration definition; nothing changed';
 END IF;
END $migration$;
COMMIT;
