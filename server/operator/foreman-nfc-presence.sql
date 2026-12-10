-- Opt-in NFC attendance confirmation per foreman/site. Existing shifts and saved cards remain unchanged.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='45s';
CREATE TABLE timeax_core.foreman_nfc_presence(
 worksite_id uuid NOT NULL REFERENCES timeax_core.worksites(id) ON DELETE CASCADE,
 leader_membership_id uuid NOT NULL REFERENCES timeax_core.memberships(id) ON DELETE CASCADE,
 PRIMARY KEY (worksite_id,leader_membership_id)
);
ALTER TABLE timeax_core.foreman_nfc_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.foreman_nfc_presence FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_nfc_calendar_login;
GRANT SELECT,INSERT,DELETE ON timeax_core.foreman_nfc_presence TO timeax_factory_timecards_owner;
GRANT SELECT ON timeax_core.foreman_nfc_presence TO timeax_nfc_calendar_owner;
CREATE POLICY foreman_presence_rpc ON timeax_core.foreman_nfc_presence TO timeax_factory_timecards_owner USING (true) WITH CHECK(true);
CREATE POLICY foreman_presence_nfc_read ON timeax_core.foreman_nfc_presence FOR SELECT TO timeax_nfc_calendar_owner USING (true);
-- The team lookup belongs to its own private role. Lease only that owner
-- long enough to make this one exact grant; restore the prior membership.
DO $team_acl$
DECLARE
 target constant regprocedure:='timeax_core.leader_team_for_worker(uuid,uuid)'::regprocedure;
 prior record;
