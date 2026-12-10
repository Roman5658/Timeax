-- Add direct-factory timesheets to an agency foreman only after an explicit
-- assignment by the factory office. Do not change connected-agency ledgers.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='20s';
DO $verify$
DECLARE r record;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Timeax migration operator required'; END IF;
 FOR r IN SELECT * FROM (VALUES
 ('timeax_core.leader_team_operation(text,text,text,jsonb)','timeax_factory_setup_owner','e28db2fc787abe344c26ecb814001584a10021797a7a992f4bca27b8fe586eaf'),
 ('timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)','postgres','15ff34868470ff256531af2dce903e9d8f88ad6502ee552727ae0d5376ac8abf'),
 ('timeax_core.factory_own_staff_report(uuid,date,uuid[],uuid,uuid)','postgres','0805aedc779c45694d33d35a1e6ce4d0ccd3b85fed6df364d137c2b701a0e3e4')
 ) AS x(signature,owner_name,fingerprint) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(r.signature) AND p.proowner=r.owner_name::regrole AND
   encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex')=r.fingerprint)
  THEN RAISE EXCEPTION 'Unexpected timesheet baseline %',r.signature; END IF;
 END LOOP;
END $verify$;
CREATE TEMP TABLE mixed_foreman_role_lease ON COMMIT DROP AS
SELECT m.admin_option,m.inherit_option,m.set_option,
 has_schema_privilege('timeax_factory_setup_owner','timeax_core','CREATE') AS had_schema_create
 FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_setup_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
GRANT timeax_factory_setup_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres;
DO $schema_lease$
BEGIN
 IF NOT (SELECT had_schema_create FROM pg_temp.mixed_foreman_role_lease) THEN
  GRANT CREATE ON SCHEMA timeax_core TO timeax_factory_setup_owner;
 END IF;
