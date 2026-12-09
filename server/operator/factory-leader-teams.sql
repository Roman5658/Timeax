-- Factory leader teams: explicit single leader per worker and site. No implicit access from a site login.
-- No roles/logins created; existing factory setup dispatch is pinned. Apply with other scope migrations.
BEGIN;
CREATE TEMP TABLE team_roster_owner_lease(role_oid oid PRIMARY KEY, prior jsonb NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE team_roster_core_create_lease(needed boolean NOT NULL) ON COMMIT DROP;
DO $lease$
DECLARE g oid; actor oid:=current_user::regrole;
BEGIN
 FOR g IN SELECT unnest(ARRAY['timeax_factory_setup_owner'::regrole::oid,'timeax_member_names_owner'::regrole::oid]) LOOP
  IF NOT pg_has_role(actor,g,'USAGE') THEN
  INSERT INTO pg_temp.team_roster_owner_lease
   SELECT g,COALESCE(jsonb_object_agg(grantor::text,jsonb_build_array(admin_option,inherit_option,set_option)),'{}'::jsonb)
   FROM pg_auth_members WHERE roleid=g AND member=actor;
   EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE',pg_get_userbyid(g),current_user);
  END IF;
 END LOOP;
 INSERT INTO pg_temp.team_roster_core_create_lease VALUES(NOT has_schema_privilege('timeax_factory_setup_owner','timeax_core','CREATE'));
 IF EXISTS(SELECT 1 FROM pg_temp.team_roster_core_create_lease WHERE needed) THEN
  GRANT CREATE ON SCHEMA timeax_core TO timeax_factory_setup_owner;
 END IF;
END $lease$;

CREATE TABLE timeax_core.leader_team_folders(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 worksite_id uuid NOT NULL REFERENCES timeax_core.worksites(id) ON DELETE CASCADE,
 leader_id uuid NOT NULL REFERENCES timeax_core.memberships(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 80 AND name !~ '[[:cntrl:]]'),
 UNIQUE(id,worksite_id,leader_id)
);
CREATE UNIQUE INDEX leader_team_folder_name ON timeax_core.leader_team_folders(worksite_id,leader_id,lower(name));
CREATE TABLE timeax_core.leader_team_assignments(
 worksite_id uuid NOT NULL REFERENCES timeax_core.worksites(id) ON DELETE CASCADE,
 worker_id uuid NOT NULL REFERENCES timeax_core.memberships(id) ON DELETE CASCADE,
 leader_id uuid NOT NULL REFERENCES timeax_core.memberships(id) ON DELETE CASCADE,
 folder_id uuid, accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(worksite_id,worker_id),
 FOREIGN KEY(folder_id,worksite_id,leader_id) REFERENCES timeax_core.leader_team_folders(id,worksite_id,leader_id),
 CHECK(worker_id<>leader_id)
);
CREATE INDEX leader_team_by_leader ON timeax_core.leader_team_assignments(leader_id,worksite_id,worker_id);
CREATE TABLE timeax_core.leader_display_names(
 membership_id uuid PRIMARY KEY REFERENCES timeax_core.memberships(id) ON DELETE CASCADE,
 first_name text NOT NULL CHECK(length(btrim(first_name)) BETWEEN 1 AND 60 AND first_name !~ '[[:cntrl:]]'),
 last_name text NOT NULL CHECK(length(btrim(last_name)) BETWEEN 1 AND 60 AND last_name !~ '[[:cntrl:]]')
);
ALTER TABLE timeax_core.leader_team_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.leader_team_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.leader_display_names ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.leader_team_folders,timeax_core.leader_team_assignments,timeax_core.leader_display_names
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT SELECT,INSERT,DELETE ON timeax_core.leader_team_folders TO timeax_factory_setup_owner;
GRANT SELECT,INSERT,DELETE,UPDATE ON timeax_core.leader_team_assignments TO timeax_factory_setup_owner;
GRANT SELECT,INSERT,UPDATE ON timeax_core.leader_display_names TO timeax_factory_setup_owner;
CREATE POLICY leader_team_folders_rpc ON timeax_core.leader_team_folders TO timeax_factory_setup_owner USING(true) WITH CHECK(true);
CREATE POLICY leader_team_assignments_rpc ON timeax_core.leader_team_assignments TO timeax_factory_setup_owner USING(true) WITH CHECK(true);
CREATE POLICY leader_display_name_rpc ON timeax_core.leader_display_names TO timeax_factory_setup_owner USING(true) WITH CHECK(true);

CREATE FUNCTION timeax_core.leader_team_has_worker(p_leader uuid,p_worker uuid,p_worksite uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
 SELECT EXISTS(
  SELECT 1 FROM timeax_core.leader_team_assignments a
  JOIN timeax_core.memberships l ON l.id=a.leader_id AND l.role='team_leader'
  JOIN timeax_core.memberships m ON m.id=a.worker_id AND m.role='worker'
  JOIN timeax_core.worksites w ON w.id=a.worksite_id AND w.owner_organization_id=l.organization_id
  WHERE a.leader_id=p_leader AND a.worker_id=p_worker AND a.worksite_id=p_worksite
  AND timeax_team.assigned(a.leader_id,a.worksite_id) AND timeax_team.assigned(a.worker_id,a.worksite_id));
$body$;
ALTER FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid) OWNER TO timeax_factory_setup_owner;
REVOKE ALL ON FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT EXECUTE ON FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid) TO timeax_factory_timecards_owner,timeax_team_owner,timeax_member_names_owner;

