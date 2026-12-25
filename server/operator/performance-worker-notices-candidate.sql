-- B follow-up: compact worker action notices across all periods. Requires B migration first.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $notices$
DECLARE target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_factory_timecards_owner';
 prior record; lease boolean:=NOT pg_has_role(current_user,owner_role,'USAGE');
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
    OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'ec6df98a1797d0c780874f64e9efdde5500850a998e56e699e839d2b8ea572b5'
 THEN RAISE EXCEPTION 'Unexpected worker notices baseline'; END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid=owner_role::regrole AND member=current_user::regrole AND grantor=current_user::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
 END IF;
 IF array_length(string_to_array(d,' IF p_action=''context'' THEN'),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Worker notices marker missing'; END IF;
 d:=replace(d,' IF p_action=''context'' THEN',' IF p_action=''context'' AND p_input ? ''workerNotices'' THEN
  IF mem.role<>''worker'' OR mem.organization_kind<>''agency'' THEN RAISE EXCEPTION ''Worker notices unavailable'' USING ERRCODE=''42501''; END IF;
  IF (p_input-ARRAY[''organizationId'',''workerNotices''])<>''{}''::jsonb OR p_input->''workerNotices'' IS DISTINCT FROM ''true''::jsonb THEN
   RAISE EXCEPTION ''Invalid worker notices'' USING ERRCODE=''22023''; END IF;
  RETURN jsonb_build_object(''organizationId'',org,''membershipId'',mem.id,''role'',''worker'',''noticeOnly'',true,
   ''shifts'',COALESCE((SELECT jsonb_agg(jsonb_build_object(''id'',s.id,''membership_id'',s.membership_id,''agency_id'',s.agency_id,
     ''state'',s.state,''sent'',false,''revision'',s.revision,''data'',jsonb_build_object(''localDate'',s.data->>''localDate'',''startTime'',s.data->>''startTime'',''endTime'',s.data->>''endTime''),
     ''needsConfirmationAt'',COALESCE((SELECT max(e.created_at) FROM timeax_core.factory_timecard_events e WHERE e.worksite_id=s.worksite_id AND e.shift_id=s.id AND e.action IN (''create'',''correct'')),s.created_at))
      ORDER BY s.local_date,s.start_at,s.id)
    FROM timeax_core.factory_timecard_shifts s
    WHERE s.cancelled_at IS NULL AND s.state=''needs-confirmation'' AND s.membership_id=mem.id AND s.agency_id=org
     AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w WHERE w.worksite_id=s.worksite_id)
     AND EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants c JOIN timeax_core.organizations a ON a.id=c.organization_id WHERE c.worksite_id=s.worksite_id AND c.organization_id=s.agency_id AND c.state=''active'' AND a.state=''active'')
     AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)
   ),''[]''::jsonb),
  ''presenceNotices'',CASE WHEN mem.role=''worker'' THEN COALESCE((SELECT jsonb_agg(notice) FROM (
    SELECT jsonb_build_object(''id'',e.id,''day'',e.after_record->''data''->>''localDate'',''action'',CASE WHEN e.action IN (''presence-select-nfc'',''presence-select-foreman'') THEN ''presence-correct'' ELSE e.action END,''at'',e.created_at)
    || CASE WHEN e.action IN (''review-request-correct'',''review-request-reject'') THEN jsonb_build_object(''reason'',e.input->>''reason'',''tentative'',COALESCE(e.result->''tentative'',''false''::jsonb)) ELSE ''{}''::jsonb END notice
    FROM timeax_core.factory_timecard_events e
    WHERE (e.action IN (''presence-cancel'',''presence-restore'',''presence-correct'') OR (e.action IN (''presence-select-nfc'',''presence-select-foreman'') AND e.result->''hoursChanged''=''true''::jsonb)
      OR e.action IN (''review-request-confirm'',''review-request-correct'',''review-request-reject''))
     AND e.after_record->>''membership_id''=mem.id::text AND e.after_record->>''agency_id''=org::text
     AND e.created_at>=statement_timestamp()-interval ''30 days''
    ORDER BY e.created_at DESC LIMIT 50) rows),''[]''::jsonb) ELSE ''[]''::jsonb END
  );
 END IF;

 IF p_action=''context'' THEN');
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'9e261b5aa557dd2312bca17c1e6d2250d06fbbc1cb17fc2bab1b7e8798ef819d' THEN RAISE EXCEPTION 'Unexpected worker notices successor';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'9e261b5aa557dd2312bca17c1e6d2250d06fbbc1cb17fc2bab1b7e8798ef819d' THEN RAISE EXCEPTION 'Unexpected installed worker notices successor';END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$notices$;
COMMIT;
