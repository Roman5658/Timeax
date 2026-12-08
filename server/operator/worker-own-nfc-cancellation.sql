-- Allow self-service cancellation of original internal manual and stationary-NFC shifts.
-- Deploy the matching application fingerprint transition before running this migration.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE FUNCTION pg_temp.timeax_worker_cancel_replace_once(definition text, anchor text, replacement text)
RETURNS text LANGUAGE plpgsql SET search_path TO 'pg_catalog','pg_temp' AS $$
BEGIN
 IF length(definition)-length(replace(definition,anchor,''))<>length(anchor)
  THEN RAISE EXCEPTION 'Unexpected worker cancellation patch anchor: %',left(anchor,80); END IF;
 RETURN replace(definition,anchor,replacement);
END
$$;
DO $patch$
DECLARE
 f regprocedure:='timeax_api.timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 actor text:=current_user;
 owner_role text;
 had_usage boolean;
 had_set boolean;
BEGIN
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'7e6c14ca062abc94385f5f6df04cec3fe40d9af997ac43334932aa9a3400f04d'
  THEN RAISE EXCEPTION 'Unexpected worker cancellation release definition'; END IF;
 SELECT pg_get_userbyid(proowner) INTO owner_role FROM pg_proc WHERE oid=f;
 IF owner_role IS DISTINCT FROM 'timeax_timecards_owner' THEN RAISE EXCEPTION 'Unexpected timecards owner'; END IF;
 d:=pg_temp.timeax_worker_cancel_replace_once(d,$before0$prior.reason<>'worker cancelled manual shift'$before0$,$after0$prior.reason NOT IN ('worker cancelled manual shift','worker cancelled own shift')$after0$);
 d:=pg_temp.timeax_worker_cancel_replace_once(d,$before1$  IF entry.local_date<>(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
   OR NOT EXISTS(SELECT 1 FROM timeax_core.timecard_revisions r
     WHERE r.shift_id=entry.id AND r.revision=1 AND r.reason='created' AND r.actor_identity=principal)
   OR NOT timeax_core.internal_worker_manual_entry(org,site_id,true)
   THEN RAISE EXCEPTION 'Own manual shift today required' USING ERRCODE='42501'; END IF;$before1$,$after1$  IF entry.revision<>1 OR entry.local_date>(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
   OR NOT EXISTS(SELECT 1 FROM timeax_core.timecard_revisions r
     WHERE r.shift_id=entry.id AND r.revision=1 AND r.actor_identity=principal
      AND (r.reason='created'
       OR r.reason='created through stationary NFC' AND r.input->>'source'='nfc-stationary-web'))
   THEN RAISE EXCEPTION 'Own uncorrected shift required' USING ERRCODE='42501'; END IF;$after1$);
 d:=pg_temp.timeax_worker_cancel_replace_once(d,$before2$IF EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=site_id AND entry.local_date BETWEEN c.date_from AND c.date_to)
   OR timeax_core.worker_shift_in_payroll(org,mem.id,entry.id)$before2$,$after2$IF EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.organization_id=org AND c.worksite_id=site_id
    AND c.date_from<=((entry.end_at-interval '1 microsecond') AT TIME ZONE 'Europe/Warsaw')::date AND c.date_to>=entry.local_date)
   OR timeax_core.worker_shift_in_payroll(org,mem.id,entry.id)$after2$);
 d:=pg_temp.timeax_worker_cancel_replace_once(d,$before3$VALUES(entry.id,entry.revision,principal,op,p_input,entry.data,'worker cancelled manual shift');$before3$,$after3$VALUES(entry.id,entry.revision,principal,op,p_input,entry.data,'worker cancelled own shift');$after3$);
 d:=pg_temp.timeax_worker_cancel_replace_once(d,$before4$      'workerCanCancel',mem.role='worker' AND s.local_date=(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
       AND timeax_core.internal_worker_manual_entry(org,s.worksite_id,false)
       AND EXISTS(SELECT 1 FROM timeax_core.timecard_revisions r WHERE r.shift_id=s.id AND r.revision=1 AND r.reason='created' AND r.actor_identity=principal)$before4$,$after4$      'workerCanCancel',mem.role='worker' AND s.membership_id=mem.id AND s.revision=1
       AND s.local_date<=(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
       AND EXISTS(SELECT 1 FROM timeax_core.timecard_revisions r
        WHERE r.shift_id=s.id AND r.revision=1 AND r.actor_identity=principal
         AND (r.reason='created'
          OR r.reason='created through stationary NFC' AND r.input->>'source'='nfc-stationary-web'))$after4$);
 d:=pg_temp.timeax_worker_cancel_replace_once(d,$before5$       AND NOT EXISTS(SELECT 1 FROM timeax_core.internal_timecards c
        WHERE c.worksite_id=s.worksite_id AND s.local_date BETWEEN c.date_from AND c.date_to)
       AND NOT timeax_core.worker_shift_in_payroll(org,mem.id,s.id)$before5$,$after5$       AND NOT EXISTS(SELECT 1 FROM timeax_core.internal_timecards c
        WHERE c.organization_id=org AND c.worksite_id=s.worksite_id
         AND c.date_from<=((s.end_at-interval '1 microsecond') AT TIME ZONE 'Europe/Warsaw')::date AND c.date_to>=s.local_date)
       AND NOT timeax_core.worker_shift_in_payroll(org,mem.id,s.id)$after5$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'ad9456326db2c17bd7cb04af08741dda791342c27c9a2355ad9064d4c19cceea'
  THEN RAISE EXCEPTION 'Worker cancellation candidate fingerprint mismatch'; END IF;
 had_usage:=pg_has_role(actor,owner_role,'USAGE');
 had_set:=pg_has_role(actor,owner_role,'SET');
 IF NOT had_usage THEN EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE',owner_role,actor); END IF;
 EXECUTE d;
 IF NOT had_usage THEN EXECUTE format('GRANT %I TO %I WITH INHERIT FALSE, SET %s',owner_role,actor,CASE WHEN had_set THEN 'TRUE' ELSE 'FALSE' END); END IF;
 IF encode(sha256(convert_to(pg_get_functiondef(f),'UTF8')),'hex')<>'ad9456326db2c17bd7cb04af08741dda791342c27c9a2355ad9064d4c19cceea'
  THEN RAISE EXCEPTION 'Worker cancellation installed fingerprint mismatch'; END IF;
END
$patch$;
COMMIT;
