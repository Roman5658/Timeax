-- Staff cancellation is a ledger reversal, not deletion of its audit evidence.
-- New writes are scoped by the existing RPCs. Already-filed records remain intact.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='40s';

CREATE FUNCTION timeax_core.staff_shift_cancel_input(doc jsonb) RETURNS void
 LANGUAGE plpgsql SET search_path TO pg_catalog,pg_temp AS $body$
BEGIN
 IF jsonb_typeof(doc) IS DISTINCT FROM 'object'
  OR NOT (doc ?& ARRAY['id','organizationId','worksiteId','operationId','revision','reason','confirmed'])
  OR (doc-ARRAY['id','organizationId','worksiteId','operationId','revision','reason','confirmed'])<>'{}'::jsonb
  OR doc->'confirmed' IS DISTINCT FROM 'true'::jsonb
  OR jsonb_typeof(doc->'revision') IS DISTINCT FROM 'number'
  OR doc->>'revision' !~ '^[1-9][0-9]{0,8}$'
  OR doc->>'id' IS NULL OR doc->>'worksiteId' IS NULL OR doc->>'operationId' IS NULL
  OR jsonb_typeof(doc->'reason') IS DISTINCT FROM 'string'
  OR length(btrim(doc->>'reason')) NOT BETWEEN 2 AND 500
  OR doc->>'reason' ~ '[[:cntrl:]‪-‮⁦-⁩]' THEN
  RAISE EXCEPTION 'Shift, revision, confirmation and reason required' USING ERRCODE='22023';
 END IF;
