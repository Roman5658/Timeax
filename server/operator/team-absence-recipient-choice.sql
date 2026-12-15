-- Scope-preserving worker choice for existing absences. No changes to historical reports,
-- deliveries, plans, roles, stored settings, or other write actions.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
 target constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
BEGIN
 IF current_user<>'postgres'
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_team_owner'::regrole
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'fdaf0961f8c1a5759829c84fb7507e908c1c3b9a93955d4976d9b666146ffb22'
  OR has_schema_privilege('timeax_team_owner','timeax_api','CREATE')
 THEN RAISE EXCEPTION 'Unreviewed absence choice base';END IF;
 IF cardinality(string_to_array(def,$old0$ IF p_action='set-absence-routing' THEN
  IF m.role<>'agency_admin' OR m.organization_kind<>'agency' THEN RAISE EXCEPTION 'Company administrator required' USING ERRCODE='42501'; END IF;
  IF COALESCE(p_input->>'mode','') NOT IN ('leader','agency') THEN RAISE EXCEPTION 'Invalid absence routing' USING ERRCODE='22023'; END IF;
  INSERT INTO timeax_team.absence_routing(organization_id,mode) VALUES(org,p_input->>'mode')
   ON CONFLICT(organization_id) DO UPDATE SET mode=excluded.mode;
  RETURN jsonb_build_object('mode',p_input->>'mode');
 END IF;
$old0$))<>2 THEN RAISE EXCEPTION 'Missing or repeated absence choice anchor 0'; END IF;
 def:=replace(def,$old0$ IF p_action='set-absence-routing' THEN
  IF m.role<>'agency_admin' OR m.organization_kind<>'agency' THEN RAISE EXCEPTION 'Company administrator required' USING ERRCODE='42501'; END IF;
  IF COALESCE(p_input->>'mode','') NOT IN ('leader','agency') THEN RAISE EXCEPTION 'Invalid absence routing' USING ERRCODE='22023'; END IF;
  INSERT INTO timeax_team.absence_routing(organization_id,mode) VALUES(org,p_input->>'mode')
   ON CONFLICT(organization_id) DO UPDATE SET mode=excluded.mode;
  RETURN jsonb_build_object('mode',p_input->>'mode');
 END IF;
$old0$,$new0$ IF p_action='set-absence-routing' THEN
  RAISE EXCEPTION 'Workers choose absence recipients' USING ERRCODE='42501';
 END IF;
$new0$);
 IF cardinality(string_to_array(def,$old1$   'absenceRouting',CASE WHEN m.role='agency_admin' AND m.organization_kind='agency' THEN COALESCE((SELECT ar.mode FROM timeax_team.absence_routing ar WHERE ar.organization_id=org),'leader') END,
   'absenceRecipients',CASE WHEN m.role='worker' AND m.organization_kind='agency' THEN
    COALESCE((SELECT jsonb_object_agg(w.id,COALESCE((SELECT jsonb_agg(jsonb_build_object(
     'id',r.id,'role',r.role,'name',CASE WHEN r.role='team_leader' THEN NULLIF(btrim(timeax_core.leader_team_display_name(r.id)),'') ELSE employer.name END,'organizationName',employer.name) ORDER BY r.id)
     FROM timeax_core.memberships r JOIN timeax_core.organizations employer ON employer.id=r.organization_id
     WHERE r.id=ANY(timeax_team.absence_targets(m.id,org,w.id))),'[]'::jsonb))
     FROM timeax_core.worksites w WHERE timeax_team.assigned(m.id,w.id)),'{}'::jsonb) END,
$old1$))<>2 THEN RAISE EXCEPTION 'Missing or repeated absence choice anchor 1'; END IF;
 def:=replace(def,$old1$   'absenceRouting',CASE WHEN m.role='agency_admin' AND m.organization_kind='agency' THEN COALESCE((SELECT ar.mode FROM timeax_team.absence_routing ar WHERE ar.organization_id=org),'leader') END,
   'absenceRecipients',CASE WHEN m.role='worker' AND m.organization_kind='agency' THEN
    COALESCE((SELECT jsonb_object_agg(w.id,COALESCE((SELECT jsonb_agg(jsonb_build_object(
     'id',r.id,'role',r.role,'name',CASE WHEN r.role='team_leader' THEN NULLIF(btrim(timeax_core.leader_team_display_name(r.id)),'') ELSE employer.name END,'organizationName',employer.name) ORDER BY r.id)
     FROM timeax_core.memberships r JOIN timeax_core.organizations employer ON employer.id=r.organization_id
     WHERE r.id=ANY(timeax_team.absence_targets(m.id,org,w.id))),'[]'::jsonb))
     FROM timeax_core.worksites w WHERE timeax_team.assigned(m.id,w.id)),'{}'::jsonb) END,
$old1$,$new1$   'absenceRecipientChoice',true,
   'absenceRecipients',CASE WHEN m.role='worker' THEN
     COALESCE((SELECT jsonb_object_agg(w.id,COALESCE((SELECT jsonb_agg(jsonb_build_object(
       'id',r.id,'role',r.role,'name',r.name,'organizationName',r.organization_name) ORDER BY r.role,r.id)
      FROM timeax_team.absence_recipient_choices(m.id,org,w.id) r),'[]'::jsonb))
     FROM timeax_core.worksites w WHERE timeax_team.assigned(m.id,w.id)),'{}'::jsonb)
     || jsonb_build_object('agency',COALESCE((SELECT jsonb_agg(jsonb_build_object(
       'id',r.id,'role',r.role,'name',r.name,'organizationName',r.organization_name) ORDER BY r.id)
       FROM timeax_team.absence_recipient_choices(m.id,org,NULL) r),'[]'::jsonb))
   END,
$new1$);
 IF cardinality(string_to_array(def,$old2$    IF m.role<>'worker' OR m.organization_kind<>'agency' OR site IS NULL OR NOT timeax_team.assigned(m.id,site)$old2$||chr(13)||$old2$
    THEN RAISE EXCEPTION 'Own assignment required' USING ERRCODE='42501';END IF;$old2$||chr(13)||$old2$
    targets:=timeax_team.absence_targets(m.id,org,site);
    IF to_jsonb(targets) IS DISTINCT FROM p_input->'recipients' THEN
     RAISE EXCEPTION 'Absence recipient changed' USING ERRCODE='23505';
    END IF;$old2$||chr(13)||$old2$
$old2$))<>2 THEN RAISE EXCEPTION 'Missing or repeated absence choice anchor 2'; END IF;
 def:=replace(def,$old2$    IF m.role<>'worker' OR m.organization_kind<>'agency' OR site IS NULL OR NOT timeax_team.assigned(m.id,site)$old2$||chr(13)||$old2$
    THEN RAISE EXCEPTION 'Own assignment required' USING ERRCODE='42501';END IF;$old2$||chr(13)||$old2$
    targets:=timeax_team.absence_targets(m.id,org,site);
    IF to_jsonb(targets) IS DISTINCT FROM p_input->'recipients' THEN
     RAISE EXCEPTION 'Absence recipient changed' USING ERRCODE='23505';
    END IF;$old2$||chr(13)||$old2$
$old2$,$new2$    IF m.role<>'worker' OR (site IS NOT NULL AND NOT timeax_team.assigned(m.id,site))
    THEN RAISE EXCEPTION 'Own assignment required' USING ERRCODE='42501';END IF;
    IF jsonb_typeof(p_input->'recipients') IS DISTINCT FROM 'array' THEN
     RAISE EXCEPTION 'Select one absence recipient' USING ERRCODE='22023';
    END IF;
    IF jsonb_array_length(p_input->'recipients')<>1 THEN
     RAISE EXCEPTION 'Select one absence recipient' USING ERRCODE='22023';
    END IF;
    targets:=ARRAY[(p_input->'recipients'->>0)::uuid];
    IF NOT EXISTS(SELECT 1 FROM timeax_team.absence_recipient_choices(m.id,org,site) r WHERE r.id=targets[1]) THEN
     RAISE EXCEPTION 'Absence recipient changed' USING ERRCODE='23505';
    END IF;$new2$||chr(13)||$new2$
$new2$);
 IF cardinality(string_to_array(def,$old3$    IF NOT timeax_team.assigned(m.id,site) THEN RAISE EXCEPTION 'Current assignment required' USING ERRCODE='42501';END IF;$old3$||chr(13)||$old3$
$old3$))<>2 THEN RAISE EXCEPTION 'Missing or repeated absence choice anchor 3'; END IF;
 def:=replace(def,$old3$    IF NOT timeax_team.assigned(m.id,site) THEN RAISE EXCEPTION 'Current assignment required' USING ERRCODE='42501';END IF;$old3$||chr(13)||$old3$
$old3$,$new3$    IF site IS NOT NULL AND NOT timeax_team.assigned(m.id,site) THEN RAISE EXCEPTION 'Current assignment required' USING ERRCODE='42501';END IF;$new3$||chr(13)||$new3$
$new3$);
 IF cardinality(string_to_array(def,$old4$    INSERT INTO timeax_team.deliveries(entry_id,recipient) SELECT entry.id,r FROM unnest(targets) r;$old4$||chr(13)||$old4$
$old4$))<>2 THEN RAISE EXCEPTION 'Missing or repeated absence choice anchor 4'; END IF;
 def:=replace(def,$old4$    INSERT INTO timeax_team.deliveries(entry_id,recipient) SELECT entry.id,r FROM unnest(targets) r;$old4$||chr(13)||$old4$
$old4$,$new4$    IF p_action='absence' THEN
     INSERT INTO timeax_team.deliveries(entry_id,recipient)
     SELECT entry.id,r.id FROM timeax_team.absence_recipient_choices(m.id,org,site) r WHERE r.id=targets[1];
     IF NOT FOUND THEN RAISE EXCEPTION 'Absence recipient changed' USING ERRCODE='23505'; END IF;
    ELSE
     INSERT INTO timeax_team.deliveries(entry_id,recipient) SELECT entry.id,r FROM unnest(targets) r;
    END IF;$new4$||chr(13)||$new4$
$new4$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'8e667701f81efd4d52a42b7a8dee2b11824cf82783303342ee1eba70333d21f4' THEN
  RAISE EXCEPTION 'Unreviewed absence choice result';
 END IF;
 SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
  WHERE roleid='timeax_team_owner'::regrole AND member=current_user::regrole AND grantor=current_user::regrole;
 GRANT timeax_team_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres;
 CREATE FUNCTION timeax_team.absence_recipient_choices(p_worker uuid,p_org uuid,p_site uuid)
 RETURNS TABLE(id uuid,role text,name text,organization_name text)
 LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $targets$
  SELECT DISTINCT ON (r.role) r.id,r.role::text,
    CASE WHEN r.role='team_leader' THEN NULLIF(btrim(timeax_core.leader_team_display_name(r.id)),'') ELSE employer.name::text END,
    employer.name::text
  FROM timeax_core.memberships w
  JOIN timeax_core.memberships r ON r.role IN ('agency_admin','factory_admin','team_leader')
  JOIN timeax_core.organizations employer ON employer.id=r.organization_id
  WHERE w.id=p_worker AND w.organization_id=p_org AND w.role='worker'
   AND timeax_team.can_contact(w.id,r.id,p_site)
   AND (
     (p_site IS NULL AND w.organization_kind='agency' AND r.role='agency_admin' AND r.organization_id=p_org
       AND NOT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.membership_id=w.id AND timeax_team.assigned(w.id,g.worksite_id)))
     OR (p_site IS NOT NULL AND timeax_team.assigned(w.id,p_site) AND
       (r.role='agency_admin' AND r.organization_id=p_org
        OR r.role='team_leader' AND timeax_core.leader_team_has_worker(r.id,w.id,p_site)
        OR r.role='factory_admin' AND EXISTS(SELECT 1 FROM timeax_core.worksites s WHERE s.id=p_site AND s.active AND s.owner_organization_id=r.organization_id)))
   )
  ORDER BY r.role,r.id;
 $targets$;
 ALTER FUNCTION timeax_team.absence_recipient_choices(uuid,uuid,uuid) OWNER TO timeax_team_owner;
 REVOKE ALL ON FUNCTION timeax_team.absence_recipient_choices(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
 GRANT CREATE ON SCHEMA timeax_api TO timeax_team_owner;
 EXECUTE def;
 REVOKE CREATE ON SCHEMA timeax_api FROM timeax_team_owner;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'8e667701f81efd4d52a42b7a8dee2b11824cf82783303342ee1eba70333d21f4' THEN
  RAISE EXCEPTION 'Unexpected persisted absence choice definition';
 END IF;
 IF prior.admin_option IS NULL THEN
  REVOKE timeax_team_owner FROM postgres GRANTED BY postgres;
 ELSE
  EXECUTE format('GRANT timeax_team_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END;
$patch$;
COMMIT;
