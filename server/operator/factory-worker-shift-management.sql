-- Preserve the audited original connected factory shift while cancelling it.
-- Deploy the runtime with the exact two-version fingerprint transition first.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='40s';

ALTER TABLE timeax_core.factory_timecard_shifts ADD COLUMN cancelled_at timestamptz;
CREATE UNIQUE INDEX factory_timecard_shifts_active_member_span
 ON timeax_core.factory_timecard_shifts(membership_id,start_at,end_at) WHERE cancelled_at IS NULL;
ALTER TABLE timeax_core.factory_timecard_shifts
 DROP CONSTRAINT factory_timecard_shifts_membership_id_start_at_end_at_key;

-- Both existing overlap readers are private RLS lanes. Exclude inactive rows
-- without changing the existing pinned internal-timecards or NFC functions.
CREATE POLICY factory_timecard_active_overlap ON timeax_core.factory_timecard_shifts AS RESTRICTIVE
 FOR SELECT
 TO timeax_nfc_calendar_owner,timeax_timecards_owner USING (cancelled_at IS NULL);

CREATE FUNCTION timeax_core.factory_manual_shift_in_payroll(p_org uuid,p_member uuid,p_shift uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $guard$
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_factory_timecards_login' THEN
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';END IF;
 RETURN EXISTS(SELECT 1 FROM timeax_core.payroll_sources p WHERE p.member_id=p_member AND p.agency_id=p_org
  AND p.payload->'rows' @> jsonb_build_array(jsonb_build_object('id',p_shift)));
END
$guard$;
REVOKE ALL ON FUNCTION timeax_core.factory_manual_shift_in_payroll(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login;
GRANT EXECUTE ON FUNCTION timeax_core.factory_manual_shift_in_payroll(uuid,uuid,uuid) TO timeax_factory_timecards_owner;

CREATE OR REPLACE FUNCTION pg_temp.factory_worker_replace_once(definition text, anchor text, replacement text)
RETURNS text LANGUAGE plpgsql SET search_path TO 'pg_catalog','pg_temp' AS $replace$
BEGIN
 IF length(definition)-length(replace(definition,anchor,''))<>length(anchor)
  THEN RAISE EXCEPTION 'Unexpected factory worker patch anchor: %',left(anchor,80);END IF;
 RETURN replace(definition,anchor,replacement);
END
$replace$;

DO $migration$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_timecards_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951'
  THEN RAISE EXCEPTION 'Unexpected factory timecards procedure; re-review before installing';END IF;
 def:=pg_temp.factory_worker_replace_once(def,$from0$    'needsConfirmationAt',CASE WHEN$from0$,$to0$    'workerCanCancel',mem.role='worker' AND mem.id=s.membership_id AND org=s.agency_id
       AND s.source='self' AND s.state='needs-review' AND NOT (s.data ? 'nfcTaps')
       AND timeax_core.factory_shift_worker(s.worksite_id,s.membership_id)
       AND EXISTS(SELECT 1 FROM timeax_core.factory_timecard_events e
        WHERE e.worksite_id=s.worksite_id AND e.shift_id=s.id AND e.action='create'
          AND e.actor_identity=principal AND e.input->>'source' IS DISTINCT FROM 'nfc-stationary-web')
       AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)
       AND NOT timeax_core.factory_manual_shift_in_payroll(s.agency_id,s.membership_id,s.id),
    'needsConfirmationAt',CASE WHEN$to0$);
 def:=pg_temp.factory_worker_replace_once(def,$from1$      WHERE s.agency_id=org$from1$,$to1$      WHERE s.cancelled_at IS NULL AND s.agency_id=org$to1$);
 def:=pg_temp.factory_worker_replace_once(def,$from2$   FROM timeax_core.factory_timecard_shifts s WHERE EXISTS$from2$,$to2$   FROM timeax_core.factory_timecard_shifts s WHERE s.cancelled_at IS NULL AND EXISTS$to2$);
 def:=pg_temp.factory_worker_replace_once(def,$from3$    WHERE s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday
    AND timeax_core.leader_team_has_worker$from3$,$to3$    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday
    AND timeax_core.leader_team_has_worker$to3$);
 def:=pg_temp.factory_worker_replace_once(def,$from4$    WHERE s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday AND s.state='ready'$from4$,$to4$    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday AND s.state='ready'$to4$);
 def:=pg_temp.factory_worker_replace_once(def,$from5$  IF p_action NOT IN ('create','correct','review','confirm','dispute')$from5$,$to5$  IF p_action NOT IN ('create','correct','review','confirm','dispute','worker-cancel')$to5$);
 def:=pg_temp.factory_worker_replace_once(def,$from6$   IF NOT FOUND THEN RAISE EXCEPTION 'Shift unavailable'$from6$,$to6$   IF NOT FOUND OR entry.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Shift unavailable'$to6$);
 def:=pg_temp.factory_worker_replace_once(def,$from7$  IF p_action IN ('create','correct') THEN$from7$,$to7$  IF p_input ? 'allowProvisional' AND NOT (
    p_action='correct' AND mem.role='worker' AND mem.id=worker.id AND entry.agency_id=org
      AND entry.source='self' AND entry.state='needs-review' AND NOT (entry.data ? 'nfcTaps')
      AND entry.data->'provisional' IS NOT DISTINCT FROM 'true'::jsonb AND p_input->'allowProvisional' IS NOT DISTINCT FROM 'true'::jsonb
  ) THEN RAISE EXCEPTION 'Provisional correction unavailable' USING ERRCODE='42501';END IF;

  IF p_action='worker-cancel' THEN
   IF mem.role<>'worker' OR mem.id<>worker.id OR entry.agency_id<>org OR entry.source<>'self'
     OR entry.state<>'needs-review' OR entry.data ? 'nfcTaps'
     OR NOT EXISTS(SELECT 1 FROM timeax_core.factory_timecard_events e
       WHERE e.worksite_id=site_id AND e.shift_id=entry.id AND e.action='create'
         AND e.actor_identity=principal AND e.input->>'source' IS DISTINCT FROM 'nfc-stationary-web')
    THEN RAISE EXCEPTION 'Own unreviewed manual shift required' USING ERRCODE='42501';END IF;
   IF NOT (p_input ?& ARRAY['id','organizationId','worksiteId','operationId','revision','confirmed'])
     OR (p_input-ARRAY['id','organizationId','worksiteId','operationId','revision','confirmed'])<>'{}'::jsonb
     OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
     OR jsonb_typeof(p_input->'revision') IS DISTINCT FROM 'number'
     OR p_input->>'revision' !~ '^[1-9][0-9]{0,8}$'
    THEN RAISE EXCEPTION 'Shift cancellation confirmation required' USING ERRCODE='22023';END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||worker.id,0));
   IF timeax_core.factory_manual_shift_in_payroll(org,worker.id,entry.id)
    THEN RAISE EXCEPTION 'Shift used for payroll' USING ERRCODE='P0001';END IF;
   UPDATE timeax_core.factory_timecard_shifts SET cancelled_at=clock_timestamp(),revision=revision+1
    WHERE id=entry.id RETURNING * INTO entry;
  ELSIF p_action IN ('create','correct') THEN$to7$);
 def:=pg_temp.factory_worker_replace_once(def,$from8$   data_json=data_json-'provisional';$from8$,$to8$   IF p_action='correct' AND mem.role='worker' AND ends>clock_timestamp()
     AND p_input->'allowProvisional' IS DISTINCT FROM 'true'::jsonb
    THEN RAISE EXCEPTION 'Provisional correction requires opt-in' USING ERRCODE='22023';END IF;
   data_json=data_json-'provisional';$to8$);
 def:=pg_temp.factory_worker_replace_once(def,$from9$FROM timeax_core.factory_timecard_shifts s WHERE s.membership_id=worker.id AND s.id$from9$,$to9$FROM timeax_core.factory_timecard_shifts s WHERE s.cancelled_at IS NULL AND s.membership_id=worker.id AND s.id$to9$);
 def:=pg_temp.factory_worker_replace_once(def,$from10$  after_json=to_jsonb(entry);result=jsonb_build_object('id',entry.id,'revision',entry.revision,'state',entry.state);$from10$,$to10$  after_json=to_jsonb(entry);
  result=CASE WHEN p_action='worker-cancel' THEN jsonb_build_object('id',entry.id,'revision',entry.revision,'cancelled',true)
    ELSE jsonb_build_object('id',entry.id,'revision',entry.revision,'state',entry.state,'tentative',COALESCE(entry.data->'provisional'='true'::jsonb,false)) END;$to10$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex') <> '70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235'
  THEN RAISE EXCEPTION 'Unexpected connected factory worker timecards fingerprint';END IF;
 SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
   EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
   borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex') <> '70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235'
  THEN RAISE EXCEPTION 'Unexpected persisted connected factory worker timecards fingerprint';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $migration$;
COMMIT;
