-- Internal manual shift cancellation. Operator-only; do not run on production before
-- verifying with synthetic data in an isolated copy and coordinating both RPC pins.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '40s';

ALTER TABLE timeax_core.timecard_shifts ADD COLUMN cancelled_at timestamptz;
CREATE UNIQUE INDEX timecard_shifts_active_membership_start_end_idx
 ON timeax_core.timecard_shifts (membership_id,start_at,end_at) WHERE cancelled_at IS NULL;
ALTER TABLE timeax_core.timecard_shifts DROP CONSTRAINT timecard_shifts_membership_id_start_at_end_at_key;

CREATE FUNCTION pg_temp.timeax_replace_once(definition text, anchor text, replacement text)
RETURNS text LANGUAGE plpgsql SET search_path TO 'pg_catalog','pg_temp' AS $$
BEGIN
 IF length(definition)-length(replace(definition,anchor,''))<>length(anchor)
  THEN RAISE EXCEPTION 'Unexpected cancellation patch anchor: %',left(anchor,80); END IF;
 RETURN replace(definition,anchor,replacement);
END
$$;

DO $patch$
DECLARE
 f regprocedure:='timeax_api.timecards(text,text,text,jsonb)'::regprocedure;
 g regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 e text:=pg_get_functiondef(g);
 c text;
 owner_role text;
 actor text:=current_user;
 had_usage boolean;
 had_set boolean;
