-- Resolve the exact worker request on its existing connected shift, never a generic schedule.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='45s';
DO $rewrite$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
 old0 constant text:=$a0$ original_mins integer;$a0$;
 new0 constant text:=$b0$ original_mins integer; active_request timeax_core.factory_timecard_events%ROWTYPE; worker_review_reason text;$b0$;
 old1 constant text:=$a1$'worker-request-review','presence-confirm','presence-cancel','presence-restore','presence-correct','presence-observe','presence-select-nfc','presence-select-foreman') THEN RAISE EXCEPTION 'Action unavailable'$a1$;
 new1 constant text:=$b1$'worker-request-review','review-request-confirm','review-request-correct','review-request-reject','presence-confirm','presence-cancel','presence-restore','presence-correct','presence-observe','presence-select-nfc','presence-select-foreman') THEN RAISE EXCEPTION 'Action unavailable'$b1$;
 old2 constant text:=$a2$ELSE e.action END,'at',e.created_at) notice$a2$;
 new2 constant text:=$b2$ELSE e.action END,'at',e.created_at)
    || CASE WHEN e.action IN ('review-request-correct','review-request-reject') THEN jsonb_build_object('reason',e.input->>'reason','tentative',COALESCE(e.result->'tentative','false'::jsonb)) ELSE '{}'::jsonb END notice$b2$;
 old3 constant text:=$a3$OR (e.action IN ('presence-select-nfc','presence-select-foreman') AND e.result->'hoursChanged'='true'::jsonb))$a3$;
 new3 constant text:=$b3$OR (e.action IN ('presence-select-nfc','presence-select-foreman') AND e.result->'hoursChanged'='true'::jsonb)
      OR e.action IN ('review-request-confirm','review-request-correct','review-request-reject'))$b3$;
 old4 constant text:=$a4$'reviewRequest',CASE WHEN mem.role IN ('worker','team_leader') AND s.state='needs-review' THEN
      (SELECT r.input->>'reason' FROM timeax_core.factory_timecard_events r
       WHERE r.worksite_id=s.worksite_id AND r.shift_id=s.id AND r.action='worker-request-review'
        AND r.result->>'revision'=s.revision::text ORDER BY r.created_at DESC,r.id LIMIT 1) END,$a4$;
 new4 constant text:=$b4$'reviewRequest',CASE WHEN mem.role IN ('worker','team_leader') AND s.state='needs-review' AND rr.action IS DISTINCT FROM 'review-request-reject'
      THEN CASE rr.action WHEN 'worker-request-review' THEN rr.input->>'reason' WHEN 'review-request-correct' THEN rr.result->>'workerReason' END END,
    'reviewRequestDeclined',mem.role IN ('worker','team_leader') AND COALESCE(rr.action='review-request-reject',false),
    'reviewRequestOpen',mem.role IN ('worker','team_leader') AND s.source='self' AND s.state='needs-review'
       AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending' AND NOT (s.data ? 'nfcForemanProposal')
       AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)
       AND NOT timeax_core.factory_manual_shift_in_payroll(s.agency_id,s.membership_id,s.id)
       AND rr.action IS DISTINCT FROM 'review-request-reject'
       AND (COALESCE(rr.action IN ('worker-request-review','review-request-correct'),false)
         OR NOT (s.data ? 'nfcTaps') AND EXISTS(SELECT 1 FROM timeax_core.factory_timecard_events worker_start
          JOIN timeax_core.memberships worker_member ON worker_member.id=s.membership_id AND worker_member.identity_id=worker_start.actor_identity
          WHERE worker_start.worksite_id=s.worksite_id AND worker_start.shift_id=s.id AND worker_start.action='create')),$b4$;
 old5 constant text:=$a5$   FROM timeax_core.factory_timecard_shifts s WHERE s.cancelled_at IS NULL AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w WHERE w.worksite_id=s.worksite_id)$a5$;
 new5 constant text:=$b5$   FROM timeax_core.factory_timecard_shifts s
   LEFT JOIN LATERAL (
     SELECT r.action,r.input,r.result FROM timeax_core.factory_timecard_events r
     WHERE r.worksite_id=s.worksite_id AND r.shift_id=s.id
       AND r.action IN ('worker-request-review','review-request-correct','review-request-reject')
       AND r.result->>'revision'=s.revision::text
     ORDER BY r.created_at DESC,r.id LIMIT 1
   ) rr ON mem.role IN ('worker','team_leader')
   WHERE s.cancelled_at IS NULL AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w WHERE w.worksite_id=s.worksite_id)$b5$;
 old6 constant text:=$a6$      AND entry.data->'provisional' IS NOT DISTINCT FROM 'true'::jsonb AND p_input->'allowProvisional' IS NOT DISTINCT FROM 'true'::jsonb
  ) THEN RAISE EXCEPTION 'Provisional correction unavailable'$a6$;
 new6 constant text:=$b6$      AND entry.data->'provisional' IS NOT DISTINCT FROM 'true'::jsonb AND p_input->'allowProvisional' IS NOT DISTINCT FROM 'true'::jsonb
    OR p_action='review-request-correct' AND leader AND p_input->'allowProvisional' IS NOT DISTINCT FROM 'true'::jsonb
  ) THEN RAISE EXCEPTION 'Provisional correction unavailable'$b6$;
 old7 constant text:=$a7$  IF p_action='worker-request-review' THEN
   IF mem.role<>'worker'$a7$;
 new7 constant text:=$b7$  IF p_action IN ('review-request-confirm','review-request-correct','review-request-reject') THEN
   IF NOT leader OR entry.source<>'self' OR entry.state<>'needs-review' OR entry.data->>'nfcPresence'='pending'
   THEN RAISE EXCEPTION 'Active worker review required' USING ERRCODE='42501'; END IF;
   IF jsonb_typeof(p_input->'revision') IS DISTINCT FROM 'number' OR p_input->>'revision' !~ '^[1-9][0-9]{0,8}$'
      OR (p_input->>'revision')::int IS DISTINCT FROM entry.revision
   THEN RAISE EXCEPTION 'Exact worker review revision required' USING ERRCODE='23505'; END IF;
   SELECT * INTO active_request FROM timeax_core.factory_timecard_events e
    WHERE e.worksite_id=site_id AND e.shift_id=entry.id
      AND e.action IN ('worker-request-review','review-request-correct','review-request-reject')
      AND e.result->>'revision'=entry.revision::text
    ORDER BY e.created_at DESC,e.id LIMIT 1;
   IF active_request.action='review-request-reject' OR NOT (
     COALESCE(active_request.action='worker-request-review',false)
     OR COALESCE(active_request.action='review-request-correct' AND active_request.result->'tentative'='true'::jsonb,false)
     OR NOT (entry.data ? 'nfcTaps') AND EXISTS(SELECT 1 FROM timeax_core.factory_timecard_events birth
       WHERE birth.worksite_id=site_id AND birth.shift_id=entry.id AND birth.action='create' AND birth.actor_identity=worker.identity_id)
   ) THEN RAISE EXCEPTION 'Active worker review required' USING ERRCODE='42501'; END IF;
   worker_review_reason=CASE active_request.action WHEN 'worker-request-review' THEN active_request.input->>'reason' WHEN 'review-request-correct' THEN active_request.result->>'workerReason' END;
   IF p_action='review-request-confirm' THEN
    IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
      OR NOT (p_input ?& ARRAY['id','organizationId','worksiteId','operationId','revision','confirmed'])
      OR (p_input-ARRAY['id','organizationId','worksiteId','operationId','revision','confirmed'])<>'{}'::jsonb
    THEN RAISE EXCEPTION 'Explicit review confirmation required' USING ERRCODE='22023'; END IF;
   ELSE
    IF jsonb_typeof(p_input->'reason') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'reason')) NOT BETWEEN 2 AND 500
      OR (p_input->>'reason')~'[[:cntrl:]]'
    THEN RAISE EXCEPTION 'Review decision reason required' USING ERRCODE='22023'; END IF;
    IF p_action='review-request-reject' AND (p_input-ARRAY['id','organizationId','worksiteId','operationId','revision','reason'])<>'{}'::jsonb
    THEN RAISE EXCEPTION 'Invalid review rejection' USING ERRCODE='22023'; END IF;
    IF p_action='review-request-correct' AND ((p_input->>'membershipId')::uuid IS DISTINCT FROM worker.id
       OR (p_input-ARRAY['id','organizationId','worksiteId','operationId','revision','reason','membershipId','data','allowProvisional'])<>'{}'::jsonb)
    THEN RAISE EXCEPTION 'Exact worker correction required' USING ERRCODE='22023'; END IF;
   END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||worker.id,0));
   IF timeax_core.factory_manual_shift_in_payroll(entry.agency_id,worker.id,entry.id)
      THEN RAISE EXCEPTION 'Shift used for payroll' USING ERRCODE='P0001'; END IF;
  END IF;
  IF p_action='review-request-reject' THEN
   UPDATE timeax_core.factory_timecard_shifts
   SET revision=revision+1,state=CASE WHEN active_request.action='worker-request-review' AND active_request.before_record->>'state'='ready'
         AND data->'provisional' IS DISTINCT FROM 'true'::jsonb THEN 'ready' ELSE state END
   WHERE id=entry.id RETURNING * INTO entry;
  ELSIF p_action='worker-request-review' THEN
   IF mem.role<>'worker'$b7$;
 old8 constant text:=$a8$ELSIF p_action IN ('create','correct','presence-correct','presence-observe','presence-select-nfc','presence-select-foreman') THEN$a8$;
 new8 constant text:=$b8$ELSIF p_action IN ('create','correct','review-request-correct','presence-correct','presence-observe','presence-select-nfc','presence-select-foreman') THEN$b8$;
 old9 constant text:=$a9$IF p_action IN ('correct','presence-correct','presence-select-nfc','presence-select-foreman') AND entry.data ? 'nfcTaps' THEN$a9$;
 new9 constant text:=$b9$IF p_action IN ('correct','review-request-correct','presence-correct','presence-select-nfc','presence-select-foreman') AND entry.data ? 'nfcTaps' THEN$b9$;
 old10 constant text:=$a10$OR ends>clock_timestamp()+interval '5 minutes' AND mem.role<>'worker'$a10$;
 new10 constant text:=$b10$OR ends>clock_timestamp()+interval '5 minutes' AND mem.role<>'worker' AND p_action<>'review-request-correct'$b10$;
 old11 constant text:=$a11$   -- A manually entered future end is a forecast, never a reviewed or payable shift.$a11$;
 new11 constant text:=$b11$   IF p_action='review-request-correct' AND (day<>entry.local_date OR starts>clock_timestamp() OR
      ends>clock_timestamp() AND p_input->'allowProvisional' IS DISTINCT FROM 'true'::jsonb)
    THEN RAISE EXCEPTION 'Expected checkout requires an already started shift and explicit opt-in' USING ERRCODE='22023'; END IF;

   -- A manually entered future end is a forecast, never a reviewed or payable shift.$b11$;
 old12 constant text:=$a12$ELSIF p_action='correct' AND entry.data->>'entryTiming' IN ('backdated','advance')$a12$;
 new12 constant text:=$b12$ELSIF p_action IN ('correct','review-request-correct') AND entry.data->>'entryTiming' IN ('backdated','advance')$b12$;
 old13 constant text:=$a13$IF mem.role='worker' AND ends>clock_timestamp() THEN data_json=data_json||jsonb_build_object('provisional',true);END IF;$a13$;
 new13 constant text:=$b13$IF (mem.role='worker' OR p_action='review-request-correct') AND ends>clock_timestamp() THEN data_json=data_json||jsonb_build_object('provisional',true);END IF;$b13$;
 old14 constant text:=$a14$THEN 'ready' WHEN leader THEN 'needs-confirmation' ELSE 'needs-review' END WHERE id=entry.id RETURNING * INTO entry;$a14$;
 new14 constant text:=$b14$THEN 'ready' WHEN p_action='review-request-correct' AND data_json->'provisional'='true'::jsonb THEN 'needs-review' WHEN leader THEN 'needs-confirmation' ELSE 'needs-review' END WHERE id=entry.id RETURNING * INTO entry;$b14$;
 old15 constant text:=$a15$IF p_action='review' AND NOT (leader AND entry.source='self'$a15$;
 new15 constant text:=$b15$IF p_action IN ('review','review-request-confirm') AND NOT (leader AND entry.source='self'$b15$;
 old16 constant text:=$a16$IF p_action IN ('review','confirm') AND entry.end_at>clock_timestamp()$a16$;
 new16 constant text:=$b16$IF p_action IN ('review','review-request-confirm','confirm') AND entry.end_at>clock_timestamp()$b16$;
 old17 constant text:=$a17$IF p_action='review' AND entry.data->'provisional'='true'::jsonb$a17$;
 new17 constant text:=$b17$IF p_action IN ('review','review-request-confirm') AND entry.data->'provisional'='true'::jsonb$b17$;
 old18 constant text:=$a18$data=CASE WHEN p_action='review' THEN data-'provisional' ELSE data END$a18$;
 new18 constant text:=$b18$data=CASE WHEN p_action IN ('review','review-request-confirm') THEN data-'provisional' ELSE data END$b18$;
 old19 constant text:=$a19$    WHEN p_action='worker-cancel' THEN jsonb_build_object('id',entry.id,'revision',entry.revision,'cancelled',true)$a19$;
 new19 constant text:=$b19$    WHEN p_action='review-request-reject' THEN jsonb_build_object('id',entry.id,'revision',entry.revision,'state',entry.state,'reviewRequestDeclined',true)
    WHEN p_action='review-request-correct' THEN jsonb_build_object('id',entry.id,'revision',entry.revision,'state',entry.state,
      'tentative',COALESCE(entry.data->'provisional'='true'::jsonb,false),'workerReason',worker_review_reason)
    WHEN p_action='worker-cancel' THEN jsonb_build_object('id',entry.id,'revision',entry.revision,'cancelled',true)$b19$;
 old20 constant text:=$a20$AND s.source='self' AND s.state IN ('ready','needs-review') AND s.data ? 'nfcTaps'$a20$;
 new20 constant text:=$b20$AND s.source='self' AND s.state IN ('ready','needs-review')$b20$;
 old21 constant text:=$a21$AND create_event.actor_identity=principal AND create_event.input->>'source'='nfc-stationary-web')
       AND NOT EXISTS$a21$;
 new21 constant text:=$b21$AND create_event.actor_identity=principal
           AND ((s.data ? 'nfcTaps') AND create_event.input->>'source'='nfc-stationary-web'
             OR NOT (s.data ? 'nfcTaps') AND create_event.input->>'source' IS DISTINCT FROM 'nfc-stationary-web'))
       AND NOT EXISTS$b21$;
 old22 constant text:=$a22$OR entry.state NOT IN ('ready','needs-review') OR NOT (entry.data ? 'nfcTaps')
     OR entry.end_at>clock_timestamp()$a22$;
 new22 constant text:=$b22$OR entry.state NOT IN ('ready','needs-review')
     OR entry.end_at>clock_timestamp()$b22$;
 old23 constant text:=$a23$AND create_event.actor_identity=principal AND create_event.input->>'source'='nfc-stationary-web')
    THEN RAISE EXCEPTION 'Own completed NFC shift required'$a23$;
 new23 constant text:=$b23$AND create_event.actor_identity=principal
           AND ((entry.data ? 'nfcTaps') AND create_event.input->>'source'='nfc-stationary-web'
             OR NOT (entry.data ? 'nfcTaps') AND create_event.input->>'source' IS DISTINCT FROM 'nfc-stationary-web'))
    THEN RAISE EXCEPTION 'Own completed shift required'$b23$;
