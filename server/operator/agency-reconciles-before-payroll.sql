BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='45s';
-- Keep the received sheet intact. Only the agency-approved payroll copy may differ.
ALTER TABLE timeax_core.factory_receipt_agency_approvals ADD COLUMN reconciled_snapshot jsonb;
GRANT UPDATE(reconciled_snapshot) ON timeax_core.factory_receipt_agency_approvals TO timeax_factory_timecards_owner;

CREATE FUNCTION timeax_core.factory_receipt_reconcile_ids(snapshot jsonb, sent_at timestamptz, site uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO pg_catalog,pg_temp AS $ids$
 SELECT COALESCE(jsonb_agg(r.value->>'id' ORDER BY r.ordinality),'[]'::jsonb)
 FROM jsonb_array_elements(snapshot->'rows') WITH ORDINALITY AS r(value,ordinality)
 WHERE r.value#>'{data,foremanRecorded}'='true'::jsonb
  AND ((r.value#>>'{data,endAt}')::timestamptz>sent_at OR EXISTS(
   SELECT 1 FROM timeax_core.factory_timecard_events e
   WHERE e.worksite_id=site AND e.shift_id=(r.value->>'id')::uuid
    AND e.action IN ('presence-create','review-request-correct','correct')
    AND e.result->>'revision'=r.value->>'revision'
    AND (r.value#>>'{data,endAt}')::timestamptz>e.created_at));
$ids$;
REVOKE ALL ON FUNCTION timeax_core.factory_receipt_reconcile_ids(jsonb,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.factory_receipt_reconcile_ids(jsonb,timestamptz,uuid) TO timeax_factory_timecards_owner;

CREATE FUNCTION timeax_core.factory_receipt_apply_actual(snapshot jsonb, actual jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO pg_catalog,pg_temp AS $actual$
DECLARE
 row_value jsonb; out_rows jsonb[]:=ARRAY[]::jsonb[]; source_data jsonb; ts_text text;
 started timestamptz; finished timestamptz; elapsed integer; unpaid integer; paid integer;
 total_gross integer:=0; total_paid integer:=0; candidate jsonb;
BEGIN
 FOR row_value IN SELECT value FROM jsonb_array_elements(snapshot->'rows') LOOP
  source_data=row_value->'data';
  IF actual ? (row_value->>'id') THEN
   ts_text=actual->>(row_value->>'id');
   IF jsonb_typeof(actual->(row_value->>'id')) IS DISTINCT FROM 'string' OR
      ts_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:00([.]000)?Z$'
    THEN RAISE EXCEPTION 'Invalid actual checkout' USING ERRCODE='22023'; END IF;
   started=(source_data->>'startAt')::timestamptz;
   finished=ts_text::timestamptz;
   IF finished<=started OR finished-started>interval '24 hours' OR finished>clock_timestamp() THEN
    RAISE EXCEPTION 'Actual checkout not elapsed or invalid' USING ERRCODE='22023'; END IF;
   elapsed=(extract(epoch FROM finished-started)/60)::int;
   IF extract(epoch FROM finished-started)<>elapsed*60 OR (source_data->>'breakMinutes')::int>=elapsed
    THEN RAISE EXCEPTION 'Break does not fit actual checkout' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts other
      WHERE other.membership_id=(row_value->>'membershipId')::uuid AND other.id<>(row_value->>'id')::uuid
       AND other.cancelled_at IS NULL AND other.end_at>started AND other.start_at<finished)
    OR EXISTS(SELECT 1 FROM timeax_core.timecard_shifts other
      WHERE other.membership_id=(row_value->>'membershipId')::uuid AND other.cancelled_at IS NULL
       AND other.end_at>started AND other.start_at<finished)
    THEN RAISE EXCEPTION 'Actual checkout overlaps another shift' USING ERRCODE='23505'; END IF;
   unpaid=CASE WHEN source_data->>'breakTreatment'='unpaid' THEN (source_data->>'breakMinutes')::int ELSE 0 END;
   paid=elapsed-unpaid;
   source_data=source_data||jsonb_build_object(
    'endAt',ts_text,'endTime',to_char(finished AT TIME ZONE 'Europe/Warsaw','HH24:MI'),'paidMinutes',paid,'grossMinutes',elapsed,
    'foremanReportedEndAt',source_data->'endAt','agencyReconciledCheckout',true);
  END IF;
  candidate=jsonb_set(row_value,'{data}',source_data);
  out_rows=array_append(out_rows,candidate);
  total_gross=total_gross+(source_data->>'grossMinutes')::int;
  total_paid=total_paid+(source_data->>'paidMinutes')::int;
 END LOOP;
 RETURN snapshot||jsonb_build_object('rows',to_jsonb(out_rows),'grossMinutes',total_gross,'paidMinutes',total_paid);
END $actual$;
REVOKE ALL ON FUNCTION timeax_core.factory_receipt_apply_actual(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.factory_receipt_apply_actual(jsonb,jsonb) TO timeax_factory_timecards_owner;
DO $rpc_reconcile$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;borrowed boolean:=false;
 old0 constant text:=$a0$agency_approved_at timestamptz; proposal$a0$;
 new0 constant text:=$b0$agency_approved_at timestamptz; receipt_rows jsonb; receipt_snapshot jsonb; receipt_actual jsonb; proposal$b0$;
 old1 constant text:=$a1$'snapshot',c.snapshot,'agencyApproval'$a1$;
 new1 constant text:=$b1$'snapshot',CASE WHEN mem.role='agency_admin' THEN COALESCE((SELECT x.reconciled_snapshot FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=c.id AND x.agency_id=org),c.snapshot) ELSE c.snapshot END,
    'reconcileRows',CASE WHEN mem.role='agency_admin' AND EXISTS(SELECT 1 FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=c.id AND x.agency_id=org AND x.approved_at IS NULL)
      THEN timeax_core.factory_receipt_reconcile_ids(c.snapshot,c.created_at,c.worksite_id) ELSE '[]'::jsonb END,'agencyApproval'$b1$;
 old2 constant text:=$a2$(p_input-ARRAY['id','organizationId','confirmed'])<>'{}'::jsonb
   THEN RAISE EXCEPTION 'Agency approval required'$a2$;
 new2 constant text:=$b2$(p_input-ARRAY['id','organizationId','confirmed','actualEnds'])<>'{}'::jsonb
   THEN RAISE EXCEPTION 'Agency approval required'$b2$;
 old3 constant text:=$a3$  UPDATE timeax_core.factory_receipt_agency_approvals SET approved_at=clock_timestamp(),approved_by=principal
   WHERE receipt_id=sheet.id AND agency_id=org AND approved_at IS NULL RETURNING approved_at INTO agency_approved_at;
  IF agency_approved_at IS NULL THEN
   SELECT approved_at INTO agency_approved_at FROM timeax_core.factory_receipt_agency_approvals
    WHERE receipt_id=sheet.id AND agency_id=org;
  END IF;
  IF agency_approved_at IS NULL THEN RAISE EXCEPTION 'Approval unavailable for receipt' USING ERRCODE='22023';END IF;
  RETURN jsonb_build_object('id',sheet.id,'state','approved','approvedAt',agency_approved_at);$a3$;
 new3 constant text:=$b3$  -- Lock a receipt before checking its rows and updating payroll eligibility.
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-receipt-approval/'||sheet.id,0));
  SELECT approved_at,reconciled_snapshot INTO agency_approved_at,receipt_snapshot FROM timeax_core.factory_receipt_agency_approvals
   WHERE receipt_id=sheet.id AND agency_id=org;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approval unavailable for receipt' USING ERRCODE='22023';END IF;
  IF agency_approved_at IS NULL THEN
   receipt_rows=timeax_core.factory_receipt_reconcile_ids(sheet.snapshot,sheet.created_at,sheet.worksite_id);
   receipt_actual=COALESCE(p_input->'actualEnds','{}'::jsonb);
   IF jsonb_typeof(receipt_actual) IS DISTINCT FROM 'object' OR
      EXISTS(SELECT 1 FROM jsonb_object_keys(receipt_actual) as k WHERE NOT receipt_rows ? k) OR
      EXISTS(SELECT 1 FROM jsonb_array_elements_text(receipt_rows) as k WHERE NOT receipt_actual ? k)
    THEN RAISE EXCEPTION 'Reconcile actual checkout' USING ERRCODE='P0002'; END IF;
   IF jsonb_array_length(receipt_rows)>0 THEN
    receipt_snapshot=timeax_core.factory_receipt_apply_actual(sheet.snapshot,receipt_actual);
   END IF;
   UPDATE timeax_core.factory_receipt_agency_approvals SET approved_at=clock_timestamp(),approved_by=principal,reconciled_snapshot=receipt_snapshot
    WHERE receipt_id=sheet.id AND agency_id=org AND approved_at IS NULL RETURNING approved_at INTO agency_approved_at;
   IF agency_approved_at IS NULL THEN RAISE EXCEPTION 'Approval unavailable for receipt' USING ERRCODE='23505';END IF;
  END IF;
  RETURN jsonb_build_object('id',sheet.id,'state','approved','approvedAt',agency_approved_at,'snapshot',COALESCE(receipt_snapshot,sheet.snapshot));$b3$;
 old4 constant text:=$a4$RETURN jsonb_build_object('id',sheet.id,'snapshot',sheet.snapshot);$a4$;
 new4 constant text:=$b4$RETURN jsonb_build_object('id',sheet.id,'snapshot',CASE WHEN mem.role='agency_admin' THEN COALESCE((SELECT x.reconciled_snapshot FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=sheet.id AND x.agency_id=org),sheet.snapshot) ELSE sheet.snapshot END);$b4$;
BEGIN
 IF current_user<>'postgres' OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_factory_timecards_owner'::regrole
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'6720a9df655e7ffbf9754a540097337aa4fcfc5585fa1aa621cdd09b16c52a93' THEN RAISE EXCEPTION 'Unreviewed reconciliation base';END IF;
 IF cardinality(string_to_array(def,old0))<>2 THEN RAISE EXCEPTION 'Unexpected reconciliation anchor 0'; END IF;
 def:=replace(def,old0,new0);
 IF cardinality(string_to_array(def,old1))<>2 THEN RAISE EXCEPTION 'Unexpected reconciliation anchor 1'; END IF;
 def:=replace(def,old1,new1);
 IF cardinality(string_to_array(def,old2))<>2 THEN RAISE EXCEPTION 'Unexpected reconciliation anchor 2'; END IF;
 def:=replace(def,old2,new2);
 IF cardinality(string_to_array(def,old3))<>2 THEN RAISE EXCEPTION 'Unexpected reconciliation anchor 3'; END IF;
 def:=replace(def,old3,new3);
 IF cardinality(string_to_array(def,old4))<>2 THEN RAISE EXCEPTION 'Unexpected reconciliation anchor 4'; END IF;
 def:=replace(def,old4,new4);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'a0ef0a0f389c337b91433611ce32c7bf34b02bef44d0f91ae92cc70775d9ae21' THEN RAISE EXCEPTION 'Unreviewed reconciliation result';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_factory_timecards_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'a0ef0a0f389c337b91433611ce32c7bf34b02bef44d0f91ae92cc70775d9ae21' THEN RAISE EXCEPTION 'Different persisted reconciliation digest';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $rpc_reconcile$;
DO $view_reconcile$
DECLARE
 target constant regclass:='timeax_core.payroll_sources'::regclass;
 def text:=pg_get_viewdef(target,false);
 old_body constant text:=$view0$received_factory_timecards.snapshot
           FROM timeax_core.received_factory_timecards$view0$;
 new_body constant text:=$view1$COALESCE(reconciled.reconciled_snapshot,received_factory_timecards.snapshot) AS snapshot
           FROM timeax_core.received_factory_timecards
           LEFT JOIN timeax_core.factory_receipt_agency_approvals reconciled
             ON reconciled.receipt_id=received_factory_timecards.id AND reconciled.agency_id=received_factory_timecards.agency_id
                AND reconciled.approved_at IS NOT NULL AND reconciled.approved_by IS NOT NULL$view1$;
 prior record; lease boolean;
BEGIN
 IF current_user<>'postgres' OR (SELECT relowner FROM pg_class WHERE oid=target)<>'timeax_payroll_owner'::regrole
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'52b17e0d213440539c58d1d959df068f9c6b8a95efc2962648b67a15e87104d8'
  OR cardinality(string_to_array(def,old_body))<>2 THEN RAISE EXCEPTION 'Unreviewed payroll view';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_payroll_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 lease:=NOT pg_has_role(current_user,'timeax_payroll_owner','USAGE');
 IF lease THEN EXECUTE 'GRANT timeax_payroll_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';END IF;
 EXECUTE 'CREATE OR REPLACE VIEW timeax_core.payroll_sources AS '||replace(def,old_body,new_body);
 IF NOT lease THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_payroll_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_payroll_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $view_reconcile$;
COMMIT;
