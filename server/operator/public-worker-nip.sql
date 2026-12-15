-- Optional public surface. No existing public/authenticated data is backfilled.
-- Only an operator may explicitly publish verified and consented locations.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE ROLE timeax_public_nip_login NOLOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS CONNECTION LIMIT 2;
CREATE TABLE timeax_core.public_worker_nip_locations(
 organization_id uuid NOT NULL,
 worksite_id uuid NOT NULL,
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 2 AND 120 AND label !~ '[[:cntrl:]]'),
 public_address text NOT NULL CHECK(length(btrim(public_address)) BETWEEN 2 AND 310 AND public_address !~ '[[:cntrl:]]'),
 published_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 PRIMARY KEY(organization_id,worksite_id),
 FOREIGN KEY(organization_id,worksite_id) REFERENCES timeax_core.worksites(owner_organization_id,id) ON DELETE CASCADE
);
ALTER TABLE timeax_core.public_worker_nip_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE timeax_core.public_worker_nip_locations FROM PUBLIC,anon,authenticated,service_role,timeax_public_nip_login;
-- Function owner is the existing location-cabinet operator; the login gets one projection only.
CREATE FUNCTION timeax_api.public_worker_nip(p_nip text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE result jsonb;
BEGIN
 IF session_user<>'timeax_public_nip_login' THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 IF NOT COALESCE(p_nip ~ '^[0-9]{10}$',false) THEN RETURN '[]'::jsonb; END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q.name,q.address,q."organizationId",q."worksiteId"),'[]'::jsonb) INTO result FROM (
  SELECT p.organization_id AS "organizationId",p.worksite_id AS "worksiteId",p.label AS "name",p.public_address AS "address",site.kind AS "kind",
   timeax_core.worker_nip_search_enabled(p.organization_id) AS "acceptsWorkerApplications"
  FROM timeax_core.company_nip_registry r JOIN timeax_core.organizations o ON o.id=r.organization_id AND o.state='active'
  CROSS JOIN LATERAL (
   SELECT o.id AS organization_id,NULL::uuid AS fixed_worksite
   UNION ALL
   SELECT l.organization_id,l.worksite_id FROM timeax_core.company_location_cabinets l
   WHERE l.owner_organization_id=o.id AND l.archived_at IS NULL AND EXISTS(
    SELECT 1 FROM timeax_core.company_location_invites i WHERE i.cabinet_id=l.organization_id AND i.owner_organization_id=o.id
      AND i.claimed_at IS NOT NULL AND i.revoked_at IS NULL)
  ) d
  JOIN timeax_core.public_worker_nip_locations p ON p.organization_id=d.organization_id AND
   (d.fixed_worksite IS NULL OR p.worksite_id=d.fixed_worksite)
  JOIN timeax_core.organizations site ON site.id=p.organization_id AND site.state='active' AND site.kind IN ('agency','factory')
  JOIN timeax_core.worksites w ON w.owner_organization_id=site.id AND w.id=p.worksite_id AND w.active
  WHERE r.nip=p_nip
  ORDER BY p.label,p.public_address,p.organization_id,p.worksite_id LIMIT 50
 ) q;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION timeax_api.public_worker_nip(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_public_nip_login;
GRANT EXECUTE ON FUNCTION timeax_api.public_worker_nip(text) TO timeax_public_nip_login;

-- Extend the current exact-site worker application RPC for published root
-- offices only; leave legacy invited-location checks/roles and writes intact.
-- Deployment requires verifying/pinning the current full inner definition
-- against this reviewed source before installation.
DO $guard$
DECLARE fn regprocedure:='timeax_core.submit_selected_location_application(text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 anchor text:=$a$ IF NOT FOUND THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501'; END IF;
 SELECT kind INTO STRICT v_kind FROM timeax_core.organizations WHERE id=branch;$a$;
 patch text:=$p$ IF NOT FOUND THEN
  PERFORM 1 FROM timeax_core.public_worker_nip_locations p
  JOIN timeax_core.company_nip_registry r ON r.organization_id=p.organization_id AND r.nip=selected_nip
  JOIN timeax_core.organizations o ON o.id=p.organization_id AND o.state='active'
  JOIN timeax_core.worksites w ON w.owner_organization_id=o.id AND w.id=p.worksite_id AND w.active
  WHERE p.organization_id=branch AND p.worksite_id=site FOR SHARE OF p,r,o,w;
  IF NOT FOUND THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501'; END IF;
 END IF;
 IF NOT timeax_core.worker_nip_search_enabled(branch) THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501'; END IF;
 SELECT kind INTO STRICT v_kind FROM timeax_core.organizations WHERE id=branch;$p$;
BEGIN
 IF encode(sha256(convert_to(def,'UTF8')),'hex') IS DISTINCT FROM '1bccca4c1c10ba52eafc332344508cb7f03cfddf80121c24faf4c5689cf0e479' THEN
  RAISE EXCEPTION 'Unreviewed exact-site application function';
 END IF;
 IF (length(def)-length(replace(def,anchor,'')))<>length(anchor) THEN RAISE EXCEPTION 'Unexpected exact-site application function'; END IF;
 EXECUTE replace(def,anchor,patch);
END $guard$;
SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_core.submit_selected_location_application(text,text,jsonb)'::regprocedure),'UTF8')),'hex') AS public_selected_application_sha256;
SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_api.public_worker_nip(text)'::regprocedure),'UTF8')),'hex') AS public_worker_nip_sha256;
COMMIT;
