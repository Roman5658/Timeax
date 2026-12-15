-- A canonical agency can consent to publishing its own office address without
-- creating a worksite. No backfill, no invitation/card or employment changes.
-- Within the existing exact-target API only, worksiteId=organizationId is the
-- explicit office selector, validated below and stored as a NULL assignment.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE TABLE timeax_core.public_worker_nip_agency_offices(
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 public_address text NOT NULL CHECK(length(btrim(public_address)) BETWEEN 5 AND 310 AND public_address !~ '[[:cntrl:]@]'),
 published_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE timeax_core.public_worker_nip_agency_offices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE timeax_core.public_worker_nip_agency_offices FROM PUBLIC,anon,authenticated,service_role,
 timeax_public_nip_login,timeax_nip_management_login,timeax_location_cabinet_login;

DO $m$
DECLARE f regprocedure; d text; a text; b text;
BEGIN
 f:='timeax_api.public_worker_nip(text)'::regprocedure;
 d:=pg_get_functiondef(f);
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'postgres'
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'ba0e950ed0c27e5d11a381c7129022a5594db9ebcc6d2752a61a8e9fdc6cca2f'
 THEN RAISE EXCEPTION 'Unexpected public NIP lookup'; END IF;
 a:=$a$  ORDER BY p.label,p.public_address,p.organization_id,p.worksite_id LIMIT 50$a$;
 b:=$b$  UNION ALL
  SELECT p.organization_id,p.organization_id,LEFT(o.name,120),p.public_address,'agency',
   timeax_core.worker_nip_search_enabled(o.id)
  FROM timeax_core.public_worker_nip_agency_offices p
  JOIN timeax_core.company_nip_registry r ON r.organization_id=p.organization_id AND r.nip=p_nip
  JOIN timeax_core.organizations o ON o.id=p.organization_id AND o.kind='agency' AND o.state='active'
  ORDER BY name,address,"organizationId","worksiteId" LIMIT 50$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected public NIP lookup anchor'; END IF;
 EXECUTE replace(d,a,b);

 f:='timeax_api.public_worker_nip_manage(text,text,text,jsonb)'::regprocedure;
 d:=pg_get_functiondef(f);
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'postgres'
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'d733edc1ff67c447b1aecd4f16c28d1659c8cd497b459a54f9a84543433b9bd6'
 THEN RAISE EXCEPTION 'Unexpected public NIP management'; END IF;
 a:=$a$ role_membership uuid;$a$;
 b:=$b$ role_membership uuid; agency_office boolean;$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected management declaration'; END IF;
 d:=replace(d,a,b);
 a:=$a$ IF p_action IN ('publish','unpublish') THEN
  site_id:=(p_input->>'worksiteId')::uuid;$a$;
 b:=$b$ SELECT EXISTS(SELECT 1 FROM timeax_core.organizations o
   JOIN timeax_core.company_nip_registry r ON r.organization_id=o.id
   WHERE o.id=o_id AND o.kind='agency' AND o.state='active') INTO agency_office;
 IF p_action IN ('publish','unpublish') AND (p_input->>'worksiteId')::uuid=o_id THEN
  IF NOT agency_office THEN RAISE EXCEPTION 'Office unavailable' USING ERRCODE='42501'; END IF;
  IF p_action='unpublish' THEN
   DELETE FROM timeax_core.public_worker_nip_agency_offices p WHERE p.organization_id=o_id;
  ELSE
   address:=btrim(p_input->>'address');
   IF jsonb_typeof(p_input->'address') IS DISTINCT FROM 'string' OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
    OR NOT COALESCE(length(address) BETWEEN 5 AND 310,false) OR address~'[[:cntrl:]@]'
   THEN RAISE EXCEPTION 'Confirm publication of the exact office address' USING ERRCODE='22023'; END IF;
   INSERT INTO timeax_core.public_worker_nip_agency_offices(organization_id,public_address)
   VALUES(o_id,address) ON CONFLICT(organization_id) DO UPDATE
    SET public_address=EXCLUDED.public_address,published_at=statement_timestamp();
  END IF;
 ELSIF p_action IN ('publish','unpublish') THEN
  site_id:=(p_input->>'worksiteId')::uuid;$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected management write anchor'; END IF;
 d:=replace(d,a,b);
 a:=$a$  ORDER BY w.name,w.id LIMIT 50
 ) d;$a$;
 b:=$b$  UNION ALL
  SELECT o_id,company_name,p.organization_id IS NOT NULL,COALESCE(p.public_address,''),false
  FROM (SELECT o_id AS agency_id WHERE agency_office) v
  LEFT JOIN timeax_core.public_worker_nip_agency_offices p ON p.organization_id=v.agency_id
  ORDER BY id,name LIMIT 51
 ) d;$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected management list anchor'; END IF;
 EXECUTE replace(d,a,b);

 f:='timeax_core.submit_selected_location_application(text,text,jsonb)'::regprocedure;
 d:=pg_get_functiondef(f);
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'postgres'
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'c382fe752955c6ac19baf86d558fb549851f4cfaeeaf9fa39537cf1171505e4a'
 THEN RAISE EXCEPTION 'Unexpected exact-site worker application'; END IF;
 a:=$a$ PERFORM 1 FROM timeax_core.company_location_cabinets l$a$;
 b:=$b$ IF site=branch THEN
  PERFORM 1 FROM timeax_core.public_worker_nip_agency_offices p
  JOIN timeax_core.company_nip_registry r ON r.organization_id=p.organization_id AND r.nip=selected_nip
  JOIN timeax_core.organizations o ON o.id=p.organization_id AND o.kind='agency' AND o.state='active'
  WHERE p.organization_id=branch FOR SHARE OF p,r,o;
  IF NOT FOUND THEN RAISE EXCEPTION 'Office unavailable' USING ERRCODE='42501'; END IF;
  site:=NULL;
 ELSE
 PERFORM 1 FROM timeax_core.company_location_cabinets l$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected application address anchor'; END IF;
 d:=replace(d,a,b);
 a:=$a$ IF NOT timeax_core.worker_nip_search_enabled(branch) THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501'; END IF;$a$;
 b:=$b$ END IF;
 IF NOT timeax_core.worker_nip_search_enabled(branch) THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501'; END IF;$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected application eligibility anchor'; END IF;
 EXECUTE replace(d,a,b);
END $m$;
COMMIT;
