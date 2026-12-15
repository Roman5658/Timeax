-- Private worker discovery. Independent of publishing an address to visitors.
-- Install before the public-directory SQL and apply the routing guard last.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE TABLE timeax_core.worker_nip_search_settings (
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 enabled boolean NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE timeax_core.worker_nip_search_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE timeax_core.worker_nip_search_settings FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION timeax_core.worker_nip_search_enabled(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
 SELECT COALESCE((SELECT CASE
  WHEN l.organization_id IS NOT NULL THEN l.archived_at IS NULL AND EXISTS(
    SELECT 1 FROM timeax_core.company_location_invites v
    JOIN timeax_core.organizations root ON root.id=v.owner_organization_id AND root.state='active'
    WHERE v.cabinet_id=o.id AND v.owner_organization_id=l.owner_organization_id
      AND v.claimed_at IS NOT NULL AND v.revoked_at IS NULL)
    AND COALESCE(s.enabled,l.directory_visible AND l.worker_applications_enabled)
  WHEN r.organization_id IS NOT NULL AND o.kind='agency' THEN NOT EXISTS(
    SELECT 1 FROM timeax_core.worker_hidden_agencies h WHERE h.agency_id=o.id)
  WHEN r.organization_id IS NOT NULL AND o.kind='factory' THEN COALESCE(s.enabled,true)
  ELSE false END
 FROM timeax_core.organizations o
 LEFT JOIN timeax_core.company_nip_registry r ON r.organization_id=o.id
 LEFT JOIN timeax_core.company_location_cabinets l ON l.organization_id=o.id
 LEFT JOIN timeax_core.worker_nip_search_settings s ON s.organization_id=o.id
 WHERE o.id=p_org AND o.state='active'),false)
$f$;
REVOKE ALL ON FUNCTION timeax_core.worker_nip_search_enabled(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION timeax_core.lock_worker_nip_search(p_org uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
BEGIN
 PERFORM 1 FROM timeax_core.organizations WHERE id=p_org AND state='active' FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 RETURN timeax_core.worker_nip_search_enabled(p_org);
END $f$;
REVOKE ALL ON FUNCTION timeax_core.lock_worker_nip_search(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Call only from the verified owner-management RPC, never grant to its login.
CREATE FUNCTION timeax_core.set_worker_nip_search(p_org uuid,p_enabled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE v_root_nip text; is_branch boolean; o_kind text;
BEGIN
 IF p_enabled IS NULL THEN RAISE EXCEPTION 'Invalid worker search setting' USING ERRCODE='22023'; END IF;
 SELECT o.kind,r.nip,l.organization_id IS NOT NULL AND EXISTS(
   SELECT 1 FROM timeax_core.company_location_invites v
   JOIN timeax_core.organizations root ON root.id=v.owner_organization_id AND root.state='active'
   WHERE v.cabinet_id=o.id AND v.owner_organization_id=l.owner_organization_id AND v.claimed_at IS NOT NULL AND v.revoked_at IS NULL)
 INTO o_kind,v_root_nip,is_branch
 FROM timeax_core.organizations o
 LEFT JOIN timeax_core.company_nip_registry r ON r.organization_id=o.id
 LEFT JOIN timeax_core.company_location_cabinets l ON l.organization_id=o.id AND l.archived_at IS NULL
 WHERE o.id=p_org AND o.state='active';
 IF NOT FOUND OR (v_root_nip IS NULL AND NOT is_branch) THEN RAISE EXCEPTION 'Worker directory unavailable' USING ERRCODE='42501'; END IF;
 -- Shares the old agency lookup's lock and preserves its existing setting.
 IF v_root_nip IS NOT NULL AND o_kind='agency' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('timeax-worker-nip:'||v_root_nip,0));
 END IF;
 PERFORM 1 FROM timeax_core.organizations WHERE id=p_org AND state='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Worker directory unavailable' USING ERRCODE='42501'; END IF;
 IF v_root_nip IS NOT NULL AND o_kind='agency' THEN
  IF p_enabled THEN
   DELETE FROM timeax_core.worker_hidden_agencies WHERE agency_id=p_org;
  ELSE
   INSERT INTO timeax_core.worker_hidden_agencies(agency_id) VALUES(p_org) ON CONFLICT DO NOTHING;
  END IF;
 ELSE
  INSERT INTO timeax_core.worker_nip_search_settings(organization_id,enabled) VALUES(p_org,p_enabled)
  ON CONFLICT(organization_id) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=statement_timestamp();
 END IF;
 RETURN timeax_core.worker_nip_search_enabled(p_org);
END $f$;
REVOKE ALL ON FUNCTION timeax_core.set_worker_nip_search(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

-- Companion to the existing company-to-company directory. This shows an address
-- only if the existing business profile allowed it; no hidden address is exposed.
CREATE FUNCTION timeax_core.factory_worker_nip_candidates(p_nip text)
RETURNS TABLE(org_id uuid,org_name text,business_address text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
 SELECT o.id,o.name,CASE WHEN COALESCE(p.directory_visible,false) THEN COALESCE(p.business_address,'') ELSE '' END
 FROM timeax_core.company_nip_registry r
 JOIN timeax_core.organizations o ON o.id=r.organization_id AND o.kind='factory' AND o.state='active'
 LEFT JOIN timeax_core.factory_connection_profiles p ON p.organization_id=o.id
 WHERE r.nip=p_nip AND timeax_core.worker_nip_search_enabled(o.id)
  AND EXISTS(SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
   WHERE m.organization_id=o.id AND m.role='factory_admin' AND m.state='active')
$f$;
REVOKE ALL ON FUNCTION timeax_core.factory_worker_nip_candidates(text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
