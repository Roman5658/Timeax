-- Allow factory admins to place direct staff in explicitly own-staff foremen's teams.
-- Apply only after factory-own-staff-leaders.sql and deploying the reviewed factory_setup transition.
BEGIN;
DO $operator$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Expected Timeax migration operator'; END IF;
END $operator$;
CREATE TEMP TABLE admin_assign_own_staff_team_lease ON COMMIT DROP AS
SELECT m.admin_option,m.inherit_option,m.set_option FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_setup_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
GRANT timeax_factory_setup_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres;

DO $scope$
DECLARE
 fn regprocedure; d text; change record;
BEGIN
 fn:='timeax_core.leader_team_operation(text,text,text,jsonb)'::regprocedure;
 d:=pg_get_functiondef(fn);
 IF (SELECT proowner FROM pg_proc WHERE oid=fn)<>'timeax_factory_setup_owner'::regrole
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'97869c376ee212bf29cf3e5e47d9e460a2bd75443eaf0c82822d1ae64167e359'
 THEN RAISE EXCEPTION 'Unexpected operation baseline'; END IF;
 FOR change IN SELECT * FROM (VALUES
  ($anchor$IF p_action IN ('leader-team-admin','leader-team-name','leader-team-disable','leader-team-transfer') THEN$anchor$,$patch$IF p_action IN ('leader-team-admin','leader-team-name','leader-team-disable','leader-team-transfer','leader-team-assign-own') THEN$patch$),
  ($anchor$    'pending',COALESCE((SELECT$anchor$,$patch$    'canAssignOwnStaff',true,
    'ownStaffTeamAssignments',COALESCE((SELECT jsonb_agg(q.row) FROM (
      SELECT jsonb_build_object('worksiteId',a.worksite_id,'leaderId',a.leader_id,'workerId',a.worker_id,'folderId',a.folder_id) AS row
      FROM timeax_core.leader_team_assignments a JOIN timeax_core.worksites w ON w.id=a.worksite_id AND w.owner_organization_id=org
      WHERE timeax_core.leader_is_own_staff(a.leader_id)
        AND timeax_core.leader_team_has_worker(a.leader_id,a.worker_id,a.worksite_id)
      ORDER BY a.worksite_id,a.leader_id,a.worker_id LIMIT 1000
    ) q),'[]'::jsonb),
    'pending',COALESCE((SELECT$patch$),
  ($anchor$  IF p_action='leader-team-transfer' THEN$anchor$,$patch$  IF p_action='leader-team-assign-own' THEN
   IF site IS NULL OR lead IS NULL OR target IS NULL OR lead=target
    OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR NOT (p_input ? 'folderId')
    OR p_input-ARRAY['organizationId','worksiteId','leaderId','workerId','folderId','confirmed']<>'{}'::jsonb
    THEN RAISE EXCEPTION 'Invalid own staff assignment' USING ERRCODE='22023'; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||site::text,0));
   PERFORM 1 FROM timeax_core.worksites w WHERE w.id=site AND w.owner_organization_id=org AND w.active FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Owned worksite required' USING ERRCODE='42501'; END IF;
   PERFORM 1 FROM timeax_core.memberships m
    WHERE m.organization_id=org AND m.organization_kind='factory' AND m.state='active'
      AND (m.id=lead AND m.role='team_leader' OR m.id=target AND m.role='worker') ORDER BY m.id FOR SHARE;
   GET DIAGNOSTICS next_count=ROW_COUNT;
   IF next_count<>2 OR NOT timeax_core.leader_is_own_staff(lead)
      OR NOT timeax_team.assigned(lead,site) OR NOT timeax_team.assigned(target,site)
    THEN RAISE EXCEPTION 'Active own-staff foreman and direct worker at this worksite required' USING ERRCODE='42501'; END IF;
   IF folder IS NOT NULL AND NOT EXISTS(SELECT 1 FROM timeax_core.leader_team_folders f WHERE f.id=folder AND f.leader_id=lead AND f.worksite_id=site)
    THEN RAISE EXCEPTION 'Foreman folder at this worksite required' USING ERRCODE='42501'; END IF;
   SELECT a.leader_id INTO assigned_leader FROM timeax_core.leader_team_assignments a
    WHERE a.worksite_id=site AND a.worker_id=target FOR UPDATE;
   IF FOUND AND assigned_leader<>lead THEN RAISE EXCEPTION 'Worker already in another team' USING ERRCODE='23505'; END IF;
   INSERT INTO timeax_core.leader_team_assignments(worksite_id,worker_id,leader_id,folder_id) VALUES(site,target,lead,folder)
    ON CONFLICT(worksite_id,worker_id) DO UPDATE SET folder_id=EXCLUDED.folder_id
    WHERE leader_team_assignments.leader_id=EXCLUDED.leader_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Worker already in another team' USING ERRCODE='23505'; END IF;
   IF NOT timeax_core.leader_team_has_worker(lead,target,site)
    THEN RAISE EXCEPTION 'Own staff assignment changed' USING ERRCODE='42501'; END IF;
   RETURN jsonb_build_object('state','assigned','organizationId',org,'worksiteId',site,'leaderId',lead,'workerId',target,'folderId',folder);
  END IF;
  IF p_action='leader-team-transfer' THEN$patch$)
 ) AS patch(old_text,new_text) LOOP
  IF length(d)-length(replace(d,change.old_text,''))<>length(change.old_text)
   THEN RAISE EXCEPTION 'Unexpected operation anchor'; END IF;
  d:=replace(d,change.old_text,change.new_text);
 END LOOP;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'e28db2fc787abe344c26ecb814001584a10021797a7a992f4bca27b8fe586eaf'
 THEN RAISE EXCEPTION 'Unexpected operation fingerprint'; END IF;
 fn:='timeax_api.factory_setup(text,text,text,jsonb)'::regprocedure;
 d:=pg_get_functiondef(fn);
 IF (SELECT proowner FROM pg_proc WHERE oid=fn)<>'timeax_factory_setup_owner'::regrole
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'d39873bf995423dd18e3678df97f0a83d3f1c638bdcff8422ced1560b9952cd3'
 THEN RAISE EXCEPTION 'Unexpected factory_setup baseline'; END IF;
 FOR change IN SELECT * FROM (VALUES
  ($anchor$'leader-team-admin','leader-team-name','leader-team-disable','leader-team-transfer') THEN$anchor$,$patch$'leader-team-admin','leader-team-name','leader-team-disable','leader-team-transfer','leader-team-assign-own') THEN$patch$)
 ) AS patch(old_text,new_text) LOOP
  IF length(d)-length(replace(d,change.old_text,''))<>length(change.old_text)
   THEN RAISE EXCEPTION 'Unexpected factory_setup anchor'; END IF;
  d:=replace(d,change.old_text,change.new_text);
 END LOOP;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'852c22b19a51573a275fdc9a0d700a356d631c945fabb214256bf76fa03a5e7c'
 THEN RAISE EXCEPTION 'Unexpected factory_setup fingerprint'; END IF;
END $scope$;

DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO STRICT prior FROM pg_temp.admin_assign_own_staff_team_lease;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_setup_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_setup_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $restore$;
COMMIT;
