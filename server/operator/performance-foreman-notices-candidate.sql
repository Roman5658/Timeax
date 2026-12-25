-- Foreman bell compact candidate: exact function replacement, no data change.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $foreman$
DECLARE target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_factory_timecards_owner';
 prior record; lease boolean:=NOT pg_has_role(current_user,owner_role,'USAGE');
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
   OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'9e261b5aa557dd2312bca17c1e6d2250d06fbbc1cb17fc2bab1b7e8798ef819d'
 THEN RAISE EXCEPTION 'Unexpected foreman compact baseline';END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid=owner_role::regrole AND member=current_user::regrole AND grantor=current_user::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
 END IF;
 IF array_length(string_to_array(d,' IF p_action=''context'' THEN'),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Foreman compact marker missing';END IF;
 d:=replace(d,' IF p_action=''context'' THEN',$body$ IF p_action='context' AND p_input ? 'foremanNotices' THEN
  IF mem.role<>'team_leader' OR mem.organization_kind<>'factory' THEN RAISE EXCEPTION 'Foreman notices unavailable' USING ERRCODE='42501'; END IF;
  IF (p_input-ARRAY['organizationId','foremanNotices','archive'])<>'{}'::jsonb OR p_input->'foremanNotices' IS DISTINCT FROM 'true'::jsonb
    OR (p_input->>'archive') IS DISTINCT FROM 'none' THEN RAISE EXCEPTION 'Invalid foreman notices' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('organizationId',org,'membershipId',mem.id,'role','team_leader','noticeOnly',true,
   'sites',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'factoryId',w.owner_organization_id))
    FROM timeax_api.my_worksites(p_issuer,p_subject,org) a JOIN timeax_core.worksites w ON w.id=a.worksite_id JOIN timeax_core.organizations f ON f.id=w.owner_organization_id
    WHERE f.kind='factory' AND w.owner_organization_id=org),'[]'),
   'shifts',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'membership_id',s.membership_id,'agency_id',s.agency_id,'worksite_id',s.worksite_id,
     'source','self','state','needs-review','sent',false,'reviewRequestDeclined',false,'created_at',s.created_at,
     'reviewRequest',CASE rr.action WHEN 'worker-request-review' THEN rr.input->>'reason' WHEN 'review-request-correct' THEN rr.result->>'workerReason' END,
     'data',jsonb_build_object('localDate',s.data->'localDate','startTime',s.data->'startTime','endTime',s.data->'endTime','startAt',s.data->'startAt',
       'nfcPresence',s.data->'nfcPresence','nfcTaps',COALESCE(s.data->'nfcTaps' NOT IN ('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb),false),
       'nfcForemanProposal',COALESCE(s.data->'nfcForemanProposal' NOT IN ('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb),false)))
     ORDER BY s.local_date,s.start_at,s.id)
   FROM timeax_core.factory_timecard_shifts s
   LEFT JOIN LATERAL (
     SELECT r.action,r.input,r.result FROM timeax_core.factory_timecard_events r
     WHERE r.worksite_id=s.worksite_id AND r.shift_id=s.id
       AND r.action IN ('worker-request-review','review-request-correct','review-request-reject')
       AND r.result->>'revision'=s.revision::text
     ORDER BY r.created_at DESC,r.id LIMIT 1
   ) rr ON mem.role IN ('worker','team_leader')
   WHERE s.cancelled_at IS NULL AND s.state='needs-review' AND s.source='self' AND (firstday IS NULL OR s.local_date BETWEEN firstday AND lastday) AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w WHERE w.worksite_id=s.worksite_id)

   AND EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants c JOIN timeax_core.organizations a ON a.id=c.organization_id WHERE c.worksite_id=s.worksite_id AND c.organization_id=s.agency_id AND c.state='active' AND a.state='active')

   AND (mem.role='worker' OR (EXISTS(
     SELECT 1 FROM timeax_core.factory_worker_placements assignment
     JOIN timeax_core.worksite_membership_grants member_grant
       ON member_grant.worksite_id=assignment.worksite_id
      AND member_grant.organization_id=assignment.agency_id
      AND member_grant.membership_id=assignment.membership_id
     WHERE assignment.worksite_id=s.worksite_id
       AND assignment.agency_id=s.agency_id
       AND assignment.membership_id=s.membership_id
       AND assignment.state IN ('approved','revoked')
       AND (s.source='attendance' AND s.data->'foremanRecorded'='true'::jsonb OR
        s.start_at>=CASE WHEN assignment.state='revoked' AND member_grant.valid_from>assignment.starts_at
         THEN assignment.starts_at ELSE greatest(assignment.starts_at,member_grant.valid_from) END)
       AND (member_grant.valid_until IS NULL OR s.end_at<=member_grant.valid_until)
       AND EXISTS (
         SELECT 1 FROM timeax_core.factory_timecard_events approval
         WHERE approval.worksite_id=assignment.worksite_id
           AND approval.action='approve-placement'
           AND approval.result->>'id'=assignment.id::text
           AND approval.created_at<=s.created_at
       )
       AND NOT EXISTS (
         SELECT 1 FROM timeax_core.factory_timecard_events removal
         WHERE removal.worksite_id=assignment.worksite_id
           AND removal.action='revoke-placement'
           AND removal.result->>'id'=assignment.id::text
           AND removal.created_at<=s.created_at
       )
   )))

   AND (mem.role='team_leader' AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,s.worksite_id) OR mem.role='worker' AND s.membership_id=mem.id OR mem.role='factory_admin' AND (
    EXISTS(SELECT 1 FROM timeax_core.worksites own
     JOIN timeax_core.worksite_organization_grants grant_row ON grant_row.worksite_id=own.id
     JOIN timeax_core.organizations recipient ON recipient.id=grant_row.organization_id
     WHERE own.id=s.worksite_id AND own.owner_organization_id=org AND own.active
      AND grant_row.organization_id=s.agency_id AND grant_row.state='active'
      AND recipient.kind='agency' AND recipient.state='active')
 ))
   AND timeax_core.factory_return_shift_available(s.worksite_id,s.agency_id,s.local_date,s.id,mem.id)
   AND rr.action IS DISTINCT FROM 'review-request-reject'),'[]')
  );
 END IF;
$body$||' IF p_action=''context'' THEN');
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'29c2842a80e668f9e49abdb6c020c489da5f9c7c74723ee2228c172ea74d21a5' THEN RAISE EXCEPTION 'Unexpected foreman compact target';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'29c2842a80e668f9e49abdb6c020c489da5f9c7c74723ee2228c172ea74d21a5' THEN RAISE EXCEPTION 'Unexpected installed foreman compact target';END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,
      prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$foreman$;
COMMIT;
