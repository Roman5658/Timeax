-- Home candidate: exact function replacement, no data change.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $home$
DECLARE target constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_team_owner';
 prior record; lease boolean:=NOT pg_has_role(current_user,owner_role,'USAGE');
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
   OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'36b2d33d39cd4166640b11d32e5d0d4fe13780dc64d78b7f40b5fcae987c37e2'
 THEN RAISE EXCEPTION 'Unexpected Team home baseline';END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid=owner_role::regrole AND member=current_user::regrole AND grantor=current_user::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
 END IF;
 IF array_length(string_to_array(d,' IF p_action=''context'' THEN'),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Team home marker missing';END IF;
 d:=replace(d,' IF p_action=''context'' THEN',$body$ IF p_action='home' THEN
  IF m.role NOT IN ('worker','agency_admin') THEN RAISE EXCEPTION 'Own home role required' USING ERRCODE='42501'; END IF;
  IF (p_input-ARRAY['organizationId','month'])<>'{}'::jsonb OR jsonb_typeof(p_input->'month') IS DISTINCT FROM 'string' OR p_input->>'month' !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'
    THEN RAISE EXCEPTION 'Invalid home month' USING ERRCODE='22023'; END IF;
  firstday:=((p_input->>'month')||'-01')::date;
  lastday:=(firstday+interval '1 month'-interval '1 day')::date;
  RETURN jsonb_build_object('organizationId',org,'membershipId',m.id,'role',m.role,'scopeMonth',p_input->>'month',
   'badge', (SELECT jsonb_build_object('organizationId',org,'membershipId',m.id,'role',m.role,
      'unread',count(*),'keys',COALESCE(jsonb_agg((CASE WHEN e.kind='message' THEN 'team-message-' ELSE 'team-notice-' END)||e.id::text ORDER BY e.id)
       FILTER(WHERE e.sender<>m.id),'[]'::jsonb))
     FROM timeax_team.deliveries d JOIN timeax_team.entries e ON e.id=d.entry_id
     WHERE d.recipient=m.id AND d.read_at IS NULL
       AND (timeax_team.can_contact(e.sender,m.id,e.site_id) OR m.role='worker' AND e.kind='message' AND e.payload->>'system'='shift-cancelled')),
   'sites',CASE WHEN m.role='worker' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'canPlan',((m.role='agency_admin' AND w.owner_organization_id=org) OR (m.role='team_leader' AND timeax_team.assigned(m.id,w.id))))) FROM timeax_core.worksites w JOIN timeax_core.organizations o ON o.id=w.owner_organization_id
    WHERE w.active AND o.state='active' AND (timeax_team.assigned(m.id,w.id) OR m.role='factory_admin' AND w.owner_organization_id=org OR m.role='agency_admin' AND (w.owner_organization_id=org OR EXISTS(
      SELECT 1 FROM timeax_core.worksite_organization_grants c WHERE c.organization_id=org AND c.worksite_id=w.id AND c.state='active')))),'[]') ELSE '[]'::jsonb END,
   'entries',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'siteId',e.site_id,
     'payload',CASE e.kind WHEN 'absence' THEN jsonb_build_object('dateFrom',e.payload->'dateFrom','dateTo',e.payload->'dateTo')
       WHEN 'schedule' THEN jsonb_build_object('localDate',e.payload->'localDate','startTime',e.payload->'startTime','endTime',e.payload->'endTime') ELSE '{}'::jsonb END,
     'state',e.state,'revision',e.revision,'createdAt',e.created_at,'sender',e.sender,'outgoing',e.sender=m.id,'read',d.read_at IS NOT NULL)
     ORDER BY e.created_at DESC) FROM timeax_team.entries e LEFT JOIN timeax_team.deliveries d ON d.entry_id=e.id AND d.recipient=m.id
    WHERE e.state='active' AND (
      (e.kind='absence' AND e.payload->>'dateFrom'<=to_char(lastday,'YYYY-MM-DD') AND e.payload->>'dateTo'>=to_char(firstday,'YYYY-MM-DD')
        AND (m.role='worker' AND e.sender=m.id OR m.role='agency_admin' AND e.sender<>m.id AND d.recipient=m.id AND timeax_team.can_contact(e.sender,m.id,e.site_id)))
      OR (m.role='worker' AND e.kind='schedule' AND e.sender<>m.id AND d.recipient=m.id AND timeax_team.can_contact(e.sender,m.id,e.site_id)
        AND e.payload->>'localDate' BETWEEN to_char(firstday,'YYYY-MM-DD') AND to_char(lastday,'YYYY-MM-DD'))
      OR (m.role='agency_admin' AND e.kind='message' AND e.sender<>m.id AND d.recipient=m.id AND d.read_at IS NULL AND timeax_team.can_contact(e.sender,m.id,e.site_id))
    )),'[]'),
   'agencySchedule',CASE WHEN m.role='agency_admin' THEN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id',p.id,'siteId',p.site_id,'localDate',p.payload->>'localDate',
      'startTime',p.payload->>'startTime','endTime',p.payload->>'endTime','planBatchId',p.payload->>'planBatchId',
      'state',p.state,'recipients',p.recipients
    ) ORDER BY p.payload->>'localDate',p.payload->>'startTime',p.id)
    FROM (
     SELECT e.id,e.site_id,e.payload,e.state,jsonb_agg(d.recipient ORDER BY d.recipient) AS recipients
     FROM timeax_core.memberships r
     JOIN timeax_team.deliveries d ON d.recipient=r.id
     JOIN timeax_team.entries e ON e.id=d.entry_id AND e.kind='schedule'
     JOIN timeax_core.worksites w ON w.id=e.site_id AND w.active
     JOIN timeax_core.memberships s ON s.id=e.sender
     WHERE e.state='active' AND e.payload->>'localDate' BETWEEN to_char(firstday,'YYYY-MM-DD') AND to_char(lastday,'YYYY-MM-DD')
       AND r.organization_id=org AND r.role='worker' AND r.state='active'
       AND timeax_team.assigned(r.id,w.id,(e.payload->>'startAt')::timestamptz,(e.payload->>'endAt')::timestamptz)
       AND (s.organization_id=org AND w.owner_organization_id=org
         OR s.role='team_leader' AND timeax_team.can_contact(e.sender,m.id,e.site_id)
         OR s.role='factory_admin' AND s.organization_kind='factory' AND s.organization_id=w.owner_organization_id
           AND timeax_team.can_contact(e.sender,r.id,e.site_id))
     GROUP BY e.id,e.site_id,e.payload,e.state
    ) p
   ),'[]'::jsonb) ELSE '[]'::jsonb END,
   'templates',CASE WHEN m.role='worker' THEN COALESCE((SELECT jsonb_agg(to_jsonb(t)-'identity_id' ORDER BY name,id) FROM timeax_team.templates t WHERE identity_id=v_actor),'[]') ELSE '[]' END);
 END IF;
$body$||' IF p_action=''context'' THEN');
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'6e858fa2a35e8b11e7d3d8e9cff64f5998ba504d5c814ee95b564fd429b01135' THEN RAISE EXCEPTION 'Unexpected home target';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'6e858fa2a35e8b11e7d3d8e9cff64f5998ba504d5c814ee95b564fd429b01135' THEN RAISE EXCEPTION 'Unexpected installed home target';END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,
      prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$home$;
COMMIT;
