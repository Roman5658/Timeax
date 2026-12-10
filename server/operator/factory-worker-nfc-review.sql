-- Workers can request review of a completed, proven NFC shift in the connected factory.
-- No time totals, tap data, historical rows, or payment status are overwritten.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='40s';
DO $rewrite$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_timecards_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47'
  THEN RAISE EXCEPTION 'Unreviewed factory timecards function'; END IF;
 IF length(def)-length(replace(def,$from0$    'leaderCanCorrect',mem.role='team_leader' AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)$from0$,''))<>length($from0$    'leaderCanCorrect',mem.role='team_leader' AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)$from0$)
  THEN RAISE EXCEPTION 'Unexpected explicit review anchor 0'; END IF;
 def:=replace(def,$from0$    'leaderCanCorrect',mem.role='team_leader' AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)$from0$,$to0$    'workerCanRequestReview',mem.role='worker' AND mem.id=s.membership_id AND org=s.agency_id
       AND s.source='self' AND s.state IN ('ready','needs-review') AND s.data ? 'nfcTaps'
       AND s.end_at<=statement_timestamp() AND s.data->'provisional' IS DISTINCT FROM 'true'::jsonb
       AND timeax_core.factory_shift_worker(s.worksite_id,s.membership_id)
       AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)
       AND NOT timeax_core.factory_manual_shift_in_payroll(s.agency_id,s.membership_id,s.id)
       AND EXISTS(SELECT 1 FROM timeax_core.factory_timecard_events create_event
          WHERE create_event.worksite_id=s.worksite_id AND create_event.shift_id=s.id AND create_event.action='create'
           AND create_event.actor_identity=principal AND create_event.input->>'source'='nfc-stationary-web')
       AND NOT EXISTS(SELECT 1 FROM timeax_core.factory_timecard_events request_event
          WHERE request_event.worksite_id=s.worksite_id AND request_event.shift_id=s.id
           AND request_event.action='worker-request-review' AND request_event.result->>'revision'=s.revision::text),
    'reviewRequest',CASE WHEN mem.role IN ('worker','team_leader') AND s.state='needs-review' THEN
      (SELECT r.input->>'reason' FROM timeax_core.factory_timecard_events r
       WHERE r.worksite_id=s.worksite_id AND r.shift_id=s.id AND r.action='worker-request-review'
        AND r.result->>'revision'=s.revision::text ORDER BY r.created_at DESC,r.id LIMIT 1) END,
    'leaderCanCorrect',mem.role='team_leader' AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)$to0$);
 IF length(def)-length(replace(def,$from1$  IF p_action NOT IN ('create','correct','review','confirm','dispute','worker-cancel') THEN RAISE EXCEPTION 'Action unavailable' USING ERRCODE='22023';END IF;$from1$,''))<>length($from1$  IF p_action NOT IN ('create','correct','review','confirm','dispute','worker-cancel') THEN RAISE EXCEPTION 'Action unavailable' USING ERRCODE='22023';END IF;$from1$)
  THEN RAISE EXCEPTION 'Unexpected explicit review anchor 1'; END IF;
 def:=replace(def,$from1$  IF p_action NOT IN ('create','correct','review','confirm','dispute','worker-cancel') THEN RAISE EXCEPTION 'Action unavailable' USING ERRCODE='22023';END IF;$from1$,$to1$  IF p_action NOT IN ('create','correct','review','confirm','dispute','worker-cancel','worker-request-review') THEN RAISE EXCEPTION 'Action unavailable' USING ERRCODE='22023';END IF;$to1$);
 IF length(def)-length(replace(def,$from2$  IF p_action='worker-cancel' THEN$from2$,''))<>length($from2$  IF p_action='worker-cancel' THEN$from2$)
  THEN RAISE EXCEPTION 'Unexpected explicit review anchor 2'; END IF;
 def:=replace(def,$from2$  IF p_action='worker-cancel' THEN$from2$,$to2$  IF p_action='worker-request-review' THEN
   IF mem.role<>'worker' OR mem.id<>worker.id OR entry.agency_id<>org OR entry.source<>'self'
     OR entry.state NOT IN ('ready','needs-review') OR NOT (entry.data ? 'nfcTaps')
     OR entry.end_at>clock_timestamp() OR entry.data->'provisional'='true'::jsonb
     OR NOT EXISTS(SELECT 1 FROM timeax_core.factory_timecard_events create_event
          WHERE create_event.worksite_id=entry.worksite_id AND create_event.shift_id=entry.id AND create_event.action='create'
           AND create_event.actor_identity=principal AND create_event.input->>'source'='nfc-stationary-web')
    THEN RAISE EXCEPTION 'Own completed NFC shift required' USING ERRCODE='42501';END IF;
   IF NOT (p_input ?& ARRAY['id','organizationId','worksiteId','operationId','revision','reason'])
     OR (p_input-ARRAY['id','organizationId','worksiteId','operationId','revision','reason'])<>'{}'::jsonb
     OR jsonb_typeof(p_input->'revision') IS DISTINCT FROM 'number'
     OR p_input->>'revision' !~ '^[1-9][0-9]{0,8}$'
     OR jsonb_typeof(p_input->'reason') IS DISTINCT FROM 'string'
     OR length(btrim(p_input->>'reason')) NOT BETWEEN 2 AND 500
     OR (p_input->>'reason')~'[[:cntrl:]]'
    THEN RAISE EXCEPTION 'Review reason required' USING ERRCODE='22023';END IF;
   IF EXISTS(SELECT 1 FROM timeax_core.factory_timecard_events request_event
          WHERE request_event.worksite_id=entry.worksite_id AND request_event.shift_id=entry.id
           AND request_event.action='worker-request-review' AND request_event.result->>'revision'=entry.revision::text)
    THEN RAISE EXCEPTION 'Review already requested' USING ERRCODE='23505';END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||worker.id,0));
   IF timeax_core.factory_manual_shift_in_payroll(org,worker.id,entry.id)
    THEN RAISE EXCEPTION 'Shift used for payroll' USING ERRCODE='P0001';END IF;
   UPDATE timeax_core.factory_timecard_shifts SET state='needs-review',revision=revision+1
    WHERE id=entry.id RETURNING * INTO entry;
  ELSIF p_action='worker-cancel' THEN$to2$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd'
  THEN RAISE EXCEPTION 'Unreviewed explicit NFC review result'; END IF;
 SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
   EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
   borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd'
  THEN RAISE EXCEPTION 'Unexpected persisted explicit NFC review result'; END IF;
 IF NOT borrowed THEN RETURN; END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $rewrite$;
COMMIT;