BEGIN
 IF current_user<>'postgres'
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_factory_timecards_owner'::regrole
  OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('timeax_push.enqueue_notification(uuid)') AND proowner='postgres'::regrole)
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'c0425eb248196e698d06d413381a499cc4df625b279e03f597b69114aff80835'
 THEN RAISE EXCEPTION 'Unreviewed worker review base';END IF;
 IF cardinality(string_to_array(def,old0))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 0'; END IF;
 def:=replace(def,old0,new0);
 IF cardinality(string_to_array(def,old1))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 1'; END IF;
 def:=replace(def,old1,new1);
 IF cardinality(string_to_array(def,old2))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 2'; END IF;
 def:=replace(def,old2,new2);
 IF cardinality(string_to_array(def,old3))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 3'; END IF;
 def:=replace(def,old3,new3);
 IF cardinality(string_to_array(def,old4))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 4'; END IF;
 def:=replace(def,old4,new4);
 IF cardinality(string_to_array(def,old5))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 5'; END IF;
 def:=replace(def,old5,new5);
 IF cardinality(string_to_array(def,old6))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 6'; END IF;
 def:=replace(def,old6,new6);
 IF cardinality(string_to_array(def,old7))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 7'; END IF;
 def:=replace(def,old7,new7);
 IF cardinality(string_to_array(def,old8))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 8'; END IF;
 def:=replace(def,old8,new8);
 IF cardinality(string_to_array(def,old9))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 9'; END IF;
 def:=replace(def,old9,new9);
 IF cardinality(string_to_array(def,old10))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 10'; END IF;
 def:=replace(def,old10,new10);
 IF cardinality(string_to_array(def,old11))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 11'; END IF;
 def:=replace(def,old11,new11);
 IF cardinality(string_to_array(def,old12))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 12'; END IF;
 def:=replace(def,old12,new12);
 IF cardinality(string_to_array(def,old13))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 13'; END IF;
 def:=replace(def,old13,new13);
 IF cardinality(string_to_array(def,old14))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 14'; END IF;
 def:=replace(def,old14,new14);
 IF cardinality(string_to_array(def,old15))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 15'; END IF;
 def:=replace(def,old15,new15);
 IF cardinality(string_to_array(def,old16))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 16'; END IF;
 def:=replace(def,old16,new16);
 IF cardinality(string_to_array(def,old17))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 17'; END IF;
 def:=replace(def,old17,new17);
 IF cardinality(string_to_array(def,old18))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 18'; END IF;
 def:=replace(def,old18,new18);
 IF cardinality(string_to_array(def,old19))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 19'; END IF;
 def:=replace(def,old19,new19);
 IF cardinality(string_to_array(def,old20))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 20'; END IF;
 def:=replace(def,old20,new20);
 IF cardinality(string_to_array(def,old21))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 21'; END IF;
 def:=replace(def,old21,new21);
 IF cardinality(string_to_array(def,old22))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 22'; END IF;
 def:=replace(def,old22,new22);
 IF cardinality(string_to_array(def,old23))<>2 THEN RAISE EXCEPTION 'Unexpected worker review anchor 23'; END IF;
 def:=replace(def,old23,new23);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'1b673cd4d1070db4c556586476adc01fe74abb73601b0b1376c9befb6c37b0e6' THEN RAISE EXCEPTION 'Unreviewed worker review function';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_factory_timecards_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'1b673cd4d1070db4c556586476adc01fe74abb73601b0b1376c9befb6c37b0e6' THEN RAISE EXCEPTION 'Persisted worker review fingerprint differs';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $rewrite$;