END
$body$;
REVOKE ALL ON FUNCTION timeax_core.staff_shift_cancel_input(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.staff_shift_cancel_input(jsonb) TO timeax_timecards_owner,timeax_factory_timecards_owner;

CREATE FUNCTION timeax_core.notify_staff_shift_cancel(sender_id uuid, worker_id uuid, site_id uuid, actor_role text, shift_day date, reason text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $body$
DECLARE new_id uuid:=gen_random_uuid(); title text;
BEGIN
 title:=CASE actor_role WHEN 'agency_admin' THEN 'Agencja anulowała Twoją zmianę'
  WHEN 'team_leader' THEN 'Kierownik anulował Twoją zmianę' WHEN 'factory_admin' THEN 'Zakład anulował Twoją zmianę' END;
 IF title IS NULL OR COALESCE(length(btrim(reason)),0) NOT BETWEEN 2 AND 500 OR reason~'[[:cntrl:]]' THEN
  RAISE EXCEPTION 'Invalid cancellation notice' USING ERRCODE='22023';
 END IF;
 INSERT INTO timeax_team.entries(id,sender,kind,site_id,payload) VALUES(new_id,sender_id,'message',site_id,
  jsonb_build_object('system','shift-cancelled','actorRole',actor_role,'localDate',shift_day,'subject',title,'text',btrim(reason)));
 INSERT INTO timeax_team.deliveries(entry_id,recipient) VALUES(new_id,worker_id);
END
$body$;
REVOKE ALL ON FUNCTION timeax_core.notify_staff_shift_cancel(uuid,uuid,uuid,text,date,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.notify_staff_shift_cancel(uuid,uuid,uuid,text,date,text)
 TO timeax_timecards_owner,timeax_factory_timecards_owner;

-- Permit only this server-owned notice function to use the existing delivery lane.
DO $acl$
DECLARE prior record;
BEGIN
 IF NOT has_table_privilege('postgres','timeax_team.entries','INSERT') OR NOT has_table_privilege('postgres','timeax_team.deliveries','INSERT') THEN
  SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
   ON m.roleid='timeax_team_owner'::regrole AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole;
  EXECUTE 'GRANT timeax_team_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  EXECUTE 'GRANT INSERT ON timeax_team.entries,timeax_team.deliveries TO postgres';
  IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_team_owner FROM postgres GRANTED BY postgres';
  ELSE EXECUTE format('GRANT timeax_team_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$acl$;
CREATE FUNCTION pg_temp.shift_cancel_replace_once(def text, old text, new text) RETURNS text LANGUAGE plpgsql AS $body$
BEGIN
 IF length(def)-length(replace(def,old,''))<>length(old) THEN RAISE EXCEPTION 'Unexpected staff cancellation anchor'; END IF;
 RETURN replace(def,old,new);
END
$body$;

DO $rewrite0$
DECLARE
 target constant regprocedure:='timeax_api.timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_timecards_owner';
 prior record; borrowed boolean:=false;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'3dbb898600debed64015a6a16b870288193c6eeda62e00af357f900bcb3aefb3'
  THEN RAISE EXCEPTION 'Unreviewed staff cancellation base'; END IF;
 def:=pg_temp.shift_cancel_replace_once(def,$a0$ IF p_action='read' THEN$a0$,$b0$ IF p_action='staff-cancel' THEN
  IF mem.role<>'agency_admin' THEN RAISE EXCEPTION 'Agency administrator required' USING ERRCODE='42501'; END IF;
  PERFORM timeax_core.staff_shift_cancel_input(p_input);
  site_id:=(p_input->>'worksiteId')::uuid; op:=(p_input->>'operationId')::uuid;
  PERFORM 1 FROM timeax_core.worksites w WHERE w.id=site_id AND w.owner_organization_id=org FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Internal site required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||site_id,0));
  SELECT s.* INTO entry FROM timeax_core.timecard_shifts s WHERE s.id=(p_input->>'id')::uuid
   AND s.organization_id=org AND s.worksite_id=site_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own shift required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||entry.membership_id,0));
  SELECT s.* INTO STRICT entry FROM timeax_core.timecard_shifts s WHERE s.id=entry.id AND s.organization_id=org AND s.worksite_id=site_id FOR UPDATE;
  SELECT r.* INTO prior FROM timeax_core.timecard_revisions r WHERE r.actor_identity=principal AND r.operation_id=op;
  IF FOUND THEN
   IF prior.shift_id<>entry.id OR prior.input IS DISTINCT FROM p_input OR prior.reason IS DISTINCT FROM 'agency cancelled shift'
    THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='23505'; END IF;
   RETURN jsonb_build_object('id',entry.id,'revision',prior.revision,'cancelled',true);
  END IF;
  IF entry.cancelled_at IS NOT NULL OR entry.revision IS DISTINCT FROM (p_input->>'revision')::int THEN
   RAISE EXCEPTION 'Revision conflict' USING ERRCODE='23505'; END IF;
  IF EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.organization_id=org AND c.worksite_id=site_id AND entry.local_date BETWEEN c.date_from AND c.date_to)
   OR timeax_core.worker_shift_in_payroll(org,entry.membership_id,entry.id) THEN RAISE EXCEPTION 'Period already closed' USING ERRCODE='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q WHERE q.agency_id=org AND q.worker_id=entry.membership_id
    AND q.state='pending' AND q.input->>'id'=entry.id::text) THEN RAISE EXCEPTION 'Resolve pending review first' USING ERRCODE='P0002'; END IF;
  UPDATE timeax_core.timecard_shifts SET cancelled_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1
   WHERE id=entry.id RETURNING * INTO entry;
  INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason)
   VALUES(entry.id,entry.revision,principal,op,p_input,entry.data,'agency cancelled shift');
  PERFORM timeax_core.notify_staff_shift_cancel(mem.id,entry.membership_id,site_id,mem.role,entry.local_date,p_input->>'reason');
  RETURN jsonb_build_object('id',entry.id,'revision',entry.revision,'cancelled',true);
 END IF;

 IF p_action='read' THEN$b0$);
 def:=pg_temp.shift_cancel_replace_once(def,$a1$'timeZone','Europe/Warsaw','workerShiftEdit'$a1$,$b1$'timeZone','Europe/Warsaw','staffShiftCancel',mem.role='agency_admin','workerShiftEdit'$b1$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'a8b0952d4ccd4fa338c13f80163ab1302d1197236e1fcfa367cb8a0de3eb5689' THEN RAISE EXCEPTION 'Unexpected staff cancellation definition'; END IF;
 IF NOT pg_has_role(current_user,owner_role,'USAGE') THEN
  SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
   ON m.roleid=owner_role::regrole AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'a8b0952d4ccd4fa338c13f80163ab1302d1197236e1fcfa367cb8a0de3eb5689' THEN RAISE EXCEPTION 'Unexpected persisted staff cancellation definition'; END IF;
 IF borrowed THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$rewrite0$;

DO $rewrite1$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_factory_timecards_owner';
 prior record; borrowed boolean:=false;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'977ff5cea712fc6dfa9cf5d0a74e4a7ffddc86bd8370a3ffd4b359f5823cf225'
  THEN RAISE EXCEPTION 'Unreviewed staff cancellation base'; END IF;
 def:=pg_temp.shift_cancel_replace_once(def,$a0$ IF p_action='history' THEN$a0$,$b0$ IF p_action='staff-cancel' THEN
  IF NOT (leader OR mem.role='agency_admin') THEN RAISE EXCEPTION 'Staff only' USING ERRCODE='42501'; END IF;
  PERFORM timeax_core.staff_shift_cancel_input(p_input);
 END IF;

 IF p_action='history' THEN$b0$);
 def:=pg_temp.shift_cancel_replace_once(def,$a1$'liveAgencyShifts',CASE$a1$,$b1$'staffShiftCancel',mem.role IN ('agency_admin','team_leader'),
     'liveAgencyShifts',CASE$b1$);
 def:=pg_temp.shift_cancel_replace_once(def,$a2$'dispute','worker-cancel','worker-request-review'$a2$,$b2$'dispute','staff-cancel','worker-cancel','worker-request-review'$b2$);
 def:=pg_temp.shift_cancel_replace_once(def,$a3$IF NOT (leader OR mem.role='worker' AND worker.id=mem.id) THEN$a3$,$b3$IF NOT (leader OR mem.role='worker' AND worker.id=mem.id OR p_action='staff-cancel' AND mem.role='agency_admin' AND entry.agency_id=org AND worker.organization_id=org) THEN$b3$);
 def:=pg_temp.shift_cancel_replace_once(def,$a4$  IF entry.data ? 'nfcForemanProposal' AND p_action NOT IN ('presence-observe','presence-select-nfc','presence-select-foreman')$a4$,$b4$  IF entry.data ? 'nfcForemanProposal' AND p_action NOT IN ('staff-cancel','presence-observe','presence-select-nfc','presence-select-foreman')$b4$);
 def:=pg_temp.shift_cancel_replace_once(def,$a5$  IF p_action IN ('review-request-confirm','review-request-correct','review-request-reject') THEN
$a5$,$b5$  IF p_action='staff-cancel' THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||worker.id,0));
   IF timeax_core.factory_manual_shift_in_payroll(entry.agency_id,worker.id,entry.id)
      THEN RAISE EXCEPTION 'Shift used for payroll' USING ERRCODE='P0001'; END IF;
   UPDATE timeax_core.factory_timecard_shifts SET cancelled_at=clock_timestamp(),revision=revision+1
    WHERE id=entry.id RETURNING * INTO entry;
   PERFORM timeax_core.notify_staff_shift_cancel(mem.id,worker.id,site_id,mem.role,entry.local_date,p_input->>'reason');
   result:=jsonb_build_object('id',entry.id,'revision',entry.revision,'cancelled',true);
   INSERT INTO timeax_core.factory_timecard_events(worksite_id,shift_id,actor_identity,operation_id,action,input,result,before_record,after_record)
    VALUES(site_id,entry.id,principal,op,p_action,p_input,result,before_json,to_jsonb(entry));
   RETURN result;
  END IF;
  IF p_action IN ('review-request-confirm','review-request-correct','review-request-reject') THEN
