-- Roster-only pagination. No access predicates, grants, or stored data change.
-- The old HTTP/SQL contract remains operational for rollback.
BEGIN;
DO $operator$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Expected Timeax migration operator'; END IF;
END $operator$;
CREATE TEMP TABLE roster_page_lease ON COMMIT DROP AS
SELECT m.admin_option,m.inherit_option,m.set_option FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_setup_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
GRANT timeax_factory_setup_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres;
DO $timeax_roster_page$
DECLARE
 f regprocedure:='timeax_core.leader_team_operation(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 base constant text:='4ab215a6d2d1a1fa712001574c70826f1270649139794edee52b4250a7cbc423';
 expected constant text:='7e7bae62f58c1aef6c54f742a40f65809fc81f79df3b0b2b8543281a3d81b59d';
 anchor constant text:=$anchor$ IF p_action='leader-team-roster' THEN
$anchor$;
 addition constant text:=$addition$ IF p_action='leader-team-roster' AND p_input->'rosterSummary'='true'::jsonb THEN
  RETURN jsonb_build_object('organizationId',org,'membershipId',actor,'worksiteId',site,
   'workerScope',CASE WHEN timeax_core.leader_is_own_staff(actor) THEN 'own' ELSE 'agency' END,
   'canSendOwnTimesheets',timeax_core.leader_own_sheet_worker(actor,NULL,NULL),
   'name',(SELECT concat_ws(' ',n.first_name,n.last_name) FROM timeax_core.leader_display_names n WHERE n.membership_id=actor));
 END IF;
 IF p_action='leader-team-roster' AND p_input ? 'rosterPage' THEN
  DECLARE
   v_page jsonb:=p_input->'rosterPage';
   v_after uuid:=(v_page->>'after')::uuid;
   v_through uuid:=(v_page->>'through')::uuid;
   v_term text:=lower(COALESCE(v_page->>'query',''));
   v_workers jsonb;
   v_next uuid;
  BEGIN
   IF jsonb_typeof(v_page) IS DISTINCT FROM 'object' OR length(v_term)>80
      OR jsonb_typeof(v_page->'matches') IS DISTINCT FROM 'array'
      OR jsonb_array_length(v_page->'matches')>100
      OR (v_after IS NOT NULL AND v_through<=v_after) THEN
    RAISE EXCEPTION 'Invalid roster page' USING ERRCODE='22023';
   END IF;
   WITH page AS MATERIALIZED (
     SELECT m.id, o.name, (a.leader_id=actor AND a.valid IS TRUE) AS accepted,
        CASE WHEN a.leader_id=actor AND a.valid IS TRUE THEN a.folder_id END AS folder_id
     FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id
     LEFT JOIN LATERAL (SELECT t.leader_id,t.folder_id,(timeax_core.leader_team_has_worker(t.leader_id,t.worker_id,t.worksite_id) OR timeax_core.leader_own_sheet_worker(t.leader_id,t.worker_id,t.worksite_id)) AS valid
                        FROM timeax_core.leader_team_assignments t WHERE t.worksite_id=site AND t.worker_id=m.id) a ON true
     WHERE m.role='worker' AND m.state='active' AND timeax_team.assigned(m.id,site)
       AND timeax_core.leader_is_own_staff(actor)=(m.organization_id=org AND m.organization_kind='factory')
       AND (a.valid IS NOT TRUE OR a.leader_id=actor)
       AND EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.worksite_id=site AND g.membership_id=m.id AND g.organization_id=m.organization_id AND g.state='active')
       AND (v_after IS NULL OR m.id>v_after)
       AND (v_through IS NULL OR m.id<=v_through)
       AND (v_term='' OR strpos(lower(o.name),v_term)>0 OR (v_page->'matches') ? m.id::text)
     ORDER BY m.id LIMIT 101
   ), numbered AS (
     SELECT *,row_number() OVER (ORDER BY id) AS rn FROM page
   )
   SELECT COALESCE(jsonb_agg(jsonb_build_object('membershipId',id,'organizationName',name,'accepted',accepted,'folderId',folder_id) ORDER BY id) FILTER(WHERE rn<=100),'[]'::jsonb),
     CASE WHEN count(*)>100 THEN (array_agg(id) FILTER(WHERE rn=100))[1] ELSE v_through END
    INTO v_workers,v_next FROM numbered;
   RETURN jsonb_build_object('organizationId',org,'membershipId',actor,'worksiteId',site,
   'workerScope',CASE WHEN timeax_core.leader_is_own_staff(actor) THEN 'own' ELSE 'agency' END,
   'canSendOwnTimesheets',timeax_core.leader_own_sheet_worker(actor,NULL,NULL),
   'name',(SELECT concat_ws(' ',n.first_name,n.last_name) FROM timeax_core.leader_display_names n WHERE n.membership_id=actor),
   'folders',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name) ORDER BY f.name,f.id)
     FROM timeax_core.leader_team_folders f WHERE f.worksite_id=site AND f.leader_id=actor),'[]'::jsonb),
   'workers',v_workers,'pageAfter',v_after,'next',v_next);
  END;
 END IF;
$addition$;
BEGIN
 IF (SELECT proowner FROM pg_proc WHERE oid=f)<>'timeax_factory_setup_owner'::regrole THEN
  RAISE EXCEPTION 'Unexpected roster function owner';
 END IF;
 IF encode(sha256(convert_to(d,'UTF8')),'hex')=expected THEN RETURN; END IF;
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>base OR length(d)-length(replace(d,anchor,''))<>length(anchor) THEN
  RAISE EXCEPTION 'Unexpected roster baseline';
 END IF;
 EXECUTE replace(d,anchor,addition||anchor);
 IF encode(sha256(convert_to(pg_get_functiondef(f),'UTF8')),'hex')<>expected THEN
  RAISE EXCEPTION 'Unexpected roster fingerprint';
 END IF;
END $timeax_roster_page$;
DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO STRICT prior FROM pg_temp.roster_page_lease;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_setup_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_setup_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $restore$;
COMMIT;
