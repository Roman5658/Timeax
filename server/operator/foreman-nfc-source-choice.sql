-- Stage both NFC and observed times on the same shift, then explicitly select one.
-- No shift data is backfilled. The source's NFC tap timestamps are never changed.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='45s';
DO $rewrite$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
 old0 constant text:=$a0$ agency_approved_at timestamptz;$a0$;
 new0 constant text:=$b0$ agency_approved_at timestamptz; proposal jsonb; original_nfc jsonb; original_start timestamptz; original_end timestamptz; original_mins integer;$b0$;
 old1 constant text:=$a1$'worker-cancel','worker-request-review','presence-confirm','presence-cancel','presence-restore','presence-correct') THEN RAISE EXCEPTION 'Action unavailable'$a1$;
 new1 constant text:=$b1$'worker-cancel','worker-request-review','presence-confirm','presence-cancel','presence-restore','presence-correct','presence-observe','presence-select-nfc','presence-select-foreman') THEN RAISE EXCEPTION 'Action unavailable'$b1$;
 old2 constant text:=$a2$OR s.end_at>clock_timestamp() OR s.data->'provisional'='true'::jsonb)) THEN RAISE EXCEPTION 'Unresolved shifts'$a2$;
 new2 constant text:=$b2$OR s.end_at>clock_timestamp() OR s.data->'provisional'='true'::jsonb OR s.data ? 'nfcForemanProposal')) THEN RAISE EXCEPTION 'Unresolved shifts'$b2$;
 old3 constant text:=$a3$AND s.end_at<=clock_timestamp() AND s.data->'provisional' IS DISTINCT FROM 'true'::jsonb$a3$;
 new3 constant text:=$b3$AND s.end_at<=clock_timestamp() AND NOT (s.data ? 'nfcForemanProposal') AND s.data->'provisional' IS DISTINCT FROM 'true'::jsonb$b3$;
 old4 constant text:=$a4$'state',s.state,'sent',false,'tentative',COALESCE(s.data->>'nfcPresence'='pending',false) OR COALESCE(s.data->'provisional'='true'::jsonb,false) OR s.end_at>statement_timestamp(),'data',s.data$a4$;
 new4 constant text:=$b4$'state',s.state,'sent',false,'tentative',COALESCE(s.data->>'nfcPresence'='pending',false) OR s.data ? 'nfcForemanProposal' OR COALESCE(s.data->'provisional'='true'::jsonb,false) OR s.end_at>statement_timestamp(),'data',s.data-'nfcForemanProposal'$b4$;
 old5 constant text:=$a5$'shifts',CASE WHEN mem.role IN ('team_leader','worker','factory_admin') THEN COALESCE((SELECT jsonb_agg(to_jsonb(s)||jsonb_build_object('sent'$a5$;
 new5 constant text:=$b5$'shifts',CASE WHEN mem.role IN ('team_leader','worker','factory_admin') THEN COALESCE((SELECT jsonb_agg((CASE WHEN mem.role='team_leader' THEN to_jsonb(s) ELSE to_jsonb(s)#-'{data,nfcForemanProposal}' END)||jsonb_build_object('sent'$b5$;
 old6 constant text:=$a6$'tentative',COALESCE(s.data->'provisional'='true'::jsonb,false) OR s.end_at>statement_timestamp(),$a6$;
 new6 constant text:=$b6$'tentative',COALESCE(s.data->'provisional'='true'::jsonb,false) OR s.end_at>statement_timestamp(),
    'leaderCanObserveNfc',mem.role='team_leader' AND s.data ? 'nfcTaps' AND NOT (s.data ? 'nfcSelectedSource')
       AND ((s.data->>'nfcPresence'='pending' AND s.state IN ('ready','needs-review')) OR (s.state='ready' AND NOT (s.data ? 'nfcPresence'))) AND s.end_at<=statement_timestamp()
       AND EXISTS(SELECT 1 FROM timeax_core.foreman_nfc_presence p WHERE p.worksite_id=s.worksite_id AND p.leader_membership_id=mem.id)
       AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)
       AND NOT timeax_core.factory_manual_shift_in_payroll(s.agency_id,s.membership_id,s.id),$b6$;
 old7 constant text:=$a7$'leaderCanCorrect',mem.role='team_leader' AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending'$a7$;
 new7 constant text:=$b7$'leaderCanCorrect',mem.role='team_leader' AND NOT (s.data ? 'nfcForemanProposal') AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending'$b7$;
 old8 constant text:=$a8$AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending'
       AND s.end_at$a8$;
 new8 constant text:=$b8$AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending' AND NOT (s.data ? 'nfcForemanProposal')
       AND s.end_at$b8$;
 old9 constant text:=$a9$'action',e.action,'at',e.created_at) notice$a9$;
 new9 constant text:=$b9$'action',CASE WHEN e.action IN ('presence-select-nfc','presence-select-foreman') THEN 'presence-correct' ELSE e.action END,'at',e.created_at) notice$b9$;
 old10 constant text:=$a10$WHERE e.action IN ('presence-cancel','presence-restore','presence-correct')$a10$;
 new10 constant text:=$b10$WHERE (e.action IN ('presence-cancel','presence-restore','presence-correct') OR (e.action IN ('presence-select-nfc','presence-select-foreman') AND e.result->'hoursChanged'='true'::jsonb))$b10$;
 old11 constant text:=$a11$'before',before_record,'after',after_record,'note',COALESCE(input->>'note',input->>'reason',''),'createdAt',created_at) ORDER BY created_at,id) FROM timeax_core.factory_timecard_events WHERE shift_id=entry.id$a11$;
 new11 constant text:=$b11$'before',CASE WHEN leader THEN before_record ELSE before_record#-'{data,nfcForemanProposal}' END,'after',CASE WHEN leader THEN after_record ELSE after_record#-'{data,nfcForemanProposal}' END,'note',COALESCE(input->>'note',input->>'reason',''),'createdAt',created_at) ORDER BY created_at,id) FROM timeax_core.factory_timecard_events WHERE shift_id=entry.id AND (leader OR action<>'presence-observe')$b11$;
 old12 constant text:=$a12$  IF p_action IN ('presence-confirm','presence-cancel','presence-restore','presence-correct') THEN$a12$;
 new12 constant text:=$b12$  IF entry.data ? 'nfcForemanProposal' AND p_action NOT IN ('presence-observe','presence-select-nfc','presence-select-foreman')
   THEN RAISE EXCEPTION 'Choose the shift source' USING ERRCODE='P0002'; END IF;
  IF p_action IN ('presence-observe','presence-select-nfc','presence-select-foreman') THEN
   IF jsonb_typeof(p_input->'operationId') IS DISTINCT FROM 'string' OR jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string'
    THEN RAISE EXCEPTION 'Exact NFC shift and operation required' USING ERRCODE='22023'; END IF;
   IF jsonb_typeof(p_input->'revision') IS DISTINCT FROM 'number' OR (p_input->>'revision')::int IS DISTINCT FROM entry.revision
    THEN RAISE EXCEPTION 'Exact NFC shift revision required' USING ERRCODE='23505'; END IF;
   IF NOT leader OR NOT (entry.data ? 'nfcTaps') OR entry.end_at>clock_timestamp() OR entry.data ? 'nfcSelectedSource'
      OR NOT (COALESCE(entry.data->>'nfcPresence'='pending',false) AND entry.state IN ('ready','needs-review') OR (entry.state='ready' AND NOT (entry.data ? 'nfcPresence')))
      OR (p_action='presence-observe' AND NOT EXISTS(SELECT 1 FROM timeax_core.foreman_nfc_presence p WHERE p.worksite_id=site_id AND p.leader_membership_id=mem.id))
   THEN RAISE EXCEPTION 'NFC choice unavailable' USING ERRCODE='42501'; END IF;
   IF timeax_core.factory_manual_shift_in_payroll(entry.agency_id,worker.id,entry.id)
      THEN RAISE EXCEPTION 'Shift used for payroll' USING ERRCODE='P0001'; END IF;
   IF p_action='presence-observe' THEN
    IF (p_input->>'membershipId')::uuid IS DISTINCT FROM worker.id OR jsonb_typeof(p_input->'reason') IS DISTINCT FROM 'string'
       OR length(btrim(p_input->>'reason')) NOT BETWEEN 2 AND 500 OR (p_input->>'reason')~'[[:cntrl:]]'
    THEN RAISE EXCEPTION 'Observation reason and exact worker required' USING ERRCODE='22023'; END IF;
    original_start=date_trunc('minute',(entry.data#>>'{nfcTaps,startAt}')::timestamptz);
    original_end=date_trunc('minute',(entry.data#>>'{nfcTaps,endAt}')::timestamptz);
    IF original_start IS NULL OR original_end IS NULL OR original_end<=original_start OR original_end>clock_timestamp()
       OR original_end-original_start>interval '24 hours' OR (original_start AT TIME ZONE 'Europe/Warsaw')::date<>entry.local_date
    THEN RAISE EXCEPTION 'Recorded NFC interval unavailable' USING ERRCODE='P0002'; END IF;
    original_mins=extract(epoch FROM original_end-original_start)/60;
    original_nfc=jsonb_build_object('localDate',entry.local_date,'startAt',to_char(original_start AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'endAt',to_char(original_end AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'startTime',to_char(original_start AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
      'endTime',to_char(original_end AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
      'grossMinutes',original_mins,'paidMinutes',original_mins,'breakMinutes',0,'breakTreatment','unpaid','breakStatus','not-reported','comment','');
   ELSE
    proposal=entry.data->'nfcForemanProposal';
    IF jsonb_typeof(proposal) IS DISTINCT FROM 'object' OR (p_input-ARRAY['organizationId','worksiteId','operationId','id','revision'])<>'{}'::jsonb
    THEN RAISE EXCEPTION 'Shift has no pending NFC choice' USING ERRCODE='P0002'; END IF;
   END IF;
  END IF;
  IF p_action IN ('presence-confirm','presence-cancel','presence-restore','presence-correct') THEN$b12$;
 old13 constant text:=$a13$ELSIF p_action IN ('create','correct','presence-correct') THEN$a13$;
 new13 constant text:=$b13$ELSIF p_action IN ('create','correct','presence-correct','presence-observe','presence-select-nfc','presence-select-foreman') THEN$b13$;
 old14 constant text:=$a14$   data_json=p_input->'data';starts=$a14$;
 new14 constant text:=$b14$   data_json=CASE p_action WHEN 'presence-select-nfc' THEN proposal->'nfc' WHEN 'presence-select-foreman' THEN proposal->'data' ELSE p_input->'data' END;
   data_json=data_json-ARRAY['nfcForemanProposal','nfcSelectedSource','nfcTaps','nfcPresence','nfcPlanProposal'];
   starts=$b14$;
 old15 constant text:=$a15$   IF p_action IN ('correct','presence-correct') AND entry.data ? 'nfcTaps' THEN$a15$;
 new15 constant text:=$b15$   IF p_action IN ('correct','presence-correct','presence-select-nfc','presence-select-foreman') AND entry.data ? 'nfcTaps' THEN$b15$;
 old16 constant text:=$a16$     IF entry.data ? 'nfcPlanProposal' THEN data_json=data_json||jsonb_build_object('nfcPlanProposal',entry.data->'nfcPlanProposal');END IF;$a16$;
 new16 constant text:=$b16$     IF entry.data ? 'nfcPlanProposal' THEN data_json=data_json||jsonb_build_object('nfcPlanProposal',entry.data->'nfcPlanProposal');END IF;
     IF p_action IN ('presence-select-nfc','presence-select-foreman') THEN
      data_json=data_json||jsonb_build_object('nfcPresence','confirmed','nfcSelectedSource',CASE WHEN p_action='presence-select-nfc' THEN 'nfc' ELSE 'foreman' END);
     ELSIF entry.data ? 'nfcSelectedSource' THEN
      data_json=data_json||jsonb_build_object('nfcSelectedSource',entry.data->'nfcSelectedSource');
     END IF;$b16$;
 old17 constant text:=$a17$   -- A manually entered future end is a forecast, never a reviewed or payable shift.$a17$;
 new17 constant text:=$b17$   IF p_action IN ('presence-observe','presence-select-nfc','presence-select-foreman') AND (day<>entry.local_date OR ends>clock_timestamp())
    THEN RAISE EXCEPTION 'Invalid observed shift interval' USING ERRCODE='22023'; END IF;

   -- A manually entered future end is a forecast, never a reviewed or payable shift.$b17$;
 old18 constant text:=$a18$   IF p_action='create' THEN

    INSERT INTO timeax_core.factory_timecard_shifts$a18$;
 new18 constant text:=$b18$   IF p_action='presence-observe' THEN
    UPDATE timeax_core.factory_timecard_shifts
     SET data=jsonb_set(data,'{nfcForemanProposal}',jsonb_build_object('data',data_json,'reason',btrim(p_input->>'reason'),'nfc',original_nfc)),
         revision=revision+1 WHERE id=entry.id RETURNING * INTO entry;
   ELSIF p_action='create' THEN

    INSERT INTO timeax_core.factory_timecard_shifts$b18$;
 old19 constant text:=$a19$state=CASE WHEN p_action='presence-correct' THEN 'ready' WHEN leader THEN 'needs-confirmation' ELSE 'needs-review' END WHERE id=entry.id$a19$;
 new19 constant text:=$b19$state=CASE WHEN p_action IN ('presence-correct','presence-select-nfc','presence-select-foreman') THEN 'ready' WHEN leader THEN 'needs-confirmation' ELSE 'needs-review' END WHERE id=entry.id$b19$;
 old20 constant text:=$a20$  result=CASE WHEN p_action='worker-cancel' THEN jsonb_build_object('id',entry.id,'revision',entry.revision,'cancelled',true)$a20$;
 new20 constant text:=$b20$  result=CASE WHEN p_action='presence-observe' THEN jsonb_build_object('id',entry.id,'revision',entry.revision,'state',entry.state,'proposalPending',true)
    WHEN p_action IN ('presence-select-nfc','presence-select-foreman') THEN jsonb_build_object('id',entry.id,'revision',entry.revision,'state',entry.state,'selectedSource',entry.data->>'nfcSelectedSource',
       'hoursChanged',(before_json->>'start_at')::timestamptz IS DISTINCT FROM entry.start_at OR (before_json->>'end_at')::timestamptz IS DISTINCT FROM entry.end_at
         OR before_json#>'{data,paidMinutes}' IS DISTINCT FROM entry.data->'paidMinutes'
         OR before_json#>'{data,breakMinutes}' IS DISTINCT FROM entry.data->'breakMinutes'
         OR before_json#>'{data,breakTreatment}' IS DISTINCT FROM entry.data->'breakTreatment')
    WHEN p_action='worker-cancel' THEN jsonb_build_object('id',entry.id,'revision',entry.revision,'cancelled',true)$b20$;
BEGIN
 IF current_user<>'postgres'
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_factory_timecards_owner'::regrole
  OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('timeax_push.enqueue_notification(uuid)') AND proowner='postgres'::regrole)
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'6e6a748e3bf9a329d3bb1f0ddfa79e9c52125b22471bfaeec4b22625eec9e818'
 THEN RAISE EXCEPTION 'Unreviewed NFC choice base';END IF;
 IF cardinality(string_to_array(def,old0))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 0'; END IF;
 def:=replace(def,old0,new0);
 IF cardinality(string_to_array(def,old1))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 1'; END IF;
 def:=replace(def,old1,new1);
 IF cardinality(string_to_array(def,old2))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 2'; END IF;
 def:=replace(def,old2,new2);
 IF cardinality(string_to_array(def,old3))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 3'; END IF;
 def:=replace(def,old3,new3);
 IF cardinality(string_to_array(def,old4))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 4'; END IF;
 def:=replace(def,old4,new4);
 IF cardinality(string_to_array(def,old5))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 5'; END IF;
 def:=replace(def,old5,new5);
 IF cardinality(string_to_array(def,old6))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 6'; END IF;
 def:=replace(def,old6,new6);
 IF cardinality(string_to_array(def,old7))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 7'; END IF;
 def:=replace(def,old7,new7);
 IF cardinality(string_to_array(def,old8))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 8'; END IF;
 def:=replace(def,old8,new8);
 IF cardinality(string_to_array(def,old9))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 9'; END IF;
 def:=replace(def,old9,new9);
 IF cardinality(string_to_array(def,old10))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 10'; END IF;
 def:=replace(def,old10,new10);
 IF cardinality(string_to_array(def,old11))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 11'; END IF;
 def:=replace(def,old11,new11);
 IF cardinality(string_to_array(def,old12))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 12'; END IF;
 def:=replace(def,old12,new12);
 IF cardinality(string_to_array(def,old13))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 13'; END IF;
 def:=replace(def,old13,new13);
 IF cardinality(string_to_array(def,old14))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 14'; END IF;
 def:=replace(def,old14,new14);
 IF cardinality(string_to_array(def,old15))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 15'; END IF;
 def:=replace(def,old15,new15);
 IF cardinality(string_to_array(def,old16))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 16'; END IF;
 def:=replace(def,old16,new16);
 IF cardinality(string_to_array(def,old17))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 17'; END IF;
 def:=replace(def,old17,new17);
 IF cardinality(string_to_array(def,old18))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 18'; END IF;
 def:=replace(def,old18,new18);
 IF cardinality(string_to_array(def,old19))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 19'; END IF;
 def:=replace(def,old19,new19);
 IF cardinality(string_to_array(def,old20))<>2 THEN RAISE EXCEPTION 'Unexpected NFC choice anchor 20'; END IF;
 def:=replace(def,old20,new20);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'c0425eb248196e698d06d413381a499cc4df625b279e03f597b69114aff80835' THEN RAISE EXCEPTION 'Unreviewed NFC choice function';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_factory_timecards_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'c0425eb248196e698d06d413381a499cc4df625b279e03f597b69114aff80835' THEN RAISE EXCEPTION 'Persisted NFC choice fingerprint differs';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $rewrite$;
CREATE FUNCTION timeax_core.capture_nfc_shift_choice_push() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $push$
BEGIN
 IF TG_OP='INSERT' AND TG_TABLE_SCHEMA='timeax_core' AND TG_TABLE_NAME='factory_timecard_events'
    AND NEW.action IN ('presence-select-nfc','presence-select-foreman') AND NEW.result->'hoursChanged'='true'::jsonb
    AND NEW.before_record->>'id'=NEW.shift_id::text AND NEW.after_record->>'id'=NEW.shift_id::text
    AND NEW.before_record->>'agency_id'=NEW.after_record->>'agency_id'
    AND NEW.before_record->>'membership_id'=NEW.after_record->>'membership_id'
 THEN
  BEGIN
   PERFORM timeax_push.enqueue_notification((NEW.after_record->>'membership_id')::uuid);
  EXCEPTION WHEN OTHERS THEN
   RAISE LOG 'Timeax NFC choice push unavailable (SQLSTATE %)',SQLSTATE;
  END;
 END IF;
 RETURN NEW;
END $push$;
REVOKE ALL ON FUNCTION timeax_core.capture_nfc_shift_choice_push()
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_web_push_login;
CREATE TRIGGER factory_nfc_shift_choice_push AFTER INSERT ON timeax_core.factory_timecard_events
 FOR EACH ROW WHEN (NEW.action IN ('presence-select-nfc','presence-select-foreman') AND NEW.result->'hoursChanged'='true'::jsonb)
 EXECUTE FUNCTION timeax_core.capture_nfc_shift_choice_push();
COMMIT;
