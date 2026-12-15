-- Optional authenticated publication setting. An existing row is explicit
-- publication, never inferred from old internal settings. Install after the
-- public projection and worker search preference helper.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE ROLE timeax_nip_management_login NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS CONNECTION LIMIT 2;
CREATE FUNCTION timeax_api.public_worker_nip_manage(p_issuer text,p_subject text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE o_id uuid; site_id uuid; company_name text; address text; flags jsonb; eligible boolean;
 invite_site uuid; invite_label text; invite_address text; role_membership uuid;
 keys text[];
BEGIN
 IF session_user<>'timeax_nip_management_login'
 OR p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1'
 OR NOT COALESCE(p_subject ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
 OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';
 END IF;
 keys:=CASE p_action WHEN 'get' THEN ARRAY['organizationId']
  WHEN 'publish' THEN ARRAY['address','confirmed','organizationId','worksiteId']
  WHEN 'unpublish' THEN ARRAY['organizationId','worksiteId']
  WHEN 'worker-search' THEN ARRAY['enabled','organizationId'] END;
 IF keys IS NULL OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_input) k) IS DISTINCT FROM keys
 THEN RAISE EXCEPTION 'Invalid settings' USING ERRCODE='22023'; END IF;
 o_id:=(p_input->>'organizationId')::uuid;
 SELECT o.name,m.id INTO company_name,role_membership FROM timeax_core.organizations o
 JOIN timeax_core.memberships m ON m.organization_id=o.id AND m.state='active' AND m.role=o.kind||'_admin'
 JOIN timeax_core.identities i ON i.id=m.identity_id AND i.issuer=p_issuer AND i.subject=p_subject AND i.active
 JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN auth.users u ON u.id=p_subject::uuid AND u.email_confirmed_at IS NOT NULL AND COALESCE(u.is_anonymous,false)=false
  AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp()) AND u.deleted_at IS NULL
 WHERE o.id=o_id AND o.state='active' AND o.kind IN ('agency','factory') FOR SHARE OF m,i,j;
 IF role_membership IS NULL THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('public-worker-nip-settings/'||o_id,0));
 SELECT l.worksite_id,l.label,l.street_address||', '||l.postal_code||' '||l.city
 INTO invite_site,invite_label,invite_address FROM timeax_core.company_location_cabinets l
 JOIN timeax_core.company_nip_registry r ON r.organization_id=l.owner_organization_id
 JOIN timeax_core.organizations root ON root.id=r.organization_id AND root.state='active'
 WHERE l.organization_id=o_id AND l.archived_at IS NULL AND EXISTS(
  SELECT 1 FROM timeax_core.company_location_invites v WHERE v.cabinet_id=l.organization_id AND v.owner_organization_id=l.owner_organization_id
   AND v.claimed_at IS NOT NULL AND v.revoked_at IS NULL)
 FOR SHARE OF l,r,root;
 eligible:=invite_site IS NOT NULL OR EXISTS(SELECT 1 FROM timeax_core.company_nip_registry r WHERE r.organization_id=o_id);
 IF p_action='worker-search' THEN
  IF NOT eligible THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_input->'enabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid selection' USING ERRCODE='22023'; END IF;
  PERFORM timeax_core.set_worker_nip_search(o_id,(p_input->>'enabled')::boolean);
 END IF;
 IF p_action IN ('publish','unpublish') THEN
  site_id:=(p_input->>'worksiteId')::uuid;
  -- Always allow this exact active admin to remove a previously published row,
  -- including after a location becomes ineligible.
  IF p_action='unpublish' THEN
   DELETE FROM timeax_core.public_worker_nip_locations WHERE organization_id=o_id AND worksite_id=site_id;
  ELSE
   PERFORM 1 FROM timeax_core.worksites w JOIN timeax_core.organizations o ON o.id=w.owner_organization_id AND o.state='active' WHERE w.id=site_id AND w.owner_organization_id=o_id AND w.active FOR SHARE OF w,o;
   IF NOT eligible OR NOT FOUND OR invite_site IS NOT NULL AND site_id IS DISTINCT FROM invite_site THEN
    RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501';
   END IF;
   address:=btrim(p_input->>'address');
   IF jsonb_typeof(p_input->'address') IS DISTINCT FROM 'string' OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
    OR NOT COALESCE(length(address) BETWEEN 5 AND 310,false) OR address~'[[:cntrl:]@]'
    OR invite_address IS NOT NULL AND address IS DISTINCT FROM invite_address THEN
    RAISE EXCEPTION 'Confirm publication of the exact business address' USING ERRCODE='22023';
   END IF;
   INSERT INTO timeax_core.public_worker_nip_locations(organization_id,worksite_id,label,public_address)
   VALUES(o_id,site_id,LEFT(COALESCE(invite_label,company_name),120),address)
   ON CONFLICT(organization_id,worksite_id) DO UPDATE SET label=EXCLUDED.label,public_address=EXCLUDED.public_address,published_at=statement_timestamp();
  END IF;
 END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(d)),'[]'::jsonb) INTO flags FROM (
  SELECT w.id AS id,w.name AS name,p.worksite_id IS NOT NULL AS "published",
   COALESCE(p.public_address,invite_address,'') AS "businessAddress",invite_address IS NOT NULL AS "fixedAddress"
  FROM timeax_core.worksites w LEFT JOIN timeax_core.public_worker_nip_locations p ON p.organization_id=o_id AND p.worksite_id=w.id
  WHERE w.owner_organization_id=o_id AND (p.worksite_id IS NOT NULL OR eligible AND w.active AND (invite_site IS NULL OR w.id=invite_site))
  ORDER BY w.name,w.id LIMIT 50
 ) d;
 RETURN jsonb_build_object('organizationId',o_id,'publicEligible',eligible,'workerSearchEnabled',timeax_core.worker_nip_search_enabled(o_id),'sites',flags);
END $fn$;
REVOKE ALL ON FUNCTION timeax_api.public_worker_nip_manage(text,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_nip_management_login;
GRANT EXECUTE ON FUNCTION timeax_api.public_worker_nip_manage(text,text,text,jsonb) TO timeax_nip_management_login;
SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_api.public_worker_nip_manage(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex') AS public_worker_nip_manage_sha256;
COMMIT;
