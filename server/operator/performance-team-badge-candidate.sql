-- Candidate C: exact existing authorization, unread deliveries only, no recipient or message payload loading.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $badge$
DECLARE target constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_team_owner';
 prior record; lease boolean:=NOT pg_has_role(current_user,owner_role,'USAGE');
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
   OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'8e667701f81efd4d52a42b7a8dee2b11824cf82783303342ee1eba70333d21f4'
 THEN RAISE EXCEPTION 'Unexpected Team badge baseline';END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid=owner_role::regrole AND member=current_user::regrole AND grantor=current_user::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
 END IF;
 IF array_length(string_to_array(d,'IF m.role=''factory_admin'' AND p_action NOT IN (''context'',''read'',''message'',''schedule'',''update-plan'',''cancel'') THEN'),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Team badge marker 0 missing';END IF;
 d:=replace(d,'IF m.role=''factory_admin'' AND p_action NOT IN (''context'',''read'',''message'',''schedule'',''update-plan'',''cancel'') THEN','IF m.role=''factory_admin'' AND p_action NOT IN (''context'',''badge'',''read'',''message'',''schedule'',''update-plan'',''cancel'') THEN');
 IF array_length(string_to_array(d,' IF p_action=''context'' THEN'),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Team badge marker 1 missing';END IF;
 d:=replace(d,' IF p_action=''context'' THEN',' IF p_action=''badge'' THEN'||chr(13)||chr(10)||'  IF (p_input-ARRAY[''organizationId''])<>''{}''::jsonb THEN'||chr(13)||chr(10)||'   RAISE EXCEPTION ''Invalid team badge'' USING ERRCODE=''22023''; END IF;'||chr(13)||chr(10)||'  RETURN ('||chr(13)||chr(10)||'    SELECT jsonb_build_object(''organizationId'',org,''membershipId'',m.id,''role'',m.role,'||chr(13)||chr(10)||'     ''unread'',count(*),'||chr(13)||chr(10)||'     ''keys'',COALESCE(jsonb_agg((CASE WHEN e.kind=''message'' THEN ''team-message-'' ELSE ''team-notice-'' END)||e.id::text ORDER BY e.id)'||chr(13)||chr(10)||'       FILTER(WHERE e.sender<>m.id),''[]''::jsonb))'||chr(13)||chr(10)||'    FROM timeax_team.deliveries d JOIN timeax_team.entries e ON e.id=d.entry_id'||chr(13)||chr(10)||'    WHERE d.recipient=m.id AND d.read_at IS NULL'||chr(13)||chr(10)||'      AND (timeax_team.can_contact(e.sender,m.id,e.site_id) OR m.role=''worker'' AND e.kind=''message'' AND e.payload->>''system''=''shift-cancelled'')'||chr(13)||chr(10)||'  );'||chr(13)||chr(10)||' END IF;'||chr(13)||chr(10)||' IF p_action=''context'' THEN');
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'e90893957ffd000e70f95c78c516c3d9ebb8b40a18626c1fdf2195c32d7a2197' THEN RAISE EXCEPTION 'Unexpected badge successor';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'e90893957ffd000e70f95c78c516c3d9ebb8b40a18626c1fdf2195c32d7a2197' THEN RAISE EXCEPTION 'Unexpected installed badge successor';END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,
      prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$badge$;
COMMIT;
