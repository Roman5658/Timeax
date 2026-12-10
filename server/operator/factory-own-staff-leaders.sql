-- Keep the legacy agency foreman and explicit factory own-staff foreman disjoint.
-- Deploy the code accepting both reviewed leader_access fingerprints first.
-- Existing foremen, hours, and connected grants are not rewritten.
BEGIN;
DO $operator$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Expected Timeax migration operator'; END IF;
END $operator$;
CREATE TEMP TABLE own_staff_leader_lease ON COMMIT DROP AS
SELECT m.admin_option,m.inherit_option,m.set_option FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_setup_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
GRANT timeax_factory_setup_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres;

ALTER TABLE timeax_core.factory_leader_access_pending ADD COLUMN own_staff boolean NOT NULL DEFAULT false;
CREATE TABLE timeax_core.factory_own_staff_leaders(
 membership_id uuid PRIMARY KEY REFERENCES timeax_core.memberships(id) ON DELETE CASCADE
);
ALTER TABLE timeax_core.factory_own_staff_leaders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.factory_own_staff_leaders FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login,timeax_leader_access_login;
GRANT SELECT,INSERT ON timeax_core.factory_own_staff_leaders TO timeax_factory_setup_owner;
CREATE POLICY own_staff_leader_lookup ON timeax_core.factory_own_staff_leaders FOR SELECT TO timeax_factory_setup_owner USING(true);
CREATE POLICY own_staff_leader_provision ON timeax_core.factory_own_staff_leaders FOR INSERT TO timeax_factory_setup_owner
 WITH CHECK(EXISTS (SELECT 1 FROM timeax_core.memberships m WHERE m.id=membership_id AND m.organization_kind='factory' AND m.role='team_leader' AND m.state='active'));

CREATE FUNCTION timeax_core.leader_is_own_staff(p_leader uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $body$
 SELECT EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_leaders l WHERE l.membership_id=p_leader);
$body$;
REVOKE ALL ON FUNCTION timeax_core.leader_is_own_staff(uuid) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login,timeax_leader_access_login;
GRANT EXECUTE ON FUNCTION timeax_core.leader_is_own_staff(uuid) TO timeax_factory_setup_owner;

DO $scope$
DECLARE
 fn regprocedure; d text; change record;
