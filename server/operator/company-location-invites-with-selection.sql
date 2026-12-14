-- Fresh scoped invite + exact site selection install. Not a migration over the other reviewed facade.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE ROLE timeax_location_cabinet_login NOLOGIN NOINHERIT NOSUPERUSER
 NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 3;
CREATE TABLE timeax_core.company_location_invites (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 token_digest bytea NOT NULL UNIQUE CHECK (octet_length(token_digest)=32),
 recipient_digest bytea NOT NULL CHECK (octet_length(recipient_digest)=32),
 owner_organization_id uuid NOT NULL REFERENCES timeax_core.company_nip_registry(organization_id) ON DELETE CASCADE,
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 2 AND 120 AND label !~ '[[:cntrl:]]'),
 city text NOT NULL CHECK(length(btrim(city)) BETWEEN 2 AND 100 AND city !~ '[[:cntrl:]]'),
 postal_code text NOT NULL CHECK(postal_code ~ '^[0-9]{2}-[0-9]{3}$'),
 street_address text NOT NULL CHECK(length(btrim(street_address)) BETWEEN 2 AND 180 AND street_address !~ '[[:cntrl:]]'),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 claimed_at timestamptz,
 claimed_identity_id uuid REFERENCES timeax_core.identities(id),
 cabinet_id uuid REFERENCES timeax_core.organizations(id) ON DELETE SET NULL,
 CHECK ((claimed_at IS NULL)=(claimed_identity_id IS NULL))
);
CREATE INDEX company_location_invites_owner ON timeax_core.company_location_invites(owner_organization_id,expires_at);
ALTER TABLE timeax_core.company_location_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE timeax_core.company_location_invites FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION timeax_api.company_location_invitation(p_issuer text,p_subject text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 actor_subject uuid; actor_email text; actor_id uuid;
 master timeax_core.organizations%ROWTYPE; inv timeax_core.company_location_invites%ROWTYPE;
 root_id uuid; new_cabinet_id uuid; site_id uuid; token_hash bytea; recipient_hash bytea;
 normalized_email text; is_visible boolean; expected_keys text[];
BEGIN
 IF session_user<>'timeax_location_cabinet_login'
 OR p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1'
 OR p_subject IS NULL OR p_subject !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
 OR p_subject='00000000-0000-0000-0000-000000000000'
 OR p_action IS NULL OR p_action NOT IN ('list','invite','preview','claim','revoke','visibility','worker-directory','worker-apply','worker-bound-sites')
 OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'Location action unavailable' USING ERRCODE='42501';
 END IF;
 expected_keys:=CASE p_action WHEN 'invite' THEN ARRAY['city','email','label','organizationId','postalCode','streetAddress','token']
  WHEN 'preview' THEN ARRAY['token'] WHEN 'claim' THEN ARRAY['termsVersion','token'] WHEN 'revoke' THEN ARRAY['id','organizationId']
  WHEN 'list' THEN ARRAY['organizationId']
  WHEN 'visibility' THEN ARRAY['directoryVisible','organizationId','workerApplicationsEnabled']
  WHEN 'worker-directory' THEN ARRAY['kind','nip']
  WHEN 'worker-apply' THEN ARRAY['firstName','lastName','nip','organizationId','worksiteId']
  WHEN 'worker-bound-sites' THEN ARRAY['organizationId'] END;
 IF expected_keys IS NULL OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_input) k) IS DISTINCT FROM expected_keys THEN
  RAISE EXCEPTION 'Invalid location action' USING ERRCODE='22023';
 END IF;
 actor_subject:=p_subject::uuid;
 SELECT lower(btrim(u.email)) INTO actor_email FROM auth.users u
  JOIN timeax_core.identity_issuers j ON j.issuer=p_issuer AND j.active
  WHERE u.id=actor_subject AND u.email_confirmed_at IS NOT NULL AND COALESCE(u.is_anonymous,false)=false
    AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp()) AND u.deleted_at IS NULL;
 IF actor_email IS NULL OR actor_email='' THEN RAISE EXCEPTION 'Location action unavailable' USING ERRCODE='42501'; END IF;

 IF p_action IN ('worker-directory','worker-apply') THEN
  IF NOT COALESCE(timeax_core.worker_terms_current(p_issuer,p_subject),false) THEN
   RAISE EXCEPTION 'Worker terms required' USING ERRCODE='42501';
  END IF;
  IF p_action='worker-apply' THEN RETURN timeax_core.submit_selected_location_application(p_issuer,p_subject,p_input); END IF;
  IF NOT COALESCE((p_input->>'nip')~'^[0-9]{10}$',false) OR NOT COALESCE(p_input->>'kind' IN ('factory','agency'),false) THEN
   RAISE EXCEPTION 'Invalid directory request' USING ERRCODE='22023';
  END IF;
  RETURN jsonb_build_object('matches',COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM (
   SELECT c.cabinet_id AS id,c.worksite_id AS "worksiteId",c.name,c.street_address||', '||c.postal_code||' '||c.city AS address
   FROM timeax_core.company_location_candidates(p_input->>'nip',true) c WHERE c.kind=p_input->>'kind' LIMIT 50
  )d),'[]'::jsonb));
 END IF;

 IF p_action IN ('invite','revoke','list','visibility','worker-bound-sites') THEN
  root_id:=(p_input->>'organizationId')::uuid;
  SELECT o.* INTO master FROM timeax_core.organizations o JOIN timeax_core.memberships m ON m.organization_id=o.id
   JOIN timeax_core.identities i ON i.id=m.identity_id AND i.issuer=p_issuer AND i.subject=p_subject AND i.active
   WHERE o.id=root_id AND o.state='active' AND o.kind IN ('agency','factory')
   AND m.state='active' AND m.role=o.kind||'_admin' FOR SHARE OF o,m,i;
  IF NOT FOUND THEN RAISE EXCEPTION 'Location action unavailable' USING ERRCODE='42501'; END IF;
  IF p_action='worker-bound-sites' THEN
   IF master.kind<>'factory' THEN RAISE EXCEPTION 'Location action unavailable' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('applications',COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM (
    SELECT a.id,a.selected_worksite_id AS "worksiteId",l.street_address||', '||l.postal_code||' '||l.city AS address
    FROM timeax_core.factory_worker_applications a JOIN timeax_core.company_location_cabinets l ON l.organization_id=a.factory_id
    WHERE a.factory_id=root_id AND a.state='pending' AND a.selected_worksite_id IS NOT NULL
    ORDER BY a.created_at,a.id LIMIT 50
   )d),'[]'::jsonb));
  END IF;
  IF p_action='visibility' THEN
   IF jsonb_typeof(p_input->'directoryVisible') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(p_input->'workerApplicationsEnabled') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'Invalid location action' USING ERRCODE='22023';
   END IF;
   is_visible:=(p_input->>'directoryVisible')::boolean;
   UPDATE timeax_core.company_location_cabinets SET directory_visible=is_visible,
    worker_applications_enabled=is_visible AND (p_input->>'workerApplicationsEnabled')::boolean
    WHERE organization_id=root_id AND archived_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'Location action unavailable' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('state','saved');
  END IF;
  -- Only admins of the original registered entity can create sibling locations.
  IF NOT EXISTS(SELECT 1 FROM timeax_core.company_nip_registry n WHERE n.organization_id=root_id) THEN
   IF p_action='list' THEN
    RETURN jsonb_build_object('mode','branch','location',(
     SELECT jsonb_build_object('label',l.label,'city',l.city,'postalCode',l.postal_code,'streetAddress',l.street_address,'directoryVisible',l.directory_visible,'workerApplicationsEnabled',l.worker_applications_enabled)
     FROM timeax_core.company_location_cabinets l WHERE l.organization_id=root_id AND l.archived_at IS NULL));
   END IF;
   RAISE EXCEPTION 'Location action unavailable' USING ERRCODE='42501';
  END IF;
  IF p_action='list' THEN
   RETURN jsonb_build_object('mode','owner','locations',COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM
    (SELECT organization_id AS "organizationId",label,city,postal_code AS "postalCode",street_address AS "streetAddress",archived_at AS "archivedAt"
     FROM timeax_core.company_location_cabinets WHERE owner_organization_id=root_id ORDER BY city,label,organization_id LIMIT 200)d),'[]'::jsonb),
    'invitations',COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM
    (SELECT id,label,city,postal_code AS "postalCode",street_address AS "streetAddress",expires_at AS "expiresAt"
     FROM timeax_core.company_location_invites WHERE owner_organization_id=root_id AND revoked_at IS NULL AND claimed_at IS NULL
      AND expires_at>statement_timestamp() ORDER BY expires_at DESC LIMIT 25)d),'[]'::jsonb));
  END IF;
  IF p_action='revoke' THEN
   UPDATE timeax_core.company_location_invites SET revoked_at=COALESCE(revoked_at,statement_timestamp())
    WHERE id=(p_input->>'id')::uuid AND owner_organization_id=root_id AND claimed_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'Location invitation unavailable' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('state','revoked');
  END IF;
  normalized_email:=lower(btrim(p_input->>'email'));
  IF normalized_email IS NULL OR length(normalized_email)>254 OR normalized_email !~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+\.[^@[:space:][:cntrl:]]+$'
    OR normalized_email=actor_email THEN RAISE EXCEPTION 'Invalid location recipient' USING ERRCODE='22023'; END IF;
  recipient_hash:=sha256(convert_to(normalized_email,'UTF8'));
 ELSIF p_action NOT IN ('claim','preview') THEN RAISE EXCEPTION 'Invalid location action' USING ERRCODE='22023';
 END IF;
 IF NOT COALESCE((p_input->>'token') ~ '^[a-f0-9]{64}$',false) THEN
  RAISE EXCEPTION 'Invalid location invitation' USING ERRCODE='22023';
 END IF;
 token_hash:=sha256(decode(p_input->>'token','hex'));
 IF p_action='invite' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('company-location/'||root_id,0));
  IF (SELECT count(*) FROM timeax_core.company_location_invites i
      WHERE i.owner_organization_id=root_id AND i.expires_at>statement_timestamp() AND i.claimed_at IS NULL AND i.revoked_at IS NULL)>=25 THEN
   RAISE EXCEPTION 'Too many outstanding location invitations' USING ERRCODE='22023';
  END IF;
  INSERT INTO timeax_core.company_location_invites(token_digest,recipient_digest,owner_organization_id,label,city,postal_code,street_address,expires_at)
  VALUES(token_hash,recipient_hash,root_id,btrim(p_input->>'label'),btrim(p_input->>'city'),p_input->>'postalCode',
   btrim(p_input->>'streetAddress'),statement_timestamp()+interval '24 hours') RETURNING * INTO inv;
  RETURN jsonb_build_object('state','pending','id',inv.id,'expiresAt',inv.expires_at);
 END IF;

 IF p_action='claim' AND p_input->'termsVersion' IS DISTINCT FROM '"2026-11-27"'::jsonb THEN
  RAISE EXCEPTION 'Location terms required' USING ERRCODE='22023';
 END IF;
 -- Serialize with both public company signup paths before taking identity locks.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_issuer||'/'||p_subject,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-request/'||p_issuer||'/'||p_subject,0));
 SELECT * INTO inv FROM timeax_core.company_location_invites i WHERE i.token_digest=token_hash FOR UPDATE;
 IF NOT FOUND OR inv.revoked_at IS NOT NULL OR inv.recipient_digest<>sha256(convert_to(actor_email,'UTF8')) THEN
  RAISE EXCEPTION 'Location invitation unavailable' USING ERRCODE='42501';
 END IF;
 SELECT i.id INTO actor_id FROM timeax_core.identities i WHERE issuer=p_issuer AND subject=p_subject AND i.active FOR UPDATE;
 IF inv.claimed_at IS NOT NULL THEN
  IF inv.claimed_identity_id IS DISTINCT FROM actor_id OR inv.cabinet_id IS NULL
   OR NOT EXISTS(SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id
     WHERE o.id=inv.cabinet_id AND o.state='active' AND m.identity_id=actor_id AND m.state='active' AND m.role=o.kind||'_admin') THEN
   RAISE EXCEPTION 'Location invitation unavailable' USING ERRCODE='42501';
  END IF;
  RETURN jsonb_build_object('state','ready','organizationId',inv.cabinet_id);
 END IF;
 IF inv.expires_at<=statement_timestamp() THEN RAISE EXCEPTION 'Location invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT o.* INTO master FROM timeax_core.organizations o WHERE o.id=inv.owner_organization_id AND o.state='active' FOR SHARE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM timeax_core.memberships m
      WHERE m.identity_id=actor_id AND m.state='active' AND m.role IN ('agency_admin','factory_admin','team_leader','worker')) THEN
  RAISE EXCEPTION 'Location invitation unavailable' USING ERRCODE='42501';
 END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.company_location_cabinets l WHERE l.owner_organization_id=master.id
   AND l.address_key=lower(regexp_replace(btrim(inv.city),'[[:space:]]+',' ','g'))||chr(31)||inv.postal_code||chr(31)||
       lower(regexp_replace(btrim(inv.street_address),'[[:space:]]+',' ','g'))) THEN
  RAISE EXCEPTION 'Location address already in use' USING ERRCODE='23505',CONSTRAINT='location_address_already_registered';
 END IF;
 IF p_action='preview' THEN
  RETURN jsonb_build_object('state','details-required','kind',master.kind,'label',inv.label);
 END IF;
 IF actor_id IS NULL THEN
  INSERT INTO timeax_core.identities(issuer,subject) VALUES(p_issuer,p_subject) ON CONFLICT(issuer,subject) DO NOTHING;
  SELECT i.id INTO actor_id FROM timeax_core.identities i WHERE issuer=p_issuer AND subject=p_subject AND i.active FOR UPDATE;
 END IF;
 IF actor_id IS NULL THEN RAISE EXCEPTION 'Location invitation unavailable' USING ERRCODE='42501'; END IF;
 IF master.kind='factory' THEN
  INSERT INTO timeax_core.organizations(kind,name,self_signup_terms_version,self_signup_terms_accepted_at)
  VALUES(master.kind,inv.label,p_input->>'termsVersion',clock_timestamp()) RETURNING id INTO new_cabinet_id;
 ELSE
  INSERT INTO timeax_core.organizations(kind,name) VALUES(master.kind,inv.label) RETURNING id INTO new_cabinet_id;
  -- Same self-service cabinet feature flags; the legal NIP resides on the root.
  INSERT INTO timeax_core.self_service_agencies(identity_id,organization_id,terms_version,terms_accepted_at)
  VALUES(actor_id,new_cabinet_id,p_input->>'termsVersion',clock_timestamp());
 END IF;
 INSERT INTO timeax_core.worksites(owner_organization_id,name) VALUES(new_cabinet_id,inv.label) RETURNING id INTO site_id;
 INSERT INTO timeax_core.company_location_cabinets(organization_id,owner_organization_id,organization_kind,worksite_id,label,city,postal_code,street_address)
 VALUES(new_cabinet_id,master.id,master.kind,site_id,inv.label,inv.city,inv.postal_code,inv.street_address);
 INSERT INTO timeax_core.memberships(organization_id,organization_kind,identity_id,role)
 VALUES(new_cabinet_id,master.kind,actor_id,master.kind||'_admin');
 UPDATE timeax_core.company_location_invites SET claimed_at=statement_timestamp(),claimed_identity_id=actor_id,cabinet_id=new_cabinet_id
 WHERE id=inv.id;
 RETURN jsonb_build_object('state','ready','organizationId',new_cabinet_id,'worksiteId',site_id);
END $fn$;
REVOKE ALL ON FUNCTION timeax_api.company_location_invitation(text,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_location_cabinet_login;
GRANT EXECUTE ON FUNCTION timeax_api.company_location_invitation(text,text,text,jsonb) TO timeax_location_cabinet_login;
COMMIT;