CREATE FUNCTION timeax_core.leader_team_for_worker(p_worker uuid,p_worksite uuid)
 RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
 SELECT a.leader_id FROM timeax_core.leader_team_assignments a
 WHERE a.worksite_id=p_worksite AND a.worker_id=p_worker
   AND timeax_core.leader_team_has_worker(a.leader_id,a.worker_id,a.worksite_id)
$body$;
ALTER FUNCTION timeax_core.leader_team_for_worker(uuid,uuid) OWNER TO timeax_factory_setup_owner;
REVOKE ALL ON FUNCTION timeax_core.leader_team_for_worker(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT EXECUTE ON FUNCTION timeax_core.leader_team_for_worker(uuid,uuid) TO timeax_factory_timecards_owner;

CREATE FUNCTION timeax_core.leader_team_can_list_worker(p_leader uuid,p_worker uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
 SELECT EXISTS(
  SELECT 1 FROM timeax_core.memberships l JOIN timeax_core.worksites w ON w.owner_organization_id=l.organization_id
  JOIN timeax_core.memberships p ON p.id=p_worker AND p.role='worker'
  WHERE l.id=p_leader AND l.role='team_leader' AND w.active AND timeax_team.assigned(l.id,w.id)
   AND timeax_team.assigned(p.id,w.id)
   AND NOT EXISTS(SELECT 1 FROM timeax_core.leader_team_assignments a WHERE a.worksite_id=w.id AND a.worker_id=p.id
      AND a.leader_id<>l.id AND timeax_core.leader_team_has_worker(a.leader_id,p.id,w.id)));
$body$;
ALTER FUNCTION timeax_core.leader_team_can_list_worker(uuid,uuid) OWNER TO timeax_factory_setup_owner;
REVOKE ALL ON FUNCTION timeax_core.leader_team_can_list_worker(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT EXECUTE ON FUNCTION timeax_core.leader_team_can_list_worker(uuid,uuid) TO timeax_member_names_owner;

CREATE FUNCTION timeax_core.leader_team_display_name(p_leader uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
 SELECT concat_ws(' ',n.first_name,n.last_name) FROM timeax_core.leader_display_names n
 JOIN timeax_core.memberships m ON m.id=n.membership_id AND m.role='team_leader' AND m.state='active'
 WHERE n.membership_id=p_leader
$body$;
ALTER FUNCTION timeax_core.leader_team_display_name(uuid) OWNER TO timeax_factory_setup_owner;
REVOKE ALL ON FUNCTION timeax_core.leader_team_display_name(uuid) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT EXECUTE ON FUNCTION timeax_core.leader_team_display_name(uuid) TO timeax_team_owner;

-- Existing groups with explicit worker and leader links are positive evidence of an assignment.
-- Backfill only live, unambiguous records; no access is inferred from old blanket site visibility.
INSERT INTO timeax_core.leader_team_assignments(worksite_id,worker_id,leader_id)
SELECT u.worksite_id,l.membership_id,(array_agg(DISTINCT u.leader_id))[1]
FROM timeax_core.factory_roster_units u
JOIN timeax_core.factory_roster_links l ON l.unit_id=u.id AND l.worksite_id=u.worksite_id
JOIN timeax_core.worksites s ON s.id=u.worksite_id AND s.active
JOIN timeax_core.memberships leader ON leader.id=u.leader_id AND leader.organization_id=s.owner_organization_id AND leader.role='team_leader'
JOIN timeax_core.memberships worker ON worker.id=l.membership_id AND worker.role='worker'
WHERE u.archived_at IS NULL AND u.kind='group' AND timeax_team.assigned(leader.id,s.id) AND timeax_team.assigned(worker.id,s.id)
GROUP BY u.worksite_id,l.membership_id HAVING count(DISTINCT u.leader_id)=1;

GRANT UPDATE(state) ON timeax_core.memberships TO timeax_factory_setup_owner;
CREATE POLICY leader_team_disable_membership ON timeax_core.memberships FOR UPDATE TO timeax_factory_setup_owner
 USING(role='team_leader' AND organization_kind='factory') WITH CHECK(role='team_leader' AND organization_kind='factory' AND state='revoked');

CREATE FUNCTION timeax_core.leader_team_operation(p_issuer text,p_subject text,p_action text,p_input jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $body$
DECLARE
 org uuid:=(p_input->>'organizationId')::uuid; site uuid:=(p_input->>'worksiteId')::uuid;
 actor uuid; target uuid:=(p_input->>'workerId')::uuid; lead uuid:=(p_input->>'leaderId')::uuid;
 folder uuid:=(p_input->>'folderId')::uuid; replacement uuid:=(p_input->>'replacementId')::uuid; folder_name text; lead_first text; lead_last text;
 assigned_leader uuid; next_site uuid; touched uuid[]; next_count integer;
BEGIN
 IF session_user<>'timeax_factory_setup_login' THEN RAISE EXCEPTION 'Runtime unavailable' USING ERRCODE='42501';END IF;
 IF p_action IN ('leader-team-admin','leader-team-name','leader-team-disable','leader-team-transfer') THEN
  actor:=timeax_core.setup_admin(p_issuer,p_subject,org,'factory');
  IF actor IS NULL THEN RAISE EXCEPTION 'Factory admin required' USING ERRCODE='42501';END IF;
  IF p_action='leader-team-admin' THEN
   RETURN jsonb_build_object('organizationId',org,'membershipId',actor,
    'names',COALESCE((SELECT jsonb_agg(jsonb_build_object('membershipId',m.id,'firstName',n.first_name,'lastName',n.last_name))
       FROM timeax_core.leader_display_names n JOIN timeax_core.memberships m ON m.id=n.membership_id
       WHERE m.organization_id=org AND m.role='team_leader' AND m.state='active'),'[]'::jsonb),
    'pending',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'worksiteId',p.worksite_id,'expiresAt',p.expires_at) ORDER BY p.expires_at,p.id)
       FROM timeax_core.factory_leader_access_pending p JOIN timeax_core.worksites w ON w.id=p.worksite_id AND w.owner_organization_id=org AND w.active
       WHERE p.factory_id=org AND p.expires_at>statement_timestamp()),'[]'::jsonb));
  END IF;
  IF p_action='leader-team-transfer' THEN
   IF site IS NULL OR lead IS NULL OR replacement IS NULL OR lead=replacement OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
    THEN RAISE EXCEPTION 'Invalid transfer' USING ERRCODE='22023';END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||site::text,0));
   PERFORM 1 FROM timeax_core.worksites w WHERE w.id=site AND w.owner_organization_id=org AND w.active FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Owned worksite required' USING ERRCODE='42501';END IF;
   PERFORM 1 FROM timeax_core.memberships m WHERE m.id IN (lead,replacement) AND m.organization_id=org AND m.organization_kind='factory'
    AND m.role='team_leader' AND m.state='active' ORDER BY m.id FOR UPDATE;
   GET DIAGNOSTICS next_count=ROW_COUNT;
   IF next_count<>2 OR NOT timeax_team.assigned(lead,site) OR NOT timeax_team.assigned(replacement,site)
    THEN RAISE EXCEPTION 'Two active verified foremen at this worksite required' USING ERRCODE='42501';END IF;
   IF (SELECT count(DISTINCT lower(name)) FROM timeax_core.leader_team_folders WHERE worksite_id=site AND leader_id IN (lead,replacement))>100
    THEN RAISE EXCEPTION 'Combined folder limit' USING ERRCODE='23505';END IF;
   -- Keep existing replacement folders; same-named folders are combined. Existing records keep their original author.
   INSERT INTO timeax_core.leader_team_folders(worksite_id,leader_id,name)
    SELECT site,replacement,f.name FROM timeax_core.leader_team_folders f WHERE f.worksite_id=site AND f.leader_id=lead
    ON CONFLICT(worksite_id,leader_id,(lower(name))) DO NOTHING;
   UPDATE timeax_core.leader_team_assignments a SET leader_id=replacement,folder_id=(SELECT dst.id
    FROM timeax_core.leader_team_folders src JOIN timeax_core.leader_team_folders dst ON dst.worksite_id=site
     AND dst.leader_id=replacement AND lower(dst.name)=lower(src.name)
    WHERE src.id=a.folder_id AND src.worksite_id=site AND src.leader_id=lead)
    WHERE a.worksite_id=site AND a.leader_id=lead AND timeax_team.assigned(a.worker_id,site);
   DELETE FROM timeax_core.leader_team_assignments WHERE worksite_id=site AND leader_id=lead;
   DELETE FROM timeax_core.leader_team_folders WHERE worksite_id=site AND leader_id=lead;
   UPDATE timeax_core.worksite_membership_grants SET state='revoked' WHERE organization_id=org AND worksite_id=site AND membership_id=lead AND state='active';
   IF NOT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants WHERE organization_id=org AND membership_id=lead AND state='active') THEN
    UPDATE timeax_core.memberships SET state='revoked' WHERE id=lead AND organization_id=org AND role='team_leader' AND state='active';
   END IF;
   RETURN jsonb_build_object('state','transferred');
  END IF;
  -- Match the lock order of hours writes: site first, access/status changes second.
  IF p_action='leader-team-disable' THEN
   IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirmation required' USING ERRCODE='22023';END IF;
   SELECT COALESCE(array_agg(DISTINCT g.worksite_id ORDER BY g.worksite_id),'{}') INTO touched
    FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=org AND g.membership_id=lead;
   FOREACH next_site IN ARRAY touched LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||next_site::text,0));
   END LOOP;
  END IF;
  PERFORM 1 FROM timeax_core.memberships m WHERE m.id=lead AND m.organization_id=org
   AND m.organization_kind='factory' AND m.role='team_leader' AND m.state='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Leader unavailable' USING ERRCODE='42501';END IF;
  IF p_action='leader-team-name' THEN
   lead_first:=btrim(p_input->>'firstName'); lead_last:=btrim(p_input->>'lastName');
   IF lead_first IS NULL OR lead_last IS NULL OR length(lead_first) NOT BETWEEN 1 AND 60 OR length(lead_last) NOT BETWEEN 1 AND 60
     OR lead_first~'[[:cntrl:]]' OR lead_last~'[[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid name' USING ERRCODE='22023';END IF;
   INSERT INTO timeax_core.leader_display_names(membership_id,first_name,last_name) VALUES(lead,lead_first,lead_last)
    ON CONFLICT(membership_id) DO UPDATE SET first_name=EXCLUDED.first_name,last_name=EXCLUDED.last_name;
   RETURN jsonb_build_object('state','renamed');
  END IF;
  UPDATE timeax_core.memberships SET state='revoked' WHERE id=lead AND organization_id=org AND role='team_leader' AND state='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Leader unavailable' USING ERRCODE='42501';END IF;
  UPDATE timeax_core.worksite_membership_grants SET state='revoked' WHERE membership_id=lead AND organization_id=org AND state='active';
  DELETE FROM timeax_core.leader_team_assignments WHERE leader_id=lead;
  DELETE FROM timeax_core.leader_team_folders WHERE leader_id=lead;
  RETURN jsonb_build_object('state','revoked');
 END IF;
 IF p_action NOT IN ('leader-team-roster','leader-team-folder','leader-team-claim','leader-team-remove') THEN
  RAISE EXCEPTION 'Unknown action' USING ERRCODE='22023';END IF;
 IF p_action<>'leader-team-roster' THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||site::text,0));END IF;
 SELECT m.id INTO actor FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id
 JOIN timeax_core.worksites w ON w.id=site AND w.owner_organization_id=org AND w.active
 WHERE m.organization_id=org AND m.organization_kind='factory' AND m.role='team_leader' AND m.state='active'
 AND i.active AND i.issuer=p_issuer AND i.subject=p_subject AND timeax_team.assigned(m.id,site);
 IF actor IS NULL THEN RAISE EXCEPTION 'Own active worksite required' USING ERRCODE='42501';END IF;
 IF p_action='leader-team-roster' THEN
  RETURN jsonb_build_object('organizationId',org,'membershipId',actor,'worksiteId',site,
   'name',(SELECT concat_ws(' ',n.first_name,n.last_name) FROM timeax_core.leader_display_names n WHERE n.membership_id=actor),
   'folders',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name) ORDER BY f.name,f.id)
     FROM timeax_core.leader_team_folders f WHERE f.worksite_id=site AND f.leader_id=actor),'[]'::jsonb),
   'workers',COALESCE((SELECT jsonb_agg(q.row) FROM (
     SELECT jsonb_build_object('membershipId',m.id,'organizationName',o.name,'accepted',a.leader_id=actor AND a.valid IS TRUE,
        'folderId',CASE WHEN a.leader_id=actor AND a.valid IS TRUE THEN a.folder_id END) AS row
     FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id
     LEFT JOIN LATERAL (SELECT t.leader_id,t.folder_id,timeax_core.leader_team_has_worker(t.leader_id,t.worker_id,t.worksite_id) AS valid
                        FROM timeax_core.leader_team_assignments t WHERE t.worksite_id=site AND t.worker_id=m.id) a ON true
     WHERE m.role='worker' AND m.state='active' AND timeax_team.assigned(m.id,site)
       AND (a.valid IS NOT TRUE OR a.leader_id=actor)
     ORDER BY (a.leader_id=actor AND a.valid IS TRUE) DESC NULLS LAST,o.name,m.id LIMIT 1001
   ) q),'[]'::jsonb));
 END IF;
 IF p_action='leader-team-folder' THEN
  folder_name:=btrim(p_input->>'name');
  IF folder_name IS NULL OR length(folder_name) NOT BETWEEN 1 AND 80 OR folder_name~'[[:cntrl:]]'
     OR (SELECT count(*) FROM timeax_core.leader_team_folders f WHERE f.leader_id=actor AND f.worksite_id=site)>=100
    THEN RAISE EXCEPTION 'Invalid folder' USING ERRCODE='22023';END IF;
  INSERT INTO timeax_core.leader_team_folders(worksite_id,leader_id,name) VALUES(site,actor,folder_name) RETURNING id INTO folder;
  RETURN jsonb_build_object('state','created','folderId',folder);
 END IF;
 IF p_action='leader-team-remove' THEN
  DELETE FROM timeax_core.leader_team_assignments WHERE worksite_id=site AND worker_id=target AND leader_id=actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own worker required' USING ERRCODE='42501';END IF;
  RETURN jsonb_build_object('state','removed');
 END IF;
 IF target IS NULL OR NOT EXISTS(SELECT 1 FROM timeax_core.memberships m WHERE m.id=target AND m.role='worker')
    OR NOT timeax_team.assigned(target,site) THEN RAISE EXCEPTION 'Worker unavailable' USING ERRCODE='42501';END IF;
 IF folder IS NOT NULL AND NOT EXISTS(SELECT 1 FROM timeax_core.leader_team_folders f WHERE f.id=folder AND f.leader_id=actor AND f.worksite_id=site)
  THEN RAISE EXCEPTION 'Own folder required' USING ERRCODE='42501';END IF;
 SELECT a.leader_id INTO assigned_leader FROM timeax_core.leader_team_assignments a
 WHERE a.worksite_id=site AND a.worker_id=target FOR UPDATE;
 IF FOUND AND assigned_leader<>actor AND timeax_core.leader_team_has_worker(assigned_leader,target,site)
  THEN RAISE EXCEPTION 'Worker already in another team' USING ERRCODE='23505';END IF;
 INSERT INTO timeax_core.leader_team_assignments(worksite_id,worker_id,leader_id,folder_id) VALUES(site,target,actor,folder)
  ON CONFLICT(worksite_id,worker_id) DO UPDATE SET leader_id=EXCLUDED.leader_id,folder_id=EXCLUDED.folder_id,
    accepted_at=CASE WHEN leader_team_assignments.leader_id=EXCLUDED.leader_id THEN leader_team_assignments.accepted_at ELSE EXCLUDED.accepted_at END;
 RETURN jsonb_build_object('state','accepted');