END $schema_lease$;
CREATE FUNCTION timeax_core.leader_own_sheet_worker(p_leader uuid,p_worker uuid,p_site uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $guard$
 SELECT EXISTS(
  SELECT 1 FROM timeax_core.leader_team_assignments a
  JOIN timeax_core.memberships l ON l.id=a.leader_id AND l.organization_kind='factory' AND l.role='team_leader' AND l.state='active'
  JOIN timeax_core.memberships m ON m.id=a.worker_id AND m.organization_id=l.organization_id AND m.organization_kind='factory' AND m.role='worker' AND m.state='active'
  JOIN timeax_core.worksites w ON w.id=a.worksite_id AND w.owner_organization_id=l.organization_id AND w.active
  WHERE a.leader_id=p_leader AND (p_worker IS NULL OR a.worker_id=p_worker) AND (p_site IS NULL OR a.worksite_id=p_site)
   AND timeax_team.assigned(a.leader_id,a.worksite_id) AND timeax_team.assigned(a.worker_id,a.worksite_id)
 );
$guard$;
ALTER FUNCTION timeax_core.leader_own_sheet_worker(uuid,uuid,uuid) OWNER TO timeax_factory_setup_owner;
REVOKE ALL ON FUNCTION timeax_core.leader_own_sheet_worker(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login,timeax_factory_timecards_login;
GRANT EXECUTE ON FUNCTION timeax_core.leader_own_sheet_worker(uuid,uuid,uuid) TO postgres;
DO $patch$
DECLARE r record; d text; previous regprocedure;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 (1,'timeax_core.leader_team_operation(text,text,text,jsonb)',
    $old$'canAssignOwnStaff',true,$old$,$new$'canAssignOwnStaff',true,'canAssignOwnTimesheets',true,$new$),
 (2,'timeax_core.leader_team_operation(text,text,text,jsonb)',
    $old$WHERE timeax_core.leader_is_own_staff(a.leader_id)
        AND timeax_core.leader_team_has_worker(a.leader_id,a.worker_id,a.worksite_id)$old$,
    $new$WHERE timeax_core.leader_own_sheet_worker(a.leader_id,a.worker_id,a.worksite_id)$new$),
 (3,'timeax_core.leader_team_operation(text,text,text,jsonb)',
    $old$IF next_count<>2 OR NOT timeax_core.leader_is_own_staff(lead)
      OR NOT timeax_team.assigned(lead,site)$old$,$new$IF next_count<>2
      OR NOT timeax_team.assigned(lead,site)$new$),
 (4,'timeax_core.leader_team_operation(text,text,text,jsonb)',
    $old$IF NOT timeax_core.leader_team_has_worker(lead,target,site)$old$,$new$IF NOT timeax_core.leader_own_sheet_worker(lead,target,site)$new$),
 (5,'timeax_core.leader_team_operation(text,text,text,jsonb)',
    $old$'workerScope',CASE WHEN timeax_core.leader_is_own_staff(actor) THEN 'own' ELSE 'agency' END,$old$,
    $new$'workerScope',CASE WHEN timeax_core.leader_is_own_staff(actor) THEN 'own' ELSE 'agency' END,
   'canSendOwnTimesheets',timeax_core.leader_own_sheet_worker(actor,NULL,NULL),$new$),
 (6,'timeax_core.leader_team_operation(text,text,text,jsonb)',
    $old$timeax_core.leader_team_has_worker(t.leader_id,t.worker_id,t.worksite_id) AS valid$old$,
    $new$(timeax_core.leader_team_has_worker(t.leader_id,t.worker_id,t.worksite_id) OR timeax_core.leader_own_sheet_worker(t.leader_id,t.worker_id,t.worksite_id)) AS valid$new$),
 (7,'timeax_core.leader_team_operation(text,text,text,jsonb)',
    $old$AND timeax_core.leader_team_has_worker(assigned_leader,target,site)
  THEN$old$,$new$AND (timeax_core.leader_team_has_worker(assigned_leader,target,site) OR timeax_core.leader_own_sheet_worker(assigned_leader,target,site))
  THEN$new$),
 (8,'timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)',
    $old$OR leader AND NOT timeax_core.leader_is_own_staff(p_member)$old$,
    $new$OR leader AND NOT timeax_core.leader_is_own_staff(p_member)
    AND (p_action NOT IN ('own-staff-context','own-staff-history','own-staff-delivery-preview','own-staff-send-sheet','own-staff-delivery-read')
     OR NOT timeax_core.leader_own_sheet_worker(p_member,NULL,NULL))$new$),
 (9,'timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)',
    $old$leader AND timeax_core.leader_team_has_worker(p_member,m.id,w.id)$old$,$new$leader AND timeax_core.leader_own_sheet_worker(p_member,m.id,w.id)$new$),
 (10,'timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)',
    $old$leader AND timeax_core.leader_team_has_worker(p_member,s.member_id,s.worksite_id)$old$,$new$leader AND timeax_core.leader_own_sheet_worker(p_member,s.member_id,s.worksite_id)$new$),
 (11,'timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)',
    $old$AND (NOT leader OR timeax_core.leader_team_has_worker(p_member,m.id,v_site))$old$,
    $new$AND (NOT leader OR timeax_core.leader_own_sheet_worker(p_member,m.id,v_site))$new$),
 (12,'timeax_core.factory_own_staff_report(uuid,date,uuid[],uuid,uuid)',
    $old$OR timeax_core.leader_team_has_worker(p_leader,s.member_id,s.worksite_id)$old$,
    $new$OR timeax_core.leader_own_sheet_worker(p_leader,s.member_id,s.worksite_id)$new$)
 ) AS x(position,signature,old_text,new_text) ORDER BY position LOOP
  IF previous IS DISTINCT FROM r.signature::regprocedure THEN
   IF previous IS NOT NULL THEN EXECUTE d; END IF;
   previous:=r.signature::regprocedure;
   d:=pg_get_functiondef(previous);
  END IF;
  IF length(d)-length(replace(d,r.old_text,''))<>length(r.old_text)
   THEN RAISE EXCEPTION 'Unexpected timesheet anchor %',r.position; END IF;
  d:=replace(d,r.old_text,r.new_text);
 END LOOP;
 EXECUTE d;
END $patch$;
DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO STRICT prior FROM pg_temp.mixed_foreman_role_lease;
 IF NOT prior.had_schema_create THEN
  REVOKE CREATE ON SCHEMA timeax_core FROM timeax_factory_setup_owner;
 END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_setup_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_setup_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $restore$;
COMMIT;
