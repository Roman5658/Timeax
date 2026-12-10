-- Authoritative attendance and reviewed hours from an assigned foreman.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='45s';
DO $rewrite$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
 old0 constant text:=$a0$'create','correct','review','confirm','dispute','worker-cancel'$a0$;
 new0 constant text:=$b0$'create','presence-create','correct','review','confirm','dispute','worker-cancel'$b0$;
 old1 constant text:=$a1$  IF p_action='create' THEN

   -- The worker$a1$;
 new1 constant text:=$b1$  IF p_action IN ('create','presence-create') THEN

   -- The worker$b1$;
 old2 constant text:=$a2$   IF effective_mode IS NULL THEN RAISE EXCEPTION 'Leader must select mode' USING ERRCODE='42501';END IF;$a2$;
 new2 constant text:=$b2$   IF effective_mode IS NULL AND p_action='create' THEN RAISE EXCEPTION 'Leader must select mode' USING ERRCODE='42501';END IF;$b2$;
 old3 constant text:=$a3$   IF NOT FOUND OR NOT (effective_mode='self' AND mem.role='worker' AND worker.id=mem.id OR effective_mode='attendance' AND leader) THEN RAISE EXCEPTION 'Entry mode does not permit actor' USING ERRCODE='42501';END IF;
   IF timeax_core.connected_nfc_is_enabled(site_id,worker.organization_id) THEN RAISE EXCEPTION 'NFC time entry is enabled' USING ERRCODE='42501';END IF;$a3$;
 new3 constant text:=$b3$   IF p_action='presence-create' THEN
    IF NOT FOUND OR NOT leader OR NOT COALESCE(CASE WHEN timeax_core.connected_nfc_is_enabled(site_id,worker.organization_id)
     THEN EXISTS(SELECT 1 FROM timeax_core.foreman_nfc_presence p WHERE p.worksite_id=site_id AND p.leader_membership_id=mem.id)
     ELSE effective_mode='attendance' END,false) THEN RAISE EXCEPTION 'Entry mode does not permit actor' USING ERRCODE='42501';END IF;
    IF (p_input-ARRAY['organizationId','worksiteId','membershipId','operationId','data'])<>'{}'::jsonb
      THEN RAISE EXCEPTION 'Invalid foreman attendance' USING ERRCODE='22023';END IF;
    effective_mode='attendance';
   ELSE
    IF NOT FOUND OR NOT (effective_mode='self' AND mem.role='worker' AND worker.id=mem.id OR effective_mode='attendance' AND leader) THEN RAISE EXCEPTION 'Entry mode does not permit actor' USING ERRCODE='42501';END IF;
    IF timeax_core.connected_nfc_is_enabled(site_id,worker.organization_id) THEN RAISE EXCEPTION 'NFC time entry is enabled' USING ERRCODE='42501';END IF;
   END IF;$b3$;
 old4 constant text:=$a4$ELSIF p_action IN ('create','correct','review-request-correct'$a4$;
 new4 constant text:=$b4$ELSIF p_action IN ('create','presence-create','correct','review-request-correct'$b4$;
 old5 constant text:=$a5$data_json=data_json-ARRAY['nfcForemanProposal'$a5$;
 new5 constant text:=$b5$data_json=data_json-ARRAY['foremanRecorded','nfcForemanProposal'$b5$;
 old6 constant text:=$a6$IF starts IS NULL OR ends IS NULL OR day IS NULL OR ends<=starts OR (starts>clock_timestamp() AND (mem.role<>'worker' OR day>(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date+1)) OR ends-starts>interval '24 hours'
    OR ends>clock_timestamp()+interval '5 minutes' AND mem.role<>'worker' AND p_action<>'review-request-correct'$a6$;
 new6 constant text:=$b6$IF starts IS NULL OR ends IS NULL OR day IS NULL OR ends<=starts OR
    (CASE WHEN p_action IN ('presence-create','review-request-correct') OR p_action='correct' AND leader AND entry.data->'foremanRecorded'='true'::jsonb
      THEN day>(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
      ELSE starts>clock_timestamp() AND (mem.role<>'worker' OR day>(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date+1) END)
    OR ends-starts>interval '24 hours'
    OR ends>clock_timestamp()+interval '5 minutes' AND mem.role<>'worker' AND p_action NOT IN ('presence-create','review-request-correct')
      AND NOT COALESCE(p_action='correct' AND leader AND entry.data->'foremanRecorded'='true'::jsonb,false)$b6$;
 old7 constant text:=$a7$IF p_action='review-request-correct' AND (day<>entry.local_date OR starts>clock_timestamp() OR
      ends>clock_timestamp() AND p_input->'allowProvisional' IS DISTINCT FROM 'true'::jsonb)
    THEN RAISE EXCEPTION 'Expected checkout requires an already started shift and explicit opt-in' USING ERRCODE='22023'; END IF;$a7$;
 new7 constant text:=$b7$IF p_action='review-request-correct' AND day<>entry.local_date
    THEN RAISE EXCEPTION 'Change the hours of the requested day' USING ERRCODE='22023'; END IF;$b7$;
 old8 constant text:=$a8$IF (mem.role='worker' OR p_action='review-request-correct') AND ends>clock_timestamp() THEN data_json=data_json||jsonb_build_object('provisional',true);END IF;
   IF NOT timeax_core.factory_shift_worker(site_id,worker.id,starts,ends)$a8$;
 new8 constant text:=$b8$IF mem.role='worker' AND ends>clock_timestamp() THEN data_json=data_json||jsonb_build_object('provisional',true);END IF;
   IF p_action IN ('presence-create','review-request-correct') OR p_action='correct' AND leader AND entry.data->'foremanRecorded'='true'::jsonb
    THEN data_json=data_json||jsonb_build_object('foremanRecorded',true); END IF;
   IF NOT timeax_core.factory_shift_worker(site_id,worker.id,CASE WHEN p_action='presence-create'
       OR p_action='correct' AND leader AND entry.source='attendance' AND entry.data->'foremanRecorded'='true'::jsonb THEN NULL ELSE starts END,ends)$b8$;
 old9 constant text:=$a9$   ELSIF p_action='create' THEN

    INSERT INTO timeax_core.factory_timecard_shifts$a9$;
 new9 constant text:=$b9$   ELSIF p_action IN ('create','presence-create') THEN

    INSERT INTO timeax_core.factory_timecard_shifts$b9$;
 old10 constant text:=$a10$effective_mode,CASE effective_mode WHEN 'self' THEN 'needs-review' ELSE 'needs-confirmation' END$a10$;
 new10 constant text:=$b10$effective_mode,CASE WHEN p_action='presence-create' THEN 'ready' WHEN effective_mode='self' THEN 'needs-review' ELSE 'needs-confirmation' END$b10$;
 old11 constant text:=$a11$WHEN p_action='review-request-correct' AND data_json->'provisional'='true'::jsonb THEN 'needs-review'$a11$;
 new11 constant text:=$b11$WHEN p_action='review-request-correct' OR p_action='correct' AND leader AND data_json->'foremanRecorded'='true'::jsonb THEN 'ready'$b11$;
 old12 constant text:=$a12$AND s.start_at>=CASE WHEN assignment.state='revoked' AND member_grant.valid_from>assignment.starts_at
         THEN assignment.starts_at ELSE greatest(assignment.starts_at,member_grant.valid_from) END$a12$;
 new12 constant text:=$b12$AND (s.source='attendance' AND s.data->'foremanRecorded'='true'::jsonb OR
        s.start_at>=CASE WHEN assignment.state='revoked' AND member_grant.valid_from>assignment.starts_at
         THEN assignment.starts_at ELSE greatest(assignment.starts_at,member_grant.valid_from) END)$b12$;
 old13 constant text:=$a13$AND entry.start_at>=CASE WHEN assignment.state='revoked' AND member_grant.valid_from>assignment.starts_at
         THEN assignment.starts_at ELSE greatest(assignment.starts_at,member_grant.valid_from) END$a13$;
 new13 constant text:=$b13$AND (entry.source='attendance' AND entry.data->'foremanRecorded'='true'::jsonb OR
        entry.start_at>=CASE WHEN assignment.state='revoked' AND member_grant.valid_from>assignment.starts_at
         THEN assignment.starts_at ELSE greatest(assignment.starts_at,member_grant.valid_from) END)$b13$;
 old14 constant text:=$a14$OR s.end_at>statement_timestamp()$a14$;
 new14 constant text:=$b14$OR (s.end_at>statement_timestamp() AND s.data->'foremanRecorded' IS DISTINCT FROM 'true'::jsonb)$b14$;
 old15 constant text:=$a15$OR s.end_at>clock_timestamp() OR s.data->'provisional'$a15$;
 new15 constant text:=$b15$OR (s.end_at>clock_timestamp() AND s.data->'foremanRecorded' IS DISTINCT FROM 'true'::jsonb) OR s.data->'provisional'$b15$;
 old16 constant text:=$a16$AND s.end_at<=clock_timestamp() AND NOT (s.data ? 'nfcForemanProposal')$a16$;
 new16 constant text:=$b16$AND (s.end_at<=clock_timestamp() OR s.data->'foremanRecorded'='true'::jsonb) AND NOT (s.data ? 'nfcForemanProposal')$b16$;
 old17 constant text:=$a17$   IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts s WHERE s.cancelled_at IS NULL AND s.membership_id=worker.id AND s.start_at<ends AND s.end_at>starts) THEN RAISE EXCEPTION 'Overlapping internal shift' USING ERRCODE='23505';END IF;$a17$;
 new17 constant text:=$b17$   IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts s WHERE s.cancelled_at IS NULL AND s.membership_id=worker.id AND s.start_at<ends AND s.end_at>starts) THEN RAISE EXCEPTION 'Overlapping internal shift' USING ERRCODE='23505';END IF;
   IF p_action='presence-create' AND EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_open x JOIN timeax_core.nfc_calendar_cards c ON c.id=x.card_id
     WHERE c.worksite_id=site_id AND x.membership_id=worker.id)
     THEN RAISE EXCEPTION 'Open NFC shift at this site' USING ERRCODE='P0002'; END IF;$b17$;
 oldx0 constant text:=$ax0$AND (s.source='attendance' OR (s.data ? 'nfcTaps')$ax0$;
 newx0 constant text:=$bx0$AND (s.source='attendance' OR s.data->'foremanRecorded'='true'::jsonb OR (s.data ? 'nfcTaps')$bx0$;
 oldx1 constant text:=$ax1$leader AND (entry.source='attendance' OR (entry.data ? 'nfcTaps')$ax1$;
 newx1 constant text:=$bx1$leader AND (entry.source='attendance' OR entry.data->'foremanRecorded'='true'::jsonb OR (entry.data ? 'nfcTaps')$bx1$;
BEGIN
 IF current_user<>'postgres'
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_factory_timecards_owner'::regrole
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'1b673cd4d1070db4c556586476adc01fe74abb73601b0b1376c9befb6c37b0e6'
 THEN RAISE EXCEPTION 'Unreviewed attendance base';END IF;
 IF cardinality(string_to_array(def,old0))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 0'; END IF;
 def:=replace(def,old0,new0);
 IF cardinality(string_to_array(def,old1))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 1'; END IF;
 def:=replace(def,old1,new1);
 IF cardinality(string_to_array(def,old2))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 2'; END IF;
 def:=replace(def,old2,new2);
 IF cardinality(string_to_array(def,old3))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 3'; END IF;
 def:=replace(def,old3,new3);
 IF cardinality(string_to_array(def,old4))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 4'; END IF;
 def:=replace(def,old4,new4);
 IF cardinality(string_to_array(def,old5))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 5'; END IF;
 def:=replace(def,old5,new5);
 IF cardinality(string_to_array(def,old6))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 6'; END IF;
 def:=replace(def,old6,new6);
 IF cardinality(string_to_array(def,old7))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 7'; END IF;
 def:=replace(def,old7,new7);
 IF cardinality(string_to_array(def,old8))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 8'; END IF;
 def:=replace(def,old8,new8);
 IF cardinality(string_to_array(def,old9))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 9'; END IF;
 def:=replace(def,old9,new9);
 IF cardinality(string_to_array(def,old10))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 10'; END IF;
 def:=replace(def,old10,new10);
 IF cardinality(string_to_array(def,old11))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 11'; END IF;
 def:=replace(def,old11,new11);
 IF cardinality(string_to_array(def,old12))<>3 THEN RAISE EXCEPTION 'Unexpected attendance anchor 12'; END IF;
 def:=replace(def,old12,new12);
 IF cardinality(string_to_array(def,old13))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 13'; END IF;
 def:=replace(def,old13,new13);
 IF cardinality(string_to_array(def,old14))<>3 THEN RAISE EXCEPTION 'Unexpected attendance anchor 14'; END IF;
 def:=replace(def,old14,new14);
 IF cardinality(string_to_array(def,old15))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 15'; END IF;
 def:=replace(def,old15,new15);
 IF cardinality(string_to_array(def,old16))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 16'; END IF;
 def:=replace(def,old16,new16);
 IF cardinality(string_to_array(def,old17))<>2 THEN RAISE EXCEPTION 'Unexpected attendance anchor 17'; END IF;
 def:=replace(def,old17,new17);
 IF cardinality(string_to_array(def,oldx0))<>2 THEN RAISE EXCEPTION 'Unexpected confirmed attendance anchor 0'; END IF;
 def:=replace(def,oldx0,newx0);
 IF cardinality(string_to_array(def,oldx1))<>2 THEN RAISE EXCEPTION 'Unexpected confirmed attendance anchor 1'; END IF;
 def:=replace(def,oldx1,newx1);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'6720a9df655e7ffbf9754a540097337aa4fcfc5585fa1aa621cdd09b16c52a93' THEN RAISE EXCEPTION 'Unreviewed attendance function';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_factory_timecards_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'6720a9df655e7ffbf9754a540097337aa4fcfc5585fa1aa621cdd09b16c52a93' THEN RAISE EXCEPTION 'Persisted attendance fingerprint differs';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $rewrite$;
COMMIT;