BEGIN
 fn:='timeax_api.leader_access(text,text,text,jsonb)'::regprocedure;
 d:=pg_get_functiondef(fn);
 IF (SELECT proowner FROM pg_proc WHERE oid=fn)<>'timeax_factory_setup_owner'::regrole
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'710be4928926f5ecf6694b1f45f18e59937ea658707ae5d4fe0ea7207cf636db'
 THEN RAISE EXCEPTION 'Unexpected leader_access baseline'; END IF;
 FOR change IN SELECT * FROM (VALUES
  ($anchor$ v_start timestamptz; v_pending$anchor$,$patch$ v_own boolean:=false; v_start timestamptz; v_pending$patch$),
  ($anchor$('prepare','activate')$anchor$,$patch$('prepare','prepare-own','activate')$patch$),
  ($anchor$IF p_action='prepare' THEN
  v_site$anchor$,$patch$IF p_action IN ('prepare','prepare-own') THEN
  v_own:=p_action='prepare-own';
  v_site$patch$),
  ($anchor$v_start:=v_pending.starts_at;$anchor$,$patch$v_start:=v_pending.starts_at;v_own:=v_pending.own_staff;$patch$),
  ($anchor$ PERFORM 1 FROM timeax_core.worksite_organization_grants g JOIN$anchor$,$patch$ IF NOT v_own THEN
 PERFORM 1 FROM timeax_core.worksite_organization_grants g JOIN$patch$),
  ($anchor$ IF p_action='prepare' THEN
  PERFORM pg_advisory$anchor$,$patch$ END IF;
 IF p_action IN ('prepare','prepare-own') THEN
  PERFORM pg_advisory$patch$),
  ($anchor$(factory_id,worksite_id,issued_by,email_tag,access_tag,starts_at)
   VALUES(v_factory,v_site,v_actor,v_email,v_access,v_start);
  RETURN jsonb_build_object('state','prepared');$anchor$,$patch$(factory_id,worksite_id,issued_by,email_tag,access_tag,starts_at,own_staff)
   VALUES(v_factory,v_site,v_actor,v_email,v_access,v_start,v_own);
  RETURN jsonb_build_object('state','prepared','workerScope',CASE WHEN v_own THEN 'own' ELSE 'agency' END);$patch$),
  ($anchor$ DELETE FROM timeax_core.factory_leader_access_pending WHERE id=v_pending.id;
 RETURN$anchor$,$patch$ IF v_own THEN INSERT INTO timeax_core.factory_own_staff_leaders(membership_id) VALUES(v_member);END IF;
 DELETE FROM timeax_core.factory_leader_access_pending WHERE id=v_pending.id;
 RETURN$patch$)
 ) AS patch(old_text,new_text) LOOP
  IF length(d)-length(replace(d,change.old_text,''))<>length(change.old_text)
   THEN RAISE EXCEPTION 'Unexpected leader_access anchor'; END IF;
  d:=replace(d,change.old_text,change.new_text);
 END LOOP;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'4e0a21938e80dbf4bd5d9042f62b8a5209b02248e15dd6a5544806a153a1cc12'
 THEN RAISE EXCEPTION 'Unexpected leader_access fingerprint'; END IF;
 fn:='timeax_core.leader_team_has_worker(uuid,uuid,uuid)'::regprocedure;
 d:=pg_get_functiondef(fn);
 IF (SELECT proowner FROM pg_proc WHERE oid=fn)<>'timeax_factory_setup_owner'::regrole
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'7eb8cf2f9afac1bc654539a0c5a98b6931c17bb8d821ecb05997b7932ec2b2bb'
 THEN RAISE EXCEPTION 'Unexpected leader_team_has_worker baseline'; END IF;
 FOR change IN SELECT * FROM (VALUES
  ($anchor$  AND timeax_team.assigned(a.leader_id,a.worksite_id)$anchor$,$patch$  AND timeax_core.leader_is_own_staff(l.id)=(m.organization_id=l.organization_id AND m.organization_kind='factory')
  AND timeax_team.assigned(a.leader_id,a.worksite_id)$patch$)
 ) AS patch(old_text,new_text) LOOP
  IF length(d)-length(replace(d,change.old_text,''))<>length(change.old_text)
   THEN RAISE EXCEPTION 'Unexpected leader_team_has_worker anchor'; END IF;
  d:=replace(d,change.old_text,change.new_text);
 END LOOP;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'655c8b5802660d322084bdefe8a3004edab1b1f51c15fedbc53a0e3dc0d50be2'
 THEN RAISE EXCEPTION 'Unexpected leader_team_has_worker fingerprint'; END IF;
 fn:='timeax_core.leader_team_can_list_worker(uuid,uuid)'::regprocedure;
 d:=pg_get_functiondef(fn);
 IF (SELECT proowner FROM pg_proc WHERE oid=fn)<>'timeax_factory_setup_owner'::regrole
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'282590c0e8ecd36d4c0ee17b920a2895dfa24d79c8d08cb8a7bfb1a5a101c0bf'
 THEN RAISE EXCEPTION 'Unexpected leader_team_can_list_worker baseline'; END IF;
 FOR change IN SELECT * FROM (VALUES
  ($anchor$   AND timeax_team.assigned(p.id,w.id)$anchor$,$patch$   AND timeax_core.leader_is_own_staff(l.id)=(p.organization_id=l.organization_id AND p.organization_kind='factory')
   AND timeax_team.assigned(p.id,w.id)$patch$)
 ) AS patch(old_text,new_text) LOOP
  IF length(d)-length(replace(d,change.old_text,''))<>length(change.old_text)
   THEN RAISE EXCEPTION 'Unexpected leader_team_can_list_worker anchor'; END IF;
  d:=replace(d,change.old_text,change.new_text);
 END LOOP;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'91174cc5d4510ce879bbfef18b3ef7200762d519747f6b9ef36e9f8f8b90d7ba'
 THEN RAISE EXCEPTION 'Unexpected leader_team_can_list_worker fingerprint'; END IF;
 fn:='timeax_core.leader_team_operation(text,text,text,jsonb)'::regprocedure;
 d:=pg_get_functiondef(fn);
 IF (SELECT proowner FROM pg_proc WHERE oid=fn)<>'timeax_factory_setup_owner'::regrole
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'78d2003391820834c761249c88ec87e2fd5cab93709339c04cc247953c7b6441'
 THEN RAISE EXCEPTION 'Unexpected leader_team_operation baseline'; END IF;
 FOR change IN SELECT * FROM (VALUES
  ($anchor$  IF next_count<>2 OR NOT timeax_team.assigned(lead,site)$anchor$,$patch$  IF next_count<>2 OR timeax_core.leader_is_own_staff(lead)<>timeax_core.leader_is_own_staff(replacement)
      OR NOT timeax_team.assigned(lead,site)$patch$),
  ($anchor$   'name',(SELECT concat_ws$anchor$,$patch$   'workerScope',CASE WHEN timeax_core.leader_is_own_staff(actor) THEN 'own' ELSE 'agency' END,
   'name',(SELECT concat_ws$patch$),
  ($anchor$     WHERE m.role='worker' AND m.state='active' AND timeax_team.assigned(m.id,site)$anchor$,$patch$     WHERE m.role='worker' AND m.state='active' AND timeax_team.assigned(m.id,site)
       AND timeax_core.leader_is_own_staff(actor)=(m.organization_id=org AND m.organization_kind='factory')$patch$),
  ($anchor$ NOT EXISTS(SELECT 1 FROM timeax_core.memberships m WHERE m.id=target AND m.role='worker')$anchor$,$patch$ NOT EXISTS(SELECT 1 FROM timeax_core.memberships m WHERE m.id=target AND m.role='worker'
      AND timeax_core.leader_is_own_staff(actor)=(m.organization_id=org AND m.organization_kind='factory'))$patch$),
  ($anchor$'worksiteId',p.worksite_id,'expiresAt',p.expires_at) ORDER BY$anchor$,$patch$'worksiteId',p.worksite_id,'expiresAt',p.expires_at,
      'workerScope',CASE WHEN p.own_staff THEN 'own' ELSE 'agency' END) ORDER BY$patch$),
  ($anchor$    'pending',COALESCE((SELECT$anchor$,$patch$    'leaderScopes',COALESCE((SELECT jsonb_object_agg(m.id,CASE WHEN timeax_core.leader_is_own_staff(m.id) THEN 'own' ELSE 'agency' END)
      FROM timeax_core.memberships m WHERE m.organization_id=org AND m.organization_kind='factory' AND m.role='team_leader' AND m.state='active'),'{}'::jsonb),
    'pending',COALESCE((SELECT$patch$)
 ) AS patch(old_text,new_text) LOOP
  IF length(d)-length(replace(d,change.old_text,''))<>length(change.old_text)
   THEN RAISE EXCEPTION 'Unexpected leader_team_operation anchor'; END IF;
  d:=replace(d,change.old_text,change.new_text);
 END LOOP;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'97869c376ee212bf29cf3e5e47d9e460a2bd75443eaf0c82822d1ae64167e359'
 THEN RAISE EXCEPTION 'Unexpected leader_team_operation fingerprint'; END IF;
END $scope$;

DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO STRICT prior FROM pg_temp.own_staff_leader_lease;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_setup_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_setup_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $restore$;
COMMIT;
