-- Additive read projection. Existing profile writes, NIP/address and ACLs stay unchanged.
-- Apply after the pinned agency profile registered identity + required address migration.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';

CREATE FUNCTION timeax_core.agency_connected_production_identity(p_agency uuid,p_factory uuid,p_site uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $f$
 WITH scope_ok AS (
  SELECT w.id
  FROM timeax_core.worksites w
  JOIN timeax_core.organizations o ON o.id=w.owner_organization_id AND o.kind='factory' AND o.state='active'
  JOIN timeax_core.factory_connection_requests c ON c.worksite_id=w.id AND c.factory_id=o.id AND c.agency_id=p_agency AND c.state='active'
  JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.id AND g.owner_organization_id=o.id AND g.organization_id=p_agency AND g.state='active'
  WHERE w.id=p_site AND w.owner_organization_id=p_factory AND w.active
 ), matched AS (
  SELECT r.nip,l.street_address||', '||l.postal_code||' '||l.city AS address,'location' AS address_kind
  FROM scope_ok
  JOIN timeax_core.company_location_cabinets l ON l.organization_id=p_factory AND l.worksite_id=scope_ok.id
   AND l.organization_kind='factory' AND l.archived_at IS NULL AND l.directory_visible
  JOIN timeax_core.organizations owner ON owner.id=l.owner_organization_id AND owner.kind='factory' AND owner.state='active'
  JOIN timeax_core.company_nip_registry r ON r.organization_id=owner.id
  UNION ALL
  SELECT r.nip,p.business_address,'organization'
  FROM scope_ok
  JOIN timeax_core.company_nip_registry r ON r.organization_id=p_factory
  JOIN timeax_core.organizations factory ON factory.id=p_factory AND factory.self_reported_nip=r.nip
  JOIN timeax_core.factory_connection_profiles p ON p.organization_id=p_factory AND p.directory_visible AND length(btrim(p.business_address))>0
  WHERE NOT EXISTS(SELECT 1 FROM timeax_core.company_location_cabinets l WHERE l.organization_id=p_factory)
    AND NOT EXISTS(SELECT 1 FROM timeax_core.worksites other WHERE other.owner_organization_id=p_factory AND other.active AND other.id<>p_site)
 )
 SELECT jsonb_build_object('nip',nip,'address',address,'addressKind',address_kind) FROM matched LIMIT 1
$f$;
REVOKE ALL ON FUNCTION timeax_core.agency_connected_production_identity(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $migration$
DECLARE target constant regprocedure:='timeax_api.agency_profile(text,text,uuid,text)'::regprocedure;
 old_ddl text:=pg_get_functiondef(target);
 before_sha constant text:='876cb72cd60184fc080658e97e58d03a59473ca87ac249e845136256c06b6fdf';
 after_sha constant text:='b8d2083e9d7494a9b90f9ad4d6f89a52e52bb464009d528caee0070c155d7202';
 new_ddl text;
 needle constant text:=$a$'connected',connected,'name',$a$;
 addition constant text:=$b$'connected',connected,
   'productionIdentity',CASE WHEN connected THEN timeax_core.agency_connected_production_identity(p_org,site_owner,site_id) ELSE NULL END,
   'name',$b$;
BEGIN
 IF NOT COALESCE(before_sha ~ '^[a-f0-9]{64}$' AND after_sha ~ '^[a-f0-9]{64}$',false)
   OR encode(sha256(convert_to(old_ddl,'UTF8')),'hex')<>before_sha
   OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'postgres'::regrole
   OR length(old_ddl)-length(replace(old_ddl,needle,''))<>length(needle)
 THEN RAISE EXCEPTION 'Unreviewed agency profile baseline'; END IF;
 new_ddl:=replace(old_ddl,needle,addition);
 IF encode(sha256(convert_to(new_ddl,'UTF8')),'hex')<>after_sha
 THEN RAISE EXCEPTION 'Unreviewed agency profile result'; END IF;
 EXECUTE new_ddl;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>after_sha
 THEN RAISE EXCEPTION 'Agency profile fingerprint changed unexpectedly'; END IF;
END $migration$;
COMMIT;