BEGIN
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'d53eea7c5e48b9b1e02c9b261061a810b041dd106773a6fa4afea47274718981'
  OR encode(sha256(convert_to(e,'UTF8')),'hex')<>'7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e'
  THEN RAISE EXCEPTION 'Unexpected timecards definitions; review both cancellation patches'; END IF;

 d:=pg_temp.timeax_replace_once(d,$a$ IF p_action='context' THEN$a$,$b$ IF p_action='worker-cancel' THEN
  IF mem.role<>'worker' THEN RAISE EXCEPTION 'Worker only' USING ERRCODE='42501'; END IF;
  IF NOT (p_input ?& ARRAY['id','organizationId','worksiteId','operationId','revision','confirmed'])
   OR (p_input-ARRAY['id','organizationId','worksiteId','operationId','revision','confirmed'])<>'{}'::jsonb
   OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
   OR jsonb_typeof(p_input->'revision') IS DISTINCT FROM 'number'
   OR p_input->>'revision' !~ '^[1-9][0-9]{0,8}$'
   THEN RAISE EXCEPTION 'Shift cancellation confirmation required' USING ERRCODE='22023'; END IF;
  site_id:=(p_input->>'worksiteId')::uuid;
  op:=(p_input->>'operationId')::uuid;
  SELECT w.* INTO site FROM timeax_core.worksites w WHERE w.id=site_id AND w.owner_organization_id=org AND w.active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Internal site required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||site_id,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||mem.id,0));
  SELECT s.* INTO entry FROM timeax_core.timecard_shifts s WHERE s.id=(p_input->>'id')::uuid
   AND s.organization_id=org AND s.membership_id=mem.id AND s.worksite_id=site_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own shift required' USING ERRCODE='42501'; END IF;
  SELECT r.* INTO prior FROM timeax_core.timecard_revisions r WHERE r.actor_identity=principal AND r.operation_id=op;
  IF FOUND THEN
   IF prior.input IS DISTINCT FROM p_input OR prior.shift_id<>entry.id OR prior.reason<>'worker cancelled manual shift'
    THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='23505'; END IF;
   RETURN jsonb_build_object('id',entry.id,'revision',prior.revision,'cancelled',true);
  END IF;
  IF entry.cancelled_at IS NOT NULL OR entry.revision<>(p_input->>'revision')::int THEN
   RAISE EXCEPTION 'Revision conflict' USING ERRCODE='23505';
  END IF;
  IF entry.local_date<>(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
   OR NOT EXISTS(SELECT 1 FROM timeax_core.timecard_revisions r
     WHERE r.shift_id=entry.id AND r.revision=1 AND r.reason='created' AND r.actor_identity=principal)
   OR NOT timeax_core.internal_worker_manual_entry(org,site_id,true)
   THEN RAISE EXCEPTION 'Own manual shift today required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=org AND g.worksite_id=site_id
   AND g.membership_id=mem.id AND g.state='active' AND g.valid_from<=clock_timestamp()
   AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp() AND entry.end_at<=g.valid_until) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active assignment required' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=site_id AND entry.local_date BETWEEN c.date_from AND c.date_to)
   OR timeax_core.worker_shift_in_payroll(org,mem.id,entry.id)
   THEN RAISE EXCEPTION 'Period already closed' USING ERRCODE='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q WHERE q.agency_id=org AND q.worker_id=mem.id
   AND (q.state='pending' AND q.input->>'id'=entry.id::text OR q.state='approved' AND q.shift_id=entry.id))
   THEN RAISE EXCEPTION 'Shift review requires the agency' USING ERRCODE='23505'; END IF;
  UPDATE timeax_core.timecard_shifts SET cancelled_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1
   WHERE id=entry.id RETURNING * INTO entry;
  INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason)
   VALUES(entry.id,entry.revision,principal,op,p_input,entry.data,'worker cancelled manual shift');
  RETURN jsonb_build_object('id',entry.id,'revision',entry.revision,'cancelled',true);
 END IF;

 IF p_action='context' THEN$b$);
 d:=pg_temp.timeax_replace_once(d,$a$'data',s.data,

      'state'$a$,$b$'data',s.data,
      'workerCanCancel',mem.role='worker' AND s.local_date=(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
       AND timeax_core.internal_worker_manual_entry(org,s.worksite_id,false)
       AND EXISTS(SELECT 1 FROM timeax_core.timecard_revisions r WHERE r.shift_id=s.id AND r.revision=1 AND r.reason='created' AND r.actor_identity=principal)
       AND EXISTS(SELECT 1 FROM timeax_core.worksites ws WHERE ws.id=s.worksite_id AND ws.owner_organization_id=org AND ws.active)
       AND EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=org AND g.worksite_id=s.worksite_id
        AND g.membership_id=mem.id AND g.state='active' AND g.valid_from<=clock_timestamp()
        AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp() AND s.end_at<=g.valid_until))
       AND NOT EXISTS(SELECT 1 FROM timeax_core.internal_timecards c
        WHERE c.worksite_id=s.worksite_id AND s.local_date BETWEEN c.date_from AND c.date_to)
       AND NOT timeax_core.worker_shift_in_payroll(org,mem.id,s.id)
       AND NOT EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q WHERE q.agency_id=org AND q.worker_id=mem.id
        AND (q.state='pending' AND q.input->>'id'=s.id::text OR q.state='approved' AND q.shift_id=s.id)),
      'state'$b$);
 d:=pg_temp.timeax_replace_once(d,$a$FROM timeax_core.timecard_shifts s JOIN timeax_core.worksites w ON w.id=s.worksite_id WHERE s.organization_id=org$a$,$b$FROM timeax_core.timecard_shifts s JOIN timeax_core.worksites w ON w.id=s.worksite_id WHERE s.cancelled_at IS NULL AND s.organization_id=org$b$);
 d:=pg_temp.timeax_replace_once(d,$a$FROM timeax_core.timecard_shifts s WHERE s.membership_id=mem.id AND s.start_at<ends$a$,$b$FROM timeax_core.timecard_shifts s WHERE s.cancelled_at IS NULL AND s.membership_id=mem.id AND s.start_at<ends$b$);
 d:=pg_temp.timeax_replace_once(d,$a$FROM timeax_core.timecard_shifts s WHERE s.membership_id=mem.id AND (entry.id IS NULL$a$,$b$FROM timeax_core.timecard_shifts s WHERE s.cancelled_at IS NULL AND s.membership_id=mem.id AND (entry.id IS NULL$b$);
 d:=pg_temp.timeax_replace_once(d,$a$WHERE s.id=(p_input->>'id')::uuid AND s.organization_id=org AND s.membership_id=mem.id AND s.worksite_id=site_id FOR UPDATE$a$,$b$WHERE s.cancelled_at IS NULL AND s.id=(p_input->>'id')::uuid AND s.organization_id=org AND s.membership_id=mem.id AND s.worksite_id=site_id FOR UPDATE$b$);
 d:=pg_temp.timeax_replace_once(d,$a$FROM timeax_core.timecard_shifts WHERE id=(p_input->>'id')::uuid AND membership_id=mem.id$a$,$b$FROM timeax_core.timecard_shifts WHERE cancelled_at IS NULL AND id=(p_input->>'id')::uuid AND membership_id=mem.id$b$);
 d:=pg_temp.timeax_replace_once(d,$a$INTO rows_json FROM timeax_core.timecard_shifts s WHERE s.organization_id=org$a$,$b$INTO rows_json FROM timeax_core.timecard_shifts s WHERE s.cancelled_at IS NULL AND s.organization_id=org$b$);
 e:=pg_temp.timeax_replace_once(e,$a$FROM timeax_core.timecard_shifts s WHERE s.membership_id=worker.id AND s.start_at<ends$a$,$b$FROM timeax_core.timecard_shifts s WHERE s.cancelled_at IS NULL AND s.membership_id=worker.id AND s.start_at<ends$b$);
 FOR c,owner_role IN SELECT d,pg_get_userbyid(proowner) FROM pg_proc WHERE oid=f
  UNION ALL SELECT e,pg_get_userbyid(proowner) FROM pg_proc WHERE oid=g LOOP
  had_usage:=pg_has_role(actor,owner_role,'USAGE');
  had_set:=pg_has_role(actor,owner_role,'SET');
  IF NOT had_usage THEN EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE',owner_role,actor); END IF;
  EXECUTE c;
  IF NOT had_usage THEN EXECUTE format('GRANT %I TO %I WITH INHERIT FALSE, SET %s',owner_role,actor,CASE WHEN had_set THEN 'TRUE' ELSE 'FALSE' END); END IF;
 END LOOP;
END
$patch$;

SELECT p.proname,encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS sha256
 FROM pg_proc p WHERE p.oid IN ('timeax_api.timecards(text,text,text,jsonb)'::regprocedure,
  'timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure);
DO $verify_cancellation_release$
BEGIN
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.timecards(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex') <> '7e6c14ca062abc94385f5f6df04cec3fe40d9af997ac43334932aa9a3400f04d'
 OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex') <> 'cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b'
 THEN RAISE EXCEPTION 'Timeax cancellation release definition mismatch'; END IF;
END
$verify_cancellation_release$;
COMMIT;
