-- Extend stationary NFC scope only to two-sided, active factory connections.
-- Apply before the factory hours policy migration. This does not enable connected
-- NFC yet: the existing card lifecycle and calendar still reject foreign sites.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF current_user<>'postgres' OR EXISTS(
   SELECT 1 FROM pg_roles WHERE rolname IN
    ('timeax_stationary_registry_owner','timeax_nfc_calendar_owner','timeax_factory_timecards_owner')
    AND (rolcanlogin OR rolbypassrls OR rolsuper)
 ) OR (SELECT count(*) FROM pg_roles WHERE rolname IN
    ('timeax_stationary_registry_owner','timeax_nfc_calendar_owner','timeax_factory_timecards_owner'))<>3
 THEN RAISE EXCEPTION 'Unexpected stationary NFC operator roles'; END IF;
END
$guard$;
-- Row locks serialize the permission decision with disconnection. UPDATE
-- privilege is only provided to allow the lock; restrictive policies block writes.
GRANT SELECT (factory_id,agency_id,worksite_id,state), UPDATE (state)
 ON timeax_core.factory_connection_requests TO timeax_stationary_registry_owner;
CREATE POLICY stationary_nfc_link_read ON timeax_core.factory_connection_requests
 FOR SELECT TO timeax_stationary_registry_owner USING (state='active');
CREATE POLICY stationary_nfc_link_lock ON timeax_core.factory_connection_requests
 FOR UPDATE TO timeax_stationary_registry_owner USING (state='active') WITH CHECK (false);
CREATE POLICY stationary_nfc_link_no_write ON timeax_core.factory_connection_requests AS RESTRICTIVE
 FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
GRANT SELECT (owner_organization_id,organization_id,worksite_id,state), UPDATE (state)
 ON timeax_core.worksite_organization_grants TO timeax_stationary_registry_owner;
CREATE POLICY stationary_nfc_org_grant_read ON timeax_core.worksite_organization_grants
 FOR SELECT TO timeax_stationary_registry_owner USING (state='active');
CREATE POLICY stationary_nfc_org_grant_lock ON timeax_core.worksite_organization_grants
 FOR UPDATE TO timeax_stationary_registry_owner USING (state='active') WITH CHECK (false);
CREATE POLICY stationary_nfc_org_grant_no_write ON timeax_core.worksite_organization_grants AS RESTRICTIVE
 FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);

CREATE TEMP TABLE connected_nfc_scope_lease ON COMMIT DROP AS
 SELECT r.rolname,
    has_schema_privilege(r.rolname,'timeax_core','CREATE') AS had_create,
    m.admin_option,m.inherit_option,m.set_option
 FROM pg_roles r LEFT JOIN pg_auth_members m
 ON m.roleid=r.oid AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole
 WHERE r.rolname='timeax_stationary_registry_owner';
GRANT timeax_stationary_registry_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_core TO timeax_stationary_registry_owner;
SET LOCAL ROLE timeax_stationary_registry_owner;
CREATE FUNCTION timeax_core.connected_nfc_site(p_site uuid,p_agency uuid,p_lock boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
BEGIN
 IF p_site IS NULL OR p_agency IS NULL OR p_lock IS NULL THEN RETURN false; END IF;
 IF p_lock THEN
  PERFORM 1 FROM timeax_core.worksites w
   JOIN timeax_core.organizations f ON f.id=w.owner_organization_id AND f.kind='factory' AND f.state='active'
   JOIN timeax_core.organizations a ON a.id=p_agency AND a.kind='agency' AND a.state='active'
   JOIN timeax_core.factory_connection_requests c ON c.worksite_id=w.id AND c.factory_id=f.id
    AND c.agency_id=a.id AND c.state='active'
   JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.id AND g.owner_organization_id=f.id
    AND g.organization_id=a.id AND g.state='active'
   WHERE w.id=p_site AND w.active FOR SHARE OF w,f,a,c,g;
 ELSE
  PERFORM 1 FROM timeax_core.worksites w
   JOIN timeax_core.organizations f ON f.id=w.owner_organization_id AND f.kind='factory' AND f.state='active'
   JOIN timeax_core.organizations a ON a.id=p_agency AND a.kind='agency' AND a.state='active'
   JOIN timeax_core.factory_connection_requests c ON c.worksite_id=w.id AND c.factory_id=f.id
    AND c.agency_id=a.id AND c.state='active'
   JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.id AND g.owner_organization_id=f.id
    AND g.organization_id=a.id AND g.state='active'
   WHERE w.id=p_site AND w.active;
 END IF;
 RETURN FOUND;
END
$f$;
REVOKE ALL ON FUNCTION timeax_core.connected_nfc_site(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.connected_nfc_site(uuid,uuid,boolean) TO timeax_nfc_calendar_owner,postgres;
CREATE FUNCTION timeax_core.connected_nfc_is_enabled(p_site uuid,p_agency uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
 SELECT timeax_core.connected_nfc_site(p_site,p_agency,false) AND EXISTS(
  SELECT 1 FROM timeax_core.agency_worksite_preferences p
   JOIN timeax_core.nfc_calendar_cards c ON c.organization_id=p.organization_id AND c.worksite_id=p.worksite_id
   JOIN timeax_core.nfc_stationary_key_envelopes k ON k.card_id=c.id
   WHERE p.worksite_id=p_site AND p.organization_id=p_agency AND p.planned_time_mode='nfc_stationary'
     AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL
 );
$f$;
REVOKE ALL ON FUNCTION timeax_core.connected_nfc_is_enabled(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.connected_nfc_is_enabled(uuid,uuid) TO timeax_factory_timecards_owner;
RESET ROLE;
DO $lease$
DECLARE old record;
BEGIN
 SELECT * INTO STRICT old FROM pg_temp.connected_nfc_scope_lease;
 IF NOT old.had_create THEN
  REVOKE CREATE ON SCHEMA timeax_core FROM timeax_stationary_registry_owner;
 END IF;
 IF old.admin_option IS NULL THEN
  REVOKE timeax_stationary_registry_owner FROM postgres GRANTED BY postgres;
 ELSE
  EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   old.rolname,old.admin_option::text,old.inherit_option::text,old.set_option::text);
 END IF;
END
$lease$;
COMMIT;