$b5$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'9f1ce590c8d0b808bcdf527d2dd1acda0992e9f421b4fcbec2760cabf7cae25d' THEN RAISE EXCEPTION 'Unexpected staff cancellation definition'; END IF;
 IF NOT pg_has_role(current_user,owner_role,'USAGE') THEN
  SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
   ON m.roleid=owner_role::regrole AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'9f1ce590c8d0b808bcdf527d2dd1acda0992e9f421b4fcbec2760cabf7cae25d' THEN RAISE EXCEPTION 'Unexpected persisted staff cancellation definition'; END IF;
 IF borrowed THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$rewrite1$;

DO $rewrite2$
DECLARE
 target constant regprocedure:='timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 owner_role constant text:='postgres';
 prior record; borrowed boolean:=false;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'fe2595bbb27287e30033f0c30c782d4c12e0115176b2b8de11df87e0bf7ea84d'
  THEN RAISE EXCEPTION 'Unreviewed staff cancellation base'; END IF;
 def:=pg_temp.shift_cancel_replace_once(def,$a0$AND (p_action NOT IN ('own-staff-context','own-staff-history','own-staff-delivery-preview'$a0$,$b0$AND (p_action NOT IN ('own-staff-context','own-staff-history','own-staff-cancel','own-staff-delivery-preview'$b0$);
 def:=pg_temp.shift_cancel_replace_once(def,$a1$NOT timeax_core.leader_team_has_worker(p_member,(prior.result->>'membershipId')::uuid,(prior.result->>'worksiteId')::uuid)$a1$,$b1$NOT (CASE WHEN p_action='own-staff-cancel' THEN timeax_core.leader_own_sheet_worker(p_member,(prior.result->>'membershipId')::uuid,(prior.result->>'worksiteId')::uuid) ELSE timeax_core.leader_team_has_worker(p_member,(prior.result->>'membershipId')::uuid,(prior.result->>'worksiteId')::uuid) END)$b1$);
 def:=pg_temp.shift_cancel_replace_once(def,$a2$OR leader AND NOT timeax_core.leader_team_has_worker(p_member,prior_shift.member_id,prior_shift.worksite_id)$a2$,$b2$OR leader AND NOT (CASE WHEN p_action='own-staff-cancel' THEN timeax_core.leader_own_sheet_worker(p_member,prior_shift.member_id,prior_shift.worksite_id) ELSE timeax_core.leader_team_has_worker(p_member,prior_shift.member_id,prior_shift.worksite_id) END)$b2$);
 def:=pg_temp.shift_cancel_replace_once(def,$a3$'ownStaffEnabled',true,$a3$,$b3$'ownStaffEnabled',true,'staffShiftCancel',admin OR leader,$b3$);
 def:=pg_temp.shift_cancel_replace_once(def,$a4$WHERE s.factory_id=p_org AND s.work_day>=v_month$a4$,$b4$WHERE s.factory_id=p_org AND s.status<>'cancelled' AND s.work_day>=v_month$b4$);
 def:=pg_temp.shift_cancel_replace_once(def,$a5$   out_doc:=timeax_core.factory_own_staff_shift_json(prior_shift);
  ELSE$a5$,$b5$   IF p_action='own-staff-cancel' THEN
    PERFORM timeax_core.notify_staff_shift_cancel(p_member,prior_shift.member_id,prior_shift.worksite_id,p_role,prior_shift.work_day,p_input->>'reason');
   END IF;
   out_doc:=timeax_core.factory_own_staff_shift_json(prior_shift);
  ELSE$b5$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'90c8444f0bf41b6f9049353d5e7f7a88bda66c1cfdc982910c9f878bc2775fd8' THEN RAISE EXCEPTION 'Unexpected staff cancellation definition'; END IF;
 IF NOT pg_has_role(current_user,owner_role,'USAGE') THEN
  SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
   ON m.roleid=owner_role::regrole AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'90c8444f0bf41b6f9049353d5e7f7a88bda66c1cfdc982910c9f878bc2775fd8' THEN RAISE EXCEPTION 'Unexpected persisted staff cancellation definition'; END IF;
 IF borrowed THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$rewrite2$;

DO $rewrite3$
DECLARE
 target constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 owner_role constant text:='timeax_team_owner';
 prior record; borrowed boolean:=false;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>owner_role
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'fb4017d9b033a8043881d34963c5b9bd0d1dc9e6d703228c3d9f38a088e20864'
  THEN RAISE EXCEPTION 'Unreviewed staff cancellation base'; END IF;
 def:=pg_temp.shift_cancel_replace_once(def,$a0$d.read_at IS NULL AND timeax_team.can_contact(e.sender,m.id,e.site_id)$a0$,$b0$d.read_at IS NULL AND (timeax_team.can_contact(e.sender,m.id,e.site_id) OR m.role='worker' AND e.kind='message' AND e.payload->>'system'='shift-cancelled')$b0$);
 def:=pg_temp.shift_cancel_replace_once(def,$a1$OR d.recipient=m.id AND timeax_team.can_contact(e.sender,m.id,e.site_id)$a1$,$b1$OR d.recipient=m.id AND (timeax_team.can_contact(e.sender,m.id,e.site_id) OR m.role='worker' AND e.kind='message' AND e.payload->>'system'='shift-cancelled')$b1$);
 def:=pg_temp.shift_cancel_replace_once(def,$a2$AND d.recipient=m.id AND timeax_team.can_contact(e.sender,m.id,e.site_id);$a2$,$b2$AND d.recipient=m.id AND (timeax_team.can_contact(e.sender,m.id,e.site_id) OR m.role='worker' AND e.kind='message' AND e.payload->>'system'='shift-cancelled');$b2$);
 def:=pg_temp.shift_cancel_replace_once(def,$a3$AND e.kind='message' AND e.state='active' FOR SHARE;$a3$,$b3$AND e.kind='message' AND e.state='active' AND e.payload->>'system' IS DISTINCT FROM 'shift-cancelled' FOR SHARE;$b3$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'09f62b4b505b815390aeff16ac338095a497853d43869cc89f21b689d6f0180a' THEN RAISE EXCEPTION 'Unexpected staff cancellation definition'; END IF;
 IF NOT pg_has_role(current_user,owner_role,'USAGE') THEN
  SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
   ON m.roleid=owner_role::regrole AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole;
  EXECUTE format('GRANT %I TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres',owner_role);
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'09f62b4b505b815390aeff16ac338095a497853d43869cc89f21b689d6f0180a' THEN RAISE EXCEPTION 'Unexpected persisted staff cancellation definition'; END IF;
 IF borrowed THEN
  IF prior.admin_option IS NULL THEN EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',owner_role);
  ELSE EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',owner_role,prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$rewrite3$;
COMMIT;