CREATE FUNCTION timeax_core.capture_factory_worker_review_push() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $push$
BEGIN
 IF TG_OP='INSERT' AND TG_TABLE_SCHEMA='timeax_core' AND TG_TABLE_NAME='factory_timecard_events'
    AND NEW.action IN ('review-request-confirm','review-request-correct','review-request-reject')
    AND NEW.before_record->>'id'=NEW.shift_id::text AND NEW.after_record->>'id'=NEW.shift_id::text
    AND NEW.before_record->>'agency_id'=NEW.after_record->>'agency_id'
    AND NEW.before_record->>'membership_id'=NEW.after_record->>'membership_id'
 THEN
  BEGIN
   PERFORM timeax_push.enqueue_notification((NEW.after_record->>'membership_id')::uuid);
  EXCEPTION WHEN OTHERS THEN
   RAISE LOG 'Timeax worker review push unavailable (SQLSTATE %)',SQLSTATE;
  END;
 END IF;
 RETURN NEW;
END $push$;
REVOKE ALL ON FUNCTION timeax_core.capture_factory_worker_review_push()
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_web_push_login;
CREATE TRIGGER factory_worker_review_push AFTER INSERT ON timeax_core.factory_timecard_events
 FOR EACH ROW WHEN (NEW.action IN ('review-request-confirm','review-request-correct','review-request-reject'))
 EXECUTE FUNCTION timeax_core.capture_factory_worker_review_push();
COMMIT;
