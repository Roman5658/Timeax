-- Private listing of explicit cabinet/site pairs. Callers must first enforce
-- the corresponding worker/agency session and terms guards. A listing is not access.
BEGIN;
CREATE FUNCTION timeax_core.company_location_candidates(p_nip text,p_for_worker boolean)
 RETURNS TABLE(cabinet_id uuid,worksite_id uuid,kind text,name text,city text,postal_code text,street_address text)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT l.organization_id,l.worksite_id,l.organization_kind,l.label,l.city,l.postal_code,l.street_address
 FROM timeax_core.company_nip_registry r
 JOIN timeax_core.organizations owner ON owner.id=r.organization_id AND owner.state='active'
 JOIN timeax_core.company_location_cabinets l ON l.owner_organization_id=owner.id
 JOIN timeax_core.organizations cabinet ON cabinet.id=l.organization_id AND cabinet.state='active'
 JOIN timeax_core.worksites w ON w.id=l.worksite_id AND w.owner_organization_id=cabinet.id AND w.active
 WHERE r.nip=p_nip AND l.archived_at IS NULL AND l.directory_visible
 AND (p_for_worker AND l.worker_applications_enabled OR NOT p_for_worker AND l.organization_kind='factory')
 ORDER BY l.city,l.postal_code,l.street_address,l.organization_id;
$fn$;
REVOKE ALL ON FUNCTION timeax_core.company_location_candidates(text,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION timeax_core.company_location_target(p_nip text,p_cabinet uuid,p_worksite uuid,p_for_worker boolean)
 RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT EXISTS (SELECT 1 FROM timeax_core.company_location_candidates(p_nip,p_for_worker) c
  WHERE c.cabinet_id=p_cabinet AND c.worksite_id=p_worksite);
$fn$;
REVOKE ALL ON FUNCTION timeax_core.company_location_target(text,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
