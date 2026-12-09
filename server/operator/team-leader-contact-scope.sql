-- Requires the reviewed leader_team_has_worker predicate from the leader roster migration.
-- Names and outgoing entries are projected only within the current foreman scope.
-- Deploy the code accepting both exact fingerprints first. Public Team RPC:
-- 3e1de17cad9d2b41a0e18928d1fe76e12589034cffcc80eea06458c8404afdbc ->
-- 4be7389f767d3f50e1ccc362461f25d3b4d142fe90041212408c66cef3908f32.
-- No message, membership or historical entry is written here.
BEGIN;
CREATE TEMP TABLE foreman_team_workflow_lease ON COMMIT DROP AS
SELECT m.admin_option,m.inherit_option,m.set_option
FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_team_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Expected Timeax migration operator'; END IF;
 EXECUTE 'GRANT timeax_team_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
END $lease$;
DO $scope$
DECLARE
 contact oid;
 leader_outbox_anchor constant text := $anchor$WHERE (e.sender=m.id AND (m.role<>'factory_admin'$anchor$;
 leader_outbox_patched constant text := $patch$WHERE (e.sender=m.id AND (m.role<>'team_leader' OR EXISTS(SELECT 1 FROM timeax_team.deliveries active_peer WHERE active_peer.entry_id=e.id AND timeax_team.can_contact(m.id,active_peer.recipient,e.site_id))) AND (m.role<>'factory_admin'$patch$;
 outbox_targets_anchor constant text := $anchor$'read',d.read_at IS NOT NULL,'recipients',CASE WHEN e.sender=m.id THEN (SELECT COALESCE(jsonb_agg(z.recipient),'[]') FROM timeax_team.deliveries z WHERE z.entry_id=e.id) ELSE '[]'::jsonb END,'recipientCount',CASE WHEN e.sender=m.id THEN (SELECT count(*) FROM timeax_team.deliveries z WHERE z.entry_id=e.id) ELSE NULL END$anchor$;
 outbox_targets_patched constant text := $patch$'read',d.read_at IS NOT NULL,'canManage',CASE WHEN e.sender=m.id AND m.role='team_leader' AND e.kind='schedule' THEN NOT EXISTS(SELECT 1 FROM timeax_team.deliveries prior_peer WHERE prior_peer.entry_id=e.id AND NOT timeax_team.can_contact(m.id,prior_peer.recipient,e.site_id)) END,'recipients',CASE WHEN e.sender=m.id THEN (SELECT COALESCE(jsonb_agg(z.recipient),'[]') FROM timeax_team.deliveries z WHERE z.entry_id=e.id AND (m.role<>'team_leader' OR timeax_team.can_contact(m.id,z.recipient,e.site_id))) ELSE '[]'::jsonb END,'recipientCount',CASE WHEN e.sender=m.id THEN (SELECT count(*) FROM timeax_team.deliveries z WHERE z.entry_id=e.id AND (m.role<>'team_leader' OR timeax_team.can_contact(m.id,z.recipient,e.site_id))) ELSE NULL END$patch$;
 manage_guard_anchor constant text := $anchor$IF EXISTS(SELECT 1 FROM unnest(targets) r WHERE NOT timeax_team.can_contact(m.id,r,site)) THEN RAISE EXCEPTION 'Current scope required'$anchor$;
 manage_guard_patched constant text := $patch$IF (m.role='team_leader' AND COALESCE(cardinality(targets),0)=0) OR EXISTS(SELECT 1 FROM unnest(targets) r WHERE NOT timeax_team.can_contact(m.id,r,site)) THEN RAISE EXCEPTION 'Current scope required'$patch$;
 main constant regprocedure := 'timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 main_ddl text := pg_get_functiondef(main);
 recipients_anchor constant text := $anchor$'id',r.id,'role',r.role,'organizationName',o.name,'organizationId',o.id,'worksiteIds'$anchor$;
 recipients_with_label constant text := $label$'id',r.id,'role',r.role,'organizationName',o.name,'organizationId',o.id,'displayName',CASE WHEN r.role='team_leader' THEN timeax_core.leader_team_display_name(r.id) END,'worksiteIds'$label$;
 c text;
 owner_oid constant oid := 'timeax_team_owner'::regrole;
 worker_leader constant text := $anchor$(a.role='worker' AND b.role='team_leader' AND timeax_team.assigned(a.id,p_site) AND timeax_team.assigned(b.id,p_site))$anchor$;
 leader_worker constant text := $anchor$(a.role='team_leader' AND b.role='worker' AND timeax_team.assigned(a.id,p_site) AND timeax_team.assigned(b.id,p_site))$anchor$;
 agency_leader constant text := $anchor$WHERE c.worksite_id=p_site AND c.organization_id=a.organization_id AND c.state='active'))$anchor$;
 leader_agency constant text := $anchor$WHERE c.worksite_id=p_site AND c.organization_id=b.organization_id AND c.state='active'))$anchor$;