BEGIN
 IF has_function_privilege(current_user,target,'EXECUTE WITH GRANT OPTION') THEN
  EXECUTE 'GRANT EXECUTE ON FUNCTION timeax_core.leader_team_for_worker(uuid,uuid) TO timeax_nfc_calendar_owner';
 ELSE
  IF current_user<>'postgres' OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_factory_setup_owner'::regrole
   THEN RAISE EXCEPTION 'Unreviewed owner of team look-up'; END IF;
  SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
   ON a.roleid='timeax_factory_setup_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
  EXECUTE 'GRANT timeax_factory_setup_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  EXECUTE 'GRANT EXECUTE ON FUNCTION timeax_core.leader_team_for_worker(uuid,uuid) TO timeax_nfc_calendar_owner';
  IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_factory_setup_owner FROM postgres GRANTED BY postgres';
  ELSE EXECUTE format('GRANT timeax_factory_setup_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
 IF NOT has_function_privilege('timeax_nfc_calendar_owner',target,'EXECUTE') THEN RAISE EXCEPTION 'NFC team look-up grant unavailable'; END IF;
END $team_acl$;

CREATE INDEX factory_presence_worker_notices ON timeax_core.factory_timecard_events
 ((after_record->>'membership_id'),(after_record->>'agency_id'),created_at DESC)
 WHERE action IN ('presence-cancel','presence-restore','presence-correct');

CREATE FUNCTION timeax_core.capture_factory_presence_push() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $push$
BEGIN
 IF NEW.action IN ('presence-cancel','presence-restore','presence-correct') THEN
   BEGIN
    IF to_regprocedure('timeax_push.enqueue_notification(uuid)') IS NOT NULL THEN
     PERFORM timeax_push.enqueue_notification((NEW.after_record->>'membership_id')::uuid);
    ELSE PERFORM timeax_push.enqueue((NEW.after_record->>'membership_id')::uuid);
    END IF;
   EXCEPTION WHEN OTHERS THEN
    RAISE LOG 'Timeax presence push unavailable (SQLSTATE %)',SQLSTATE;
   END;
 END IF;
 RETURN NEW;
END
$push$;
REVOKE ALL ON FUNCTION timeax_core.capture_factory_presence_push() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER factory_presence_push AFTER INSERT ON timeax_core.factory_timecard_events
 FOR EACH ROW WHEN (NEW.action IN ('presence-cancel','presence-restore','presence-correct'))
 EXECUTE FUNCTION timeax_core.capture_factory_presence_push();
DO $rewrite$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_timecards_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4'
 THEN RAISE EXCEPTION 'Unreviewed attendance base function';END IF;
 IF length(def)-length(replace(def,$a0$ELSE COALESCE(lm.revision,m.revision,0) END))$a0$,''))<>length($a0$ELSE COALESCE(lm.revision,m.revision,0) END))$a0$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 0';END IF;
 def:=replace(def,$a0$ELSE COALESCE(lm.revision,m.revision,0) END))$a0$,$b0$ELSE COALESCE(lm.revision,m.revision,0) END,'nfcPresenceRequired',CASE WHEN mem.role='team_leader' THEN EXISTS(SELECT 1 FROM timeax_core.foreman_nfc_presence p WHERE p.worksite_id=w.id AND p.leader_membership_id=mem.id) ELSE NULL END))$b0$);
 IF length(def)-length(replace(def,$a1$'state',s.state,'sent',false,'tentative',COALESCE$a1$,''))<>length($a1$'state',s.state,'sent',false,'tentative',COALESCE$a1$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 1';END IF;
 def:=replace(def,$a1$'state',s.state,'sent',false,'tentative',COALESCE$a1$,$b1$'state',s.state,'sent',false,'tentative',COALESCE(s.data->>'nfcPresence'='pending',false) OR COALESCE$b1$);
 IF length(def)-length(replace(def,$a2$  'shifts',CASE$a2$,''))<>length($a2$  'shifts',CASE$a2$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 2';END IF;
 def:=replace(def,$a2$  'shifts',CASE$a2$,$b2$  'presenceNotices',CASE WHEN mem.role='worker' THEN COALESCE((SELECT jsonb_agg(notice) FROM (
    SELECT jsonb_build_object('id',e.id,'day',e.after_record->'data'->>'localDate','action',e.action,'at',e.created_at) notice
    FROM timeax_core.factory_timecard_events e
    WHERE e.action IN ('presence-cancel','presence-restore','presence-correct')
     AND e.after_record->>'membership_id'=mem.id::text AND e.after_record->>'agency_id'=org::text
     AND e.created_at>=statement_timestamp()-interval '30 days'
    ORDER BY e.created_at DESC LIMIT 50) rows),'[]'::jsonb) ELSE '[]'::jsonb END,
  'cancelledPresence',CASE WHEN mem.role='team_leader' THEN COALESCE((SELECT jsonb_agg(to_jsonb(s) || jsonb_build_object('sent',false)) FROM (
    SELECT x.* FROM timeax_core.factory_timecard_shifts x
    WHERE x.cancelled_at IS NOT NULL AND x.data->>'nfcPresence'='cancelled'
      AND x.local_date>=(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date-62
      AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) a WHERE a.worksite_id=x.worksite_id)
      AND timeax_core.leader_team_has_worker(mem.id,x.membership_id,x.worksite_id)
      AND timeax_core.factory_shift_worker(x.worksite_id,x.membership_id)
    ORDER BY x.cancelled_at DESC LIMIT 250) s),'[]'::jsonb) ELSE '[]'::jsonb END,
  'shifts',CASE$b2$);
 IF length(def)-length(replace(def,$a3$IF p_action='set-mode' THEN$a3$,''))<>length($a3$IF p_action='set-mode' THEN$a3$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 3';END IF;
 def:=replace(def,$a3$IF p_action='set-mode' THEN$a3$,$b3$IF p_action='set-nfc-presence' THEN
   IF NOT leader THEN RAISE EXCEPTION 'Assigned leader required' USING ERRCODE='42501';END IF;
   IF jsonb_typeof(p_input->'enabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid presence setting' USING ERRCODE='22023';END IF;
   IF p_input->'enabled'='true'::jsonb THEN
    INSERT INTO timeax_core.foreman_nfc_presence(worksite_id,leader_membership_id) VALUES(site_id,mem.id) ON CONFLICT DO NOTHING;
   ELSE DELETE FROM timeax_core.foreman_nfc_presence WHERE worksite_id=site_id AND leader_membership_id=mem.id;
   END IF;
   result=jsonb_build_object('enabled',p_input->'enabled');
  ELSIF p_action='set-mode' THEN$b3$);
 IF length(def)-length(replace(def,$a4$'worker-cancel','worker-request-review') THEN$a4$,''))<>length($a4$'worker-cancel','worker-request-review') THEN$a4$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 4';END IF;
 def:=replace(def,$a4$'worker-cancel','worker-request-review') THEN$a4$,$b4$'worker-cancel','worker-request-review','presence-confirm','presence-cancel','presence-restore','presence-correct') THEN$b4$);
 IF length(def)-length(replace(def,$a5$IF NOT FOUND OR entry.cancelled_at IS NOT NULL THEN$a5$,''))<>length($a5$IF NOT FOUND OR entry.cancelled_at IS NOT NULL THEN$a5$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 5';END IF;
 def:=replace(def,$a5$IF NOT FOUND OR entry.cancelled_at IS NOT NULL THEN$a5$,$b5$IF NOT FOUND OR (entry.cancelled_at IS NOT NULL AND p_action<>'presence-restore') THEN$b5$);
 IF length(def)-length(replace(def,$a6$IF p_action='worker-request-review' THEN$a6$,''))<>length($a6$IF p_action='worker-request-review' THEN$a6$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 6';END IF;
 def:=replace(def,$a6$IF p_action='worker-request-review' THEN$a6$,$b6$IF p_action IN ('presence-confirm','presence-cancel','presence-restore','presence-correct') THEN
   IF NOT leader OR NOT (entry.data ? 'nfcTaps') OR entry.end_at>clock_timestamp()
      OR (p_action='presence-restore' AND (entry.cancelled_at IS NULL OR entry.data->>'nfcPresence' IS DISTINCT FROM 'cancelled'))
      OR (p_action='presence-confirm' AND entry.data->>'nfcPresence' IS DISTINCT FROM 'pending')
      OR (p_action IN ('presence-cancel','presence-correct') AND NOT (COALESCE(entry.data->>'nfcPresence','')='pending' OR COALESCE(entry.data->>'nfcPresence','')='confirmed' AND entry.state='ready'))
    THEN RAISE EXCEPTION 'Presence action unavailable' USING ERRCODE='42501';END IF;
   IF p_action<>'presence-confirm' AND (jsonb_typeof(p_input->'reason') IS DISTINCT FROM 'string' OR length(btrim(p_input->>'reason')) NOT BETWEEN 2 AND 500 OR (p_input->>'reason')~'[[:cntrl:]]')
    THEN RAISE EXCEPTION 'Presence reason required' USING ERRCODE='22023';END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||worker.id,0));
   IF timeax_core.factory_manual_shift_in_payroll(entry.agency_id,worker.id,entry.id)
      THEN RAISE EXCEPTION 'Shift used for payroll' USING ERRCODE='P0001';END IF;
   IF p_action='presence-restore' THEN
    IF NOT timeax_core.factory_shift_worker(site_id,worker.id,entry.start_at,entry.end_at)
     THEN RAISE EXCEPTION 'Shift outside assignment' USING ERRCODE='42501'; END IF;
    IF EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s WHERE s.cancelled_at IS NULL AND s.membership_id=worker.id AND s.id<>entry.id AND s.start_at<entry.end_at AND s.end_at>entry.start_at)
      OR EXISTS(SELECT 1 FROM timeax_core.timecard_shifts s WHERE s.cancelled_at IS NULL AND s.membership_id=worker.id AND s.start_at<entry.end_at AND s.end_at>entry.start_at)
     THEN RAISE EXCEPTION 'Overlapping shift' USING ERRCODE='23505';END IF;
   END IF;
   IF p_action<>'presence-correct' THEN
    UPDATE timeax_core.factory_timecard_shifts SET
     data=jsonb_set(data,'{nfcPresence}',to_jsonb(CASE WHEN p_action='presence-cancel' THEN 'cancelled'::text ELSE 'confirmed'::text END)),
     cancelled_at=CASE WHEN p_action='presence-cancel' THEN clock_timestamp() ELSE NULL END,
     state=CASE WHEN p_action='presence-cancel' THEN 'needs-review' ELSE 'ready' END,revision=revision+1
     WHERE id=entry.id RETURNING * INTO entry;
    result=jsonb_build_object('id',entry.id,'revision',entry.revision,'state',entry.state,'cancelled',entry.cancelled_at IS NOT NULL);
    INSERT INTO timeax_core.factory_timecard_events(worksite_id,shift_id,actor_identity,operation_id,action,input,result,before_record,after_record)
      VALUES(site_id,entry.id,principal,op,p_action,p_input,result,before_json,to_jsonb(entry));
    RETURN result;
   END IF;
  END IF;
  IF entry.data->>'nfcPresence'='pending' AND p_action IN ('review','correct','confirm','dispute','worker-request-review')
   THEN RAISE EXCEPTION 'Use attendance list' USING ERRCODE='42501';END IF;
  IF p_action='worker-request-review' THEN$b6$);
 IF length(def)-length(replace(def,$a7$ELSIF p_action IN ('create','correct') THEN$a7$,''))<>length($a7$ELSIF p_action IN ('create','correct') THEN$a7$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 7';END IF;
 def:=replace(def,$a7$ELSIF p_action IN ('create','correct') THEN$a7$,$b7$ELSIF p_action IN ('create','correct','presence-correct') THEN$b7$);
 IF length(def)-length(replace(def,$a8$IF p_action='correct' AND ((p_input$a8$,''))<>length($a8$IF p_action='correct' AND ((p_input$a8$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 8';END IF;
 def:=replace(def,$a8$IF p_action='correct' AND ((p_input$a8$,$b8$IF p_action IN ('correct','presence-correct') AND ((p_input$b8$);
 IF length(def)-length(replace(def,$a9$IF p_action='correct' AND entry.data ? 'nfcTaps' THEN$a9$,''))<>length($a9$IF p_action='correct' AND entry.data ? 'nfcTaps' THEN$a9$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 9';END IF;
 def:=replace(def,$a9$IF p_action='correct' AND entry.data ? 'nfcTaps' THEN$a9$,$b9$IF p_action IN ('correct','presence-correct') AND entry.data ? 'nfcTaps' THEN$b9$);
 IF length(def)-length(replace(def,$a10$IF entry.data ? 'nfcPlanProposal' THEN$a10$,''))<>length($a10$IF entry.data ? 'nfcPlanProposal' THEN$a10$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 10';END IF;
 def:=replace(def,$a10$IF entry.data ? 'nfcPlanProposal' THEN$a10$,$b10$IF entry.data ? 'nfcPresence' THEN data_json=data_json||jsonb_build_object('nfcPresence',CASE WHEN p_action='presence-correct' THEN to_jsonb('confirmed'::text) ELSE entry.data->'nfcPresence' END);END IF;
     IF p_action='presence-correct' AND (day<>entry.local_date OR ends>clock_timestamp()) THEN RAISE EXCEPTION 'Invalid presence interval' USING ERRCODE='22023'; END IF;
     IF entry.data ? 'nfcPlanProposal' THEN$b10$);
 IF length(def)-length(replace(def,$a11$CASE WHEN leader THEN 'needs-confirmation' ELSE 'needs-review' END WHERE id=entry.id$a11$,''))<>length($a11$CASE WHEN leader THEN 'needs-confirmation' ELSE 'needs-review' END WHERE id=entry.id$a11$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 11';END IF;
 def:=replace(def,$a11$CASE WHEN leader THEN 'needs-confirmation' ELSE 'needs-review' END WHERE id=entry.id$a11$,$b11$CASE WHEN p_action='presence-correct' THEN 'ready' WHEN leader THEN 'needs-confirmation' ELSE 'needs-review' END WHERE id=entry.id$b11$);
 IF length(def)-length(replace(def,$a12$AND s.end_at<=statement_timestamp() AND s.data->'provisional'$a12$,''))<>length($a12$AND s.end_at<=statement_timestamp() AND s.data->'provisional'$a12$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 12';END IF;
 def:=replace(def,$a12$AND s.end_at<=statement_timestamp() AND s.data->'provisional'$a12$,$b12$AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending'
       AND s.end_at<=statement_timestamp() AND s.data->'provisional'$b12$);
 IF length(def)-length(replace(def,$a13$'leaderCanCorrect',mem.role='team_leader' AND NOT timeax_core.factory_receipt_locks_shift$a13$,''))<>length($a13$'leaderCanCorrect',mem.role='team_leader' AND NOT timeax_core.factory_receipt_locks_shift$a13$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 13';END IF;
 def:=replace(def,$a13$'leaderCanCorrect',mem.role='team_leader' AND NOT timeax_core.factory_receipt_locks_shift$a13$,$b13$'leaderCanCorrect',mem.role='team_leader' AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending' AND NOT timeax_core.factory_receipt_locks_shift$b13$);
 IF length(def)-length(replace(def,$dateA$CASE WHEN mem.role='worker' THEN g.valid_from ELSE NULL END,'validUntil',CASE WHEN mem.role='worker' THEN g.valid_until ELSE NULL END$dateA$,''))<>length($dateA$CASE WHEN mem.role='worker' THEN g.valid_from ELSE NULL END,'validUntil',CASE WHEN mem.role='worker' THEN g.valid_until ELSE NULL END$dateA$) THEN RAISE EXCEPTION 'Unexpected attendance date scope';END IF;
 def:=replace(def,$dateA$CASE WHEN mem.role='worker' THEN g.valid_from ELSE NULL END,'validUntil',CASE WHEN mem.role='worker' THEN g.valid_until ELSE NULL END$dateA$,$dateB$CASE WHEN mem.role IN ('worker','team_leader') THEN g.valid_from ELSE NULL END,'validUntil',CASE WHEN mem.role IN ('worker','team_leader') THEN g.valid_until ELSE NULL END$dateB$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353' THEN RAISE EXCEPTION 'Unreviewed attendance result';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_factory_timecards_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353' THEN RAISE EXCEPTION 'Persisted attendance fingerprint differs';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $rewrite$;

DO $rewrite$
DECLARE
 target constant regprocedure:='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_nfc_calendar_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'474bf30eb37297509ad9e9bb2667708880ddfcb25391bc24f90c6634e05128f4'
 THEN RAISE EXCEPTION 'Unreviewed attendance base function';END IF;
 IF length(def)-length(replace(def,$a0$nfc_shift_state:=CASE WHEN nfc_taps IS NOT NULL THEN 'ready' ELSE 'needs-review' END;$a0$,''))<>length($a0$nfc_shift_state:=CASE WHEN nfc_taps IS NOT NULL THEN 'ready' ELSE 'needs-review' END;$a0$) THEN RAISE EXCEPTION 'Unexpected attendance anchor 0';END IF;
 def:=replace(def,$a0$nfc_shift_state:=CASE WHEN nfc_taps IS NOT NULL THEN 'ready' ELSE 'needs-review' END;$a0$,$b0$IF nfc_taps IS NOT NULL AND EXISTS(
    SELECT 1 FROM timeax_core.foreman_nfc_presence p WHERE p.worksite_id=card.worksite_id
      AND p.leader_membership_id=timeax_core.leader_team_for_worker(member_id,card.worksite_id)
  ) THEN payload:=payload||jsonb_build_object('nfcPresence','pending'); END IF;
  nfc_shift_state:=CASE WHEN nfc_taps IS NOT NULL AND payload->>'nfcPresence' IS DISTINCT FROM 'pending' THEN 'ready' ELSE 'needs-review' END;$b0$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'c8b07c236f6863c07b7baddae7a20ed41ce558c6852eaa45791db5b37f0d4f71' THEN RAISE EXCEPTION 'Unreviewed attendance result';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_nfc_calendar_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_nfc_calendar_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_nfc_calendar_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'c8b07c236f6863c07b7baddae7a20ed41ce558c6852eaa45791db5b37f0d4f71' THEN RAISE EXCEPTION 'Persisted attendance fingerprint differs';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_nfc_calendar_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_nfc_calendar_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $rewrite$;

COMMIT;
