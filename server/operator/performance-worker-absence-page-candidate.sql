-- Read-only worker absence history page, scoped to recipient and existing contact rules; synthetic candidate only.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $absencepage$
DECLARE target constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_team_owner';
 prior record; lease boolean:=NOT pg_has_role(current_user,owner_role,'USAGE');
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
    OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'e90893957ffd000e70f95c78c516c3d9ebb8b40a18626c1fdf2195c32d7a2197'
 THEN RAISE EXCEPTION 'Unexpected absence page baseline';END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid=owner_role::regrole AND member=current_user::regrole AND grantor=current_user::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
 END IF;
 IF array_length(string_to_array(d,$marker$ IF p_action='badge' THEN$marker$),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Absent or ambiguous marker';END IF;
 d:=replace(d,$marker$ IF p_action='badge' THEN$marker$,$branch$ IF p_action='worker-absence-page' THEN
  IF m.role<>'agency_admin' OR NOT EXISTS(
    SELECT 1 FROM timeax_core.memberships r WHERE r.id=(p_input->>'workerId')::uuid
      AND r.organization_id=org AND r.role='worker') THEN
   RAISE EXCEPTION 'Agency worker membership required' USING ERRCODE='42501';
  END IF;
  IF p_input-ARRAY['organizationId','workerId','siteId','before']<>'{}'::jsonb
    OR NOT (p_input ?& ARRAY['workerId','siteId','before'])
    OR jsonb_typeof(p_input->'workerId')<>'string'
    OR jsonb_typeof(p_input->'siteId') NOT IN ('string','null')
    OR jsonb_typeof(p_input->'before') NOT IN ('object','null')
    OR (jsonb_typeof(p_input->'before')='object' AND
      ((p_input->'before')-ARRAY['dateFrom','dateTo','id']<>'{}'::jsonb
      OR NOT ((p_input->'before') ?& ARRAY['dateFrom','dateTo','id'])
      OR jsonb_typeof(p_input->'before'->'dateFrom')<>'string'
      OR jsonb_typeof(p_input->'before'->'dateTo')<>'string'
      OR jsonb_typeof(p_input->'before'->'id')<>'string'
      OR (p_input->'before'->>'dateFrom')::date>(p_input->'before'->>'dateTo')::date)) THEN
   RAISE EXCEPTION 'Invalid absence page' USING ERRCODE='22023';
  END IF;
  RETURN (
    WITH bounded AS MATERIALIZED (
      SELECT e.id,e.site_id,e.state,e.payload->>'dateFrom' AS date_from,e.payload->>'dateTo' AS date_to
      FROM timeax_team.entries e JOIN timeax_team.deliveries d ON d.entry_id=e.id AND d.recipient=m.id
      WHERE e.sender=(p_input->>'workerId')::uuid AND e.sender<>m.id AND e.kind='absence'
        AND timeax_team.can_contact(e.sender,m.id,e.site_id)
        AND ((p_input->>'siteId') IS NULL OR e.site_id=(p_input->>'siteId')::uuid)
        AND (jsonb_typeof(p_input->'before')='null'
          OR (e.payload->>'dateFrom',e.payload->>'dateTo')<(p_input->'before'->>'dateFrom',p_input->'before'->>'dateTo')
          OR (e.payload->>'dateFrom',e.payload->>'dateTo')=(p_input->'before'->>'dateFrom',p_input->'before'->>'dateTo')
            AND e.id>(p_input->'before'->>'id')::uuid)
      ORDER BY date_from DESC,date_to DESC,e.id ASC LIMIT 11
    ), visible AS MATERIALIZED (
      SELECT * FROM bounded ORDER BY date_from DESC,date_to DESC,id ASC LIMIT 10
    )
    SELECT jsonb_build_object('organizationId',org,'membershipId',m.id,'role',m.role,
       'workerId',(p_input->>'workerId')::uuid,'siteId',(p_input->>'siteId')::uuid,
       'items',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',v.id,'siteId',v.site_id,'dateFrom',v.date_from,
          'dateTo',v.date_to,'state',v.state,'siteName',COALESCE((SELECT w.name
           FROM timeax_core.worksites w JOIN timeax_core.organizations o ON o.id=w.owner_organization_id
           WHERE w.id=v.site_id AND w.active AND o.state='active' AND
             (timeax_team.assigned(m.id,w.id) OR w.owner_organization_id=org OR EXISTS(
               SELECT 1 FROM timeax_core.worksite_organization_grants g WHERE g.organization_id=org AND g.worksite_id=w.id AND g.state='active'))),''))
          ORDER BY v.date_from DESC,v.date_to DESC,v.id ASC) FROM visible v),'[]'::jsonb),
       'next',CASE WHEN (SELECT count(*) FROM bounded)>10 THEN
          (SELECT jsonb_build_object('id',v.id,'dateFrom',v.date_from,'dateTo',v.date_to)
           FROM visible v ORDER BY v.date_from ASC,v.date_to ASC,v.id DESC LIMIT 1) END)
  );
 END IF;
 IF p_action='badge' THEN$branch$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'36b2d33d39cd4166640b11d32e5d0d4fe13780dc64d78b7f40b5fcae987c37e2' THEN RAISE EXCEPTION 'Unexpected absence page successor';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'36b2d33d39cd4166640b11d32e5d0d4fe13780dc64d78b7f40b5fcae987c37e2' THEN RAISE EXCEPTION 'Unexpected installed absence page successor';END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,
      prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$absencepage$;
COMMIT;