BEGIN
 SELECT p.oid INTO STRICT contact FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='timeax_team' AND p.proname='can_contact' AND oidvectortypes(p.proargtypes)='uuid, uuid, uuid';
 c:=pg_get_functiondef(contact);
 IF encode(sha256(convert_to(c,'UTF8')),'hex')<>'2fd7b34a0f51def037689a63dd2cf46995658e358a32e0e7ff7448852fc5b5e6'
    OR encode(sha256(convert_to(main_ddl,'UTF8')),'hex')<>'3e1de17cad9d2b41a0e18928d1fe76e12589034cffcc80eea06458c8404afdbc'
    OR (SELECT proowner FROM pg_proc WHERE oid=contact)<>owner_oid
    OR (SELECT proowner FROM pg_proc WHERE oid=main)<>owner_oid
    OR to_regprocedure('timeax_core.leader_team_display_name(uuid)') IS NULL
    OR NOT has_function_privilege(owner_oid,'timeax_core.leader_team_display_name(uuid)','EXECUTE')
    OR EXISTS(SELECT 1 FROM unnest(ARRAY[recipients_anchor,leader_outbox_anchor,outbox_targets_anchor,manage_guard_anchor]) AS anchor(t)
          WHERE (length(main_ddl)-length(replace(main_ddl,t,'')))/length(t)<>1)
    OR to_regprocedure('timeax_core.leader_team_has_worker(uuid,uuid,uuid)') IS NULL
    OR NOT has_function_privilege(owner_oid,'timeax_core.leader_team_has_worker(uuid,uuid,uuid)','EXECUTE')
    OR EXISTS(SELECT 1 FROM unnest(ARRAY[worker_leader,leader_worker,agency_leader,leader_agency]) AS anchor(t)
          WHERE (length(c)-length(replace(c,t,'')))/length(t)<>1)
 THEN RAISE EXCEPTION 'Unexpected private contact function or leader roster scope'; END IF;
 c:=replace(c,worker_leader,left(worker_leader,-1)||' AND timeax_core.leader_team_has_worker(b.id,a.id,p_site))');
 c:=replace(c,leader_worker,left(leader_worker,-1)||' AND timeax_core.leader_team_has_worker(a.id,b.id,p_site))');
 c:=replace(c,agency_leader,left(agency_leader,-1)||$predicate$ AND EXISTS(
    SELECT 1 FROM timeax_core.worksite_membership_grants link
    JOIN timeax_core.memberships worker ON worker.id=link.membership_id AND worker.organization_id=a.organization_id
    WHERE link.worksite_id=p_site AND link.organization_id=a.organization_id AND worker.role='worker'
      AND timeax_team.assigned(worker.id,p_site) AND timeax_core.leader_team_has_worker(b.id,worker.id,p_site)))$predicate$);
 c:=replace(c,leader_agency,left(leader_agency,-1)||$predicate$ AND EXISTS(
    SELECT 1 FROM timeax_core.worksite_membership_grants link
    JOIN timeax_core.memberships worker ON worker.id=link.membership_id AND worker.organization_id=b.organization_id
    WHERE link.worksite_id=p_site AND link.organization_id=b.organization_id AND worker.role='worker'
      AND timeax_team.assigned(worker.id,p_site) AND timeax_core.leader_team_has_worker(a.id,worker.id,p_site)))$predicate$);
 -- Obtain a temporary SET/INHERIT lease by the established deployment procedure.
 -- Do not grant the runtime login access to the private contact/pairing functions.
 EXECUTE c;
 main_ddl:=replace(main_ddl,recipients_anchor,recipients_with_label);
 main_ddl:=replace(main_ddl,leader_outbox_anchor,leader_outbox_patched);
 main_ddl:=replace(main_ddl,outbox_targets_anchor,outbox_targets_patched);
 main_ddl:=replace(main_ddl,manage_guard_anchor,manage_guard_patched);
 EXECUTE main_ddl;
END;
$scope$;
DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO STRICT prior FROM pg_temp.foreman_team_workflow_lease;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_team_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_team_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $restore$;
COMMIT;
