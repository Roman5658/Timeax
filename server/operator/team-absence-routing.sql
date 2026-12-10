-- Route new absence reports to the assigned supervisor or the employer's inbox.
-- No stored reports or notification deliveries are rewritten.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $absence_routing$
DECLARE
 target constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_team_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'665e6ec0ad69446b1eec716d056cb3ac578bc161b71632076e8134ec55439de0'
  OR has_schema_privilege('timeax_team_owner','timeax_api','CREATE')
 THEN RAISE EXCEPTION 'Unreviewed absence routing base';END IF;
 def:=replace(def,$old0$IF p_action='context' THEN$old0$,$new0$IF p_action='set-absence-routing' THEN
  IF m.role<>'agency_admin' OR m.organization_kind<>'agency' THEN RAISE EXCEPTION 'Company administrator required' USING ERRCODE='42501'; END IF;
  IF COALESCE(p_input->>'mode','') NOT IN ('leader','agency') THEN RAISE EXCEPTION 'Invalid absence routing' USING ERRCODE='22023'; END IF;
  INSERT INTO timeax_team.absence_routing(organization_id,mode) VALUES(org,p_input->>'mode')
   ON CONFLICT(organization_id) DO UPDATE SET mode=excluded.mode;
  RETURN jsonb_build_object('mode',p_input->>'mode');
 END IF;
 IF p_action='context' THEN$new0$);
 def:=replace(def,$old1$'factoryChat',true,'absenceComments',true,$old1$,$new1$'factoryChat',true,'absenceComments',true,
   'absenceRouting',CASE WHEN m.role='agency_admin' AND m.organization_kind='agency' THEN COALESCE((SELECT ar.mode FROM timeax_team.absence_routing ar WHERE ar.organization_id=org),'leader') END,
   'absenceRecipients',CASE WHEN m.role='worker' AND m.organization_kind='agency' THEN
    COALESCE((SELECT jsonb_object_agg(w.id,COALESCE((SELECT jsonb_agg(jsonb_build_object(
     'id',r.id,'role',r.role,'name',CASE WHEN r.role='team_leader' THEN NULLIF(btrim(timeax_core.leader_team_display_name(r.id)),'') ELSE employer.name END,'organizationName',employer.name) ORDER BY r.id)
     FROM timeax_core.memberships r JOIN timeax_core.organizations employer ON employer.id=r.organization_id
     WHERE r.id=ANY(timeax_team.absence_targets(m.id,org,w.id))),'[]'::jsonb))
     FROM timeax_core.worksites w WHERE timeax_team.assigned(m.id,w.id)),'{}'::jsonb) END,$new1$);
 def:=replace(def,replace($old2$SELECT array_agg(r.id) INTO targets FROM timeax_core.memberships r WHERE (r.role='agency_admin' AND r.organization_id=org OR r.role='team_leader')
      AND timeax_team.can_contact(m.id,r.id,site);$old2$,chr(10),chr(13)||chr(10)),$new2$targets:=timeax_team.absence_targets(m.id,org,site);
    IF to_jsonb(targets) IS DISTINCT FROM p_input->'recipients' THEN
     RAISE EXCEPTION 'Absence recipient changed' USING ERRCODE='23505';
    END IF;$new2$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'fb4017d9b033a8043881d34963c5b9bd0d1dc9e6d703228c3d9f38a088e20864' THEN
  RAISE EXCEPTION 'Unreviewed absence routing projection';
 END IF;
 SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
  WHERE roleid='timeax_team_owner'::regrole AND member=current_user::regrole AND grantor=current_user::regrole;
 GRANT timeax_team_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres;
 CREATE TABLE timeax_team.absence_routing (
  organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK(mode IN ('leader','agency'))
 );
 ALTER TABLE timeax_team.absence_routing OWNER TO timeax_team_owner;
 ALTER TABLE timeax_team.absence_routing ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON timeax_team.absence_routing FROM PUBLIC;
 CREATE FUNCTION timeax_team.absence_targets(p_worker uuid,p_org uuid,p_site uuid) RETURNS uuid[]
 LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $targets$
  WITH permitted AS (
    SELECT r.id,r.role FROM timeax_core.memberships r
    WHERE (r.role='agency_admin' AND r.organization_id=p_org OR r.role='team_leader')
      AND timeax_team.can_contact(p_worker,r.id,p_site)
  ), candidates AS (
    SELECT array_agg(id ORDER BY id) FILTER(WHERE role='team_leader') leaders,
           array_agg(id ORDER BY id) FILTER(WHERE role='agency_admin') employer
    FROM permitted
  )
  SELECT CASE WHEN COALESCE((SELECT mode FROM timeax_team.absence_routing WHERE organization_id=p_org),'leader')='leader'
      AND cardinality(leaders)=1 THEN leaders ELSE employer END FROM candidates;
 $targets$;
 ALTER FUNCTION timeax_team.absence_targets(uuid,uuid,uuid) OWNER TO timeax_team_owner;
 REVOKE ALL ON FUNCTION timeax_team.absence_targets(uuid,uuid,uuid) FROM PUBLIC;
 GRANT CREATE ON SCHEMA timeax_api TO timeax_team_owner;
 EXECUTE def;
 REVOKE CREATE ON SCHEMA timeax_api FROM timeax_team_owner;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'fb4017d9b033a8043881d34963c5b9bd0d1dc9e6d703228c3d9f38a088e20864' THEN
  RAISE EXCEPTION 'Unexpected installed absence routing definition';
 END IF;
 IF prior.admin_option IS NULL THEN
  REVOKE timeax_team_owner FROM postgres GRANTED BY postgres;
 ELSE
  EXECUTE format('GRANT timeax_team_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END;
$absence_routing$;
COMMIT;
