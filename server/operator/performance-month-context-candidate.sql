-- Candidate B: no change in permissions/ownership; use exact live fingerprints and transactionally reject unexpected definitions.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $candidate$
DECLARE target constant regprocedure:='timeax_api.timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_timecards_owner';
 prior record; lease boolean:=NOT pg_has_role(current_user,owner_role,'USAGE');
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
    OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'a8b0952d4ccd4fa338c13f80163ab1302d1197236e1fcfa367cb8a0de3eb5689'
 THEN RAISE EXCEPTION 'Unexpected monthly context baseline'; END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid=owner_role::regrole AND member=current_user::regrole AND grantor=current_user::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
 END IF;
 IF array_length(string_to_array(d,' IF p_action IN (''context'',''context-live'') THEN'),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Monthly scope marker 0 missing'; END IF;
 d:=replace(d,' IF p_action IN (''context'',''context-live'') THEN',' IF p_action IN (''context'',''context-live'') THEN
  IF p_input ? ''month'' THEN
   IF p_action<>''context-live'' OR (p_input-ARRAY[''organizationId'',''month''])<>''{}''::jsonb
      OR jsonb_typeof(p_input->''month'') IS DISTINCT FROM ''string'' OR (p_input->>''month'')!~''^20[0-9]{2}-(0[1-9]|1[0-2])$''
    THEN RAISE EXCEPTION ''Invalid month'' USING ERRCODE=''22023''; END IF;
   firstday=((p_input->>''month'')||''-01'')::date;
   lastday=(firstday+interval ''1 month''-interval ''1 day'')::date;
  END IF;');
 IF array_length(string_to_array(d,'''timeZone'',''Europe/Warsaw'',''staffShiftCancel'',mem.role=''agency_admin'',''workerShiftEdit'',mem.role=''worker'','),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Monthly scope marker 1 missing'; END IF;
 d:=replace(d,'''timeZone'',''Europe/Warsaw'',''staffShiftCancel'',mem.role=''agency_admin'',''workerShiftEdit'',mem.role=''worker'',','''timeZone'',''Europe/Warsaw'',''scopeMonth'',p_input->>''month'',''staffShiftCancel'',mem.role=''agency_admin'',''workerShiftEdit'',mem.role=''worker'',');
 IF array_length(string_to_array(d,'x.state IN (''pending'',''rejected'') ORDER BY x.submitted_at DESC,x.id LIMIT 150'),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Monthly scope marker 2 missing'; END IF;
 d:=replace(d,'x.state IN (''pending'',''rejected'') ORDER BY x.submitted_at DESC,x.id LIMIT 150','x.state IN (''pending'',''rejected'') AND (firstday IS NULL OR x.input->''data''->>''localDate'' BETWEEN firstday::text AND lastday::text) ORDER BY x.submitted_at DESC,x.id LIMIT 150');
 IF array_length(string_to_array(d,'WHERE s.cancelled_at IS NULL AND s.organization_id=org AND (mem.role=''agency_admin'' OR s.membership_id=mem.id)),''[]''),'),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Monthly scope marker 3 missing'; END IF;
 d:=replace(d,'WHERE s.cancelled_at IS NULL AND s.organization_id=org AND (mem.role=''agency_admin'' OR s.membership_id=mem.id)),''[]''),','WHERE s.cancelled_at IS NULL AND s.organization_id=org AND (mem.role=''agency_admin'' OR s.membership_id=mem.id) AND (firstday IS NULL OR s.local_date BETWEEN firstday AND lastday)),''[]''),');
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'716a3f01f37b56bdecbeb4c22462f1fe73c34d25e828a283b02c4662aab5d739' THEN RAISE EXCEPTION 'Unexpected monthly successor';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'716a3f01f37b56bdecbeb4c22462f1fe73c34d25e828a283b02c4662aab5d739'
 THEN RAISE EXCEPTION 'Unexpected installed monthly successor';END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,
      prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$candidate$;
DO $candidate$
DECLARE target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_factory_timecards_owner';
 prior record; lease boolean:=NOT pg_has_role(current_user,owner_role,'USAGE');
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
    OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'9f1ce590c8d0b808bcdf527d2dd1acda0992e9f421b4fcbec2760cabf7cae25d'
 THEN RAISE EXCEPTION 'Unexpected monthly context baseline'; END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid=owner_role::regrole AND member=current_user::regrole AND grantor=current_user::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
 END IF;
 IF array_length(string_to_array(d,'IF NOT (mem.role=''agency_admin'' AND mem.organization_kind=''agency'' OR mem.role IN (''team_leader'',''factory_admin'') AND mem.organization_kind=''factory'')'),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Monthly scope marker 0 missing'; END IF;
 d:=replace(d,'IF NOT (mem.role=''agency_admin'' AND mem.organization_kind=''agency'' OR mem.role IN (''team_leader'',''factory_admin'') AND mem.organization_kind=''factory'')','IF NOT (mem.role IN (''agency_admin'',''worker'') AND mem.organization_kind=''agency'' OR mem.role IN (''team_leader'',''factory_admin'') AND mem.organization_kind=''factory'')');
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'ec6df98a1797d0c780874f64e9efdde5500850a998e56e699e839d2b8ea572b5' THEN RAISE EXCEPTION 'Unexpected monthly successor';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'ec6df98a1797d0c780874f64e9efdde5500850a998e56e699e839d2b8ea572b5'
 THEN RAISE EXCEPTION 'Unexpected installed monthly successor';END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,
      prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$candidate$;
COMMIT;