END $body$;
ALTER FUNCTION timeax_core.leader_team_operation(text,text,text,jsonb) OWNER TO timeax_factory_setup_owner;
REVOKE ALL ON FUNCTION timeax_core.leader_team_operation(text,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;

DO $dispatch$
DECLARE f regprocedure:='timeax_api.factory_setup(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 a constant text:=$a$ IF p_action='context' THEN$a$;
 p constant text:=$p$ IF p_action IN ('leader-team-roster','leader-team-folder','leader-team-claim','leader-team-remove','leader-team-admin','leader-team-name','leader-team-disable','leader-team-transfer') THEN
  RETURN timeax_core.leader_team_operation(p_issuer,p_subject,p_action,p_input);
 END IF;

$p$;
BEGIN
 IF (SELECT proowner FROM pg_proc WHERE oid=f)<>'timeax_factory_setup_owner'::regrole
   OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'a1f0d65f155398458e0995c035f1457a406d9eb5ed434daa42a24e0e92ff032c'
   OR length(d)-length(replace(d,a,''))<>length(a) THEN RAISE EXCEPTION 'Unreviewed factory setup baseline';END IF;
 EXECUTE replace(d,a,p||a);
 IF encode(sha256(convert_to(pg_get_functiondef(f),'UTF8')),'hex')<>'e9381890305eeddb50e64328c6fcde6257e4af4062ca7ef123fbf12e598fd946'
 THEN RAISE EXCEPTION 'Unexpected factory setup fingerprint';END IF;
END $dispatch$;

DO $names$
DECLARE f regprocedure:='timeax_api.member_names(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 a constant text:=$a$   OR (actor.role IN ('factory_admin','team_leader') AND w.state='active' AND EXISTS($a$;
 p constant text:=$p$   OR (actor.role='team_leader' AND w.state='active' AND timeax_core.leader_team_can_list_worker(actor.id,w.id))

   OR (actor.role='factory_admin' AND w.state='active' AND EXISTS($p$;
BEGIN
 IF (SELECT proowner FROM pg_proc WHERE oid=f)<>'timeax_member_names_owner'::regrole
   OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'74fc8bdbc54f7ecfe6441b118f4143263b66259a4e4d9906a68bb7a7ef512253'
   OR length(d)-length(replace(d,a,''))<>length(a) THEN RAISE EXCEPTION 'Unreviewed member names baseline';END IF;
 EXECUTE replace(d,a,p);
 IF encode(sha256(convert_to(pg_get_functiondef(f),'UTF8')),'hex')<>'08306549b2446401a93846149d170cfc9557d6dbd0404f7f28f7696b306026cd'
 THEN RAISE EXCEPTION 'Unexpected member names fingerprint';END IF;
END $names$;

DO $restore$
DECLARE saved record; membership record; current_rows jsonb; actor oid:=current_user::regrole;
BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.team_roster_core_create_lease WHERE needed) THEN
  REVOKE CREATE ON SCHEMA timeax_core FROM timeax_factory_setup_owner;
  IF has_schema_privilege('timeax_factory_setup_owner','timeax_core','CREATE') THEN RAISE EXCEPTION 'Schema create authority not restored';END IF;
 END IF;
 FOR saved IN SELECT * FROM pg_temp.team_roster_owner_lease LOOP
  FOR membership IN SELECT grantor,inherit_option,set_option FROM pg_auth_members WHERE roleid=saved.role_oid AND member=actor LOOP
   IF NOT saved.prior?(membership.grantor::text) THEN
    EXECUTE format('REVOKE %I FROM %I GRANTED BY %I RESTRICT',pg_get_userbyid(saved.role_oid),current_user,pg_get_userbyid(membership.grantor));
   ELSE
    IF membership.inherit_option AND NOT (saved.prior->membership.grantor::text->>1)::boolean THEN
     EXECUTE format('REVOKE INHERIT OPTION FOR %I FROM %I GRANTED BY %I RESTRICT',pg_get_userbyid(saved.role_oid),current_user,pg_get_userbyid(membership.grantor));
    END IF;
    IF membership.set_option AND NOT (saved.prior->membership.grantor::text->>2)::boolean THEN
     EXECUTE format('REVOKE SET OPTION FOR %I FROM %I GRANTED BY %I RESTRICT',pg_get_userbyid(saved.role_oid),current_user,pg_get_userbyid(membership.grantor));
    END IF;
   END IF;
  END LOOP;
  SELECT COALESCE(jsonb_object_agg(grantor::text,jsonb_build_array(admin_option,inherit_option,set_option)),'{}'::jsonb) INTO current_rows
   FROM pg_auth_members WHERE roleid=saved.role_oid AND member=actor;
  IF current_rows IS DISTINCT FROM saved.prior THEN RAISE EXCEPTION 'Factory owner authority not restored';END IF;
 END LOOP;
END $restore$;
COMMIT;
