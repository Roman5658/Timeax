-- A switch is consent for the exact saved work address of this cabinet.
-- No default publicity, no new role or address ownership, no existing writes.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
ALTER TABLE timeax_core.public_worker_nip_agency_offices ADD COLUMN follow_saved_address boolean NOT NULL DEFAULT false;
ALTER TABLE timeax_core.public_worker_nip_locations ADD COLUMN follow_saved_address boolean NOT NULL DEFAULT false;

DO $m$
DECLARE f regprocedure; d text; a text; b text;
BEGIN
 f:='timeax_api.public_worker_nip_manage(text,text,text,jsonb)'::regprocedure;
 d:=pg_get_functiondef(f);
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'postgres'
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'d31a335368a9ff457d102035dd6cc51547e691c5c146768009cfb62aaf3cad46'
 THEN RAISE EXCEPTION 'Unexpected management definition'; END IF;
 a:=$a$ agency_office boolean;$a$;
 b:=$b$ agency_office boolean; saved_office_address text; saved_factory_address text;$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected declaration'; END IF;
 d:=replace(d,a,b);
 a:=$a$ WHERE o.id=o_id AND o.kind='agency' AND o.state='active') INTO agency_office;
 IF p_action IN ('publish','unpublish') AND (p_input->>'worksiteId')::uuid=o_id THEN$a$;
 b:=$b$ WHERE o.id=o_id AND o.kind='agency' AND o.state='active') INTO agency_office;
 IF agency_office THEN
  SELECT NULLIF(btrim(s.address),'') INTO saved_office_address
  FROM timeax_core.agency_contact_settings s WHERE s.organization_id=o_id;
 ELSIF invite_site IS NULL AND eligible THEN
  SELECT NULLIF(btrim(p.business_address),'') INTO saved_factory_address
  FROM timeax_core.factory_connection_profiles p WHERE p.organization_id=o_id;
 END IF;
 IF p_action IN ('publish','unpublish') AND (p_input->>'worksiteId')::uuid=o_id THEN$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected saved address anchor'; END IF;
 d:=replace(d,a,b);
 a:=$a$ OR NOT COALESCE(length(address) BETWEEN 5 AND 310,false) OR address~'[[:cntrl:]@]'
   THEN RAISE EXCEPTION 'Confirm publication of the exact office address'$a$;
 b:=$b$ OR NOT COALESCE(length(address) BETWEEN 5 AND 310,false) OR address~'[[:cntrl:]@]'
    OR address IS DISTINCT FROM saved_office_address
   THEN RAISE EXCEPTION 'Confirm publication of the exact office address'$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected office consent anchor'; END IF;
 d:=replace(d,a,b);
 a:=$a$ OR NOT COALESCE(length(address) BETWEEN 5 AND 310,false) OR address~'[[:cntrl:]@]'
    OR invite_address IS NOT NULL AND address IS DISTINCT FROM invite_address THEN$a$;
 b:=$b$ OR NOT COALESCE(length(address) BETWEEN 2 AND 310,false) OR address~'[[:cntrl:]@]'
   OR agency_office
   OR address IS DISTINCT FROM COALESCE(invite_address,saved_factory_address)
   OR (invite_site IS NULL AND
       (SELECT count(*) FROM timeax_core.worksites w WHERE w.owner_organization_id=o_id AND w.active)<>1) THEN$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected worksite consent anchor'; END IF;
 d:=replace(d,a,b);
 a:=$a$COALESCE(p.public_address,invite_address,'') AS "businessAddress",$a$;
 b:=$b$COALESCE(invite_address,saved_factory_address,p.public_address,'') AS "businessAddress",$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected worksite address view'; END IF;
 d:=replace(d,a,b);
 a:=$a$SELECT o_id,company_name,p.organization_id IS NOT NULL,COALESCE(p.public_address,''),false$a$;
 b:=$b$SELECT o_id,company_name,p.organization_id IS NOT NULL,COALESCE(saved_office_address,p.public_address,''),false$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected office address view'; END IF;
 d:=replace(d,a,b);
 a:=$a$INSERT INTO timeax_core.public_worker_nip_agency_offices(organization_id,public_address)
   VALUES(o_id,address) ON CONFLICT(organization_id) DO UPDATE
    SET public_address=EXCLUDED.public_address,published_at=statement_timestamp();$a$;
 b:=$b$INSERT INTO timeax_core.public_worker_nip_agency_offices(organization_id,public_address,follow_saved_address)
   VALUES(o_id,address,true) ON CONFLICT(organization_id) DO UPDATE
    SET public_address=EXCLUDED.public_address,published_at=statement_timestamp(),follow_saved_address=true;$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected office publication target'; END IF;
 d:=replace(d,a,b);
 a:=$a$INSERT INTO timeax_core.public_worker_nip_locations(organization_id,worksite_id,label,public_address)
   VALUES(o_id,site_id,LEFT(COALESCE(invite_label,company_name),120),address)
   ON CONFLICT(organization_id,worksite_id) DO UPDATE SET label=EXCLUDED.label,public_address=EXCLUDED.public_address,published_at=statement_timestamp();$a$;
 b:=$b$INSERT INTO timeax_core.public_worker_nip_locations(organization_id,worksite_id,label,public_address,follow_saved_address)
   VALUES(o_id,site_id,LEFT(COALESCE(invite_label,company_name),120),address,true)
   ON CONFLICT(organization_id,worksite_id) DO UPDATE SET label=EXCLUDED.label,public_address=EXCLUDED.public_address,published_at=statement_timestamp(),follow_saved_address=true;$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected production publication target'; END IF;
 EXECUTE replace(d,a,b);

 f:='timeax_api.public_worker_nip(text)'::regprocedure;
 d:=pg_get_functiondef(f);
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'postgres'
  OR encode(sha256(convert_to(pg_get_functiondef(f),'UTF8')),'hex')<>'c4dd20d1a77d33e4dce790998ed2f44bfb5fc0259faff47f02011024acd9e096'
 THEN RAISE EXCEPTION 'Unexpected lookup definition'; END IF;
 a:=$a$  SELECT p.organization_id AS "organizationId",p.worksite_id AS "worksiteId",p.label AS "name",p.public_address AS "address",site.kind AS "kind",$a$;
 b:=$b$  SELECT p.organization_id AS "organizationId",p.worksite_id AS "worksiteId",p.label AS "name",
  COALESCE(CASE WHEN p.follow_saved_address THEN d.exact_address END,
   CASE WHEN p.follow_saved_address AND site.kind='factory' AND d.fixed_worksite IS NULL AND
    (SELECT count(*) FROM timeax_core.worksites internal WHERE internal.owner_organization_id=site.id AND internal.active)=1
   THEN (SELECT NULLIF(btrim(profile.business_address),'') FROM timeax_core.factory_connection_profiles profile WHERE profile.organization_id=site.id) END,
   p.public_address) AS "address",site.kind AS "kind",$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected listing address anchor'; END IF;
 d:=replace(d,a,b);
 a:=$a$SELECT o.id AS organization_id,NULL::uuid AS fixed_worksite
   UNION ALL
   SELECT l.organization_id,l.worksite_id FROM timeax_core.company_location_cabinets l$a$;
 b:=$b$SELECT o.id AS organization_id,NULL::uuid AS fixed_worksite,NULL::text AS exact_address
   UNION ALL
   SELECT l.organization_id,l.worksite_id,l.street_address||', '||l.postal_code||' '||l.city FROM timeax_core.company_location_cabinets l$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected exact-site address anchor'; END IF;
 d:=replace(d,a,b);
 a:=$a$SELECT p.organization_id,p.organization_id,LEFT(o.name,120),p.public_address,'agency',$a$;
 b:=$b$SELECT p.organization_id,p.organization_id,LEFT(o.name,120),
   COALESCE(CASE WHEN p.follow_saved_address THEN (SELECT NULLIF(btrim(s.address),'') FROM timeax_core.agency_contact_settings s WHERE s.organization_id=o.id) END,p.public_address),'agency',$b$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected office listing anchor'; END IF;
 EXECUTE replace(d,a,b);
END $m$;
COMMIT;
