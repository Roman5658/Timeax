-- Worker edits of existing internal manual shifts. Apply after calendar review.
BEGIN;
CREATE FUNCTION timeax_core.worker_shift_in_payroll(p_org uuid,p_member uuid,p_shift uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $guard$
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' THEN
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';
 END IF;
 RETURN EXISTS(SELECT 1 FROM timeax_core.payroll_sources p WHERE p.member_id=p_member AND p.agency_id=p_org
  AND p.payload->'rows' @> jsonb_build_array(jsonb_build_object('id',p_shift)));
END
$guard$;
REVOKE ALL ON FUNCTION timeax_core.worker_shift_in_payroll(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.worker_shift_in_payroll(uuid,uuid,uuid) TO timeax_timecards_owner;

DO $patch$
DECLARE
 f regprocedure:='timeax_api.timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 owner_role constant text:='timeax_timecards_owner';
 actor text:=current_user;
 had_usage boolean:=pg_has_role(current_user,owner_role,'USAGE');
 had_set boolean:=pg_has_role(current_user,owner_role,'SET');
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>owner_role
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'168278948547d33033c00de1cd3d88ee91788780904cdf96c485403be1773361'
  THEN RAISE EXCEPTION 'Unexpected timecards definition'; END IF;
 d:=replace(d,$old0$'site',w.name,'state',q.state,'original'$old0$,$new0$'site',w.name,'state',q.state,'targetShiftId',q.input->>'id','original'$new0$);
 d:=replace(d,$old1$  p_action:='create';
  reviewing:=true;$old1$,$new1$  p_action:=CASE WHEN earlier.input ? 'id' THEN 'worker-correct' ELSE 'create' END;
  reviewing:=true;$new1$);
 d:=replace(d,$old2$'submittedAt',r.submitted_at,'site',w.name,'state',r.state$old2$,$new2$'submittedAt',r.submitted_at,'site',w.name,'state',r.state,'targetShiftId',r.input->>'id'$new2$);
 d:=replace(d,$old3$ IF p_action IN ('create','correct') THEN$old3$,$new3$ IF p_action IN ('create','correct','worker-correct') THEN$new3$);
 d:=replace(d,$old4$  IF p_action='correct' THEN

   SELECT * INTO entry$old4$,$new4$  IF p_action='worker-correct' THEN
   SELECT * INTO entry FROM timeax_core.timecard_shifts s
    WHERE s.id=(p_input->>'id')::uuid AND s.organization_id=org AND s.membership_id=mem.id AND s.worksite_id=site_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Own shift required' USING ERRCODE='42501'; END IF;
   IF NOT EXISTS(SELECT 1 FROM timeax_core.timecard_revisions r WHERE r.shift_id=entry.id AND r.revision=1 AND r.reason='created' AND r.actor_identity=mem.identity_id)
    AND NOT EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q WHERE q.shift_id=entry.id AND q.agency_id=org AND q.worker_id=mem.id AND q.state='approved' AND NOT (q.input ? 'id'))
    THEN RAISE EXCEPTION 'Manual shift required' USING ERRCODE='42501'; END IF;
   IF NOT reviewing THEN
    SELECT * INTO prior FROM timeax_core.timecard_revisions WHERE actor_identity=principal AND operation_id=op;
    IF FOUND THEN
     IF prior.input IS DISTINCT FROM p_input THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='23505'; END IF;
     RETURN jsonb_build_object('id',prior.shift_id,'revision',prior.revision,'saved',true);
    END IF;
    SELECT * INTO earlier FROM timeax_core.earlier_shift_requests q WHERE q.worker_id=mem.id AND q.operation_id=op;
    IF FOUND THEN
     IF earlier.input IS DISTINCT FROM p_input OR earlier.state<>'pending' THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='23505'; END IF;
     RETURN jsonb_build_object('id',earlier.id,'state','pending','targetShiftId',entry.id);
    END IF;
   END IF;
   IF entry.local_date IS DISTINCT FROM day OR entry.revision IS DISTINCT FROM (p_input->>'revision')::int THEN
    RAISE EXCEPTION 'Revision conflict' USING ERRCODE='23505';
   END IF;
   IF NOT reviewing AND (data_json->'breakStatus' IS DISTINCT FROM entry.data->'breakStatus'
    OR data_json->'breakMinutes' IS DISTINCT FROM entry.data->'breakMinutes'
    OR data_json->'breakTreatment' IS DISTINCT FROM entry.data->'breakTreatment'
    OR data_json->'comment' IS DISTINCT FROM entry.data->'comment') THEN
    RAISE EXCEPTION 'Only shift times may be edited' USING ERRCODE='22023';
   END IF;
   IF timeax_core.worker_shift_in_payroll(org,mem.id,entry.id) THEN
    RAISE EXCEPTION 'Period already closed' USING ERRCODE='P0001';
   END IF;
   reason=CASE WHEN reviewing THEN 'worker correction approved' ELSE 'worker corrected hours' END;
  ELSIF p_action='correct' THEN

   SELECT * INTO entry$new4$);
 d:=replace(d,$old5$  IF p_action='create' THEN

   INSERT INTO timeax_core.timecard_shifts$old5$,$new5$  IF p_action='worker-correct' AND NOT reviewing THEN
   IF EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q WHERE q.agency_id=org AND q.worker_id=mem.id
      AND q.state='pending' AND q.input->>'id'=entry.id::text) THEN
    RAISE EXCEPTION 'Correction already pending' USING ERRCODE='23505';
   END IF;
   IF entry.local_date<>(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
    OR EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q
     WHERE q.agency_id=org AND q.worker_id=mem.id AND q.shift_id=entry.id AND q.state='approved') THEN
    INSERT INTO timeax_core.earlier_shift_requests(agency_id,worksite_id,worker_id,operation_id,input)
    VALUES(org,site_id,mem.id,op,p_input) RETURNING * INTO earlier;
    RETURN jsonb_build_object('id',earlier.id,'state','pending','targetShiftId',entry.id);
   END IF;
  END IF;

  IF p_action='create' THEN

   INSERT INTO timeax_core.timecard_shifts$new5$);
 d:=replace(d,$old_cap$'membershipId',mem.id,'timeZone','Europe/Warsaw',$old_cap$,$new_cap$'membershipId',mem.id,'timeZone','Europe/Warsaw','workerShiftEdit',mem.role='worker',$new_cap$);
 IF NOT had_usage THEN EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE',owner_role,actor); END IF;
 EXECUTE d;
 IF NOT had_usage THEN EXECUTE format('GRANT %I TO %I WITH INHERIT FALSE, SET %s',owner_role,actor,CASE WHEN had_set THEN 'TRUE' ELSE 'FALSE' END); END IF;
END
$patch$;
COMMIT;
