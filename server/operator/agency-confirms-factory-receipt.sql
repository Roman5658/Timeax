-- Agency approval is separate from reading a foreman's immutable receipt.
-- Install after the payroll source eligibility and pending-row trigger migration.
BEGIN;
SET LOCAL lock_timeout='3s';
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
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353' THEN RAISE EXCEPTION 'Unreviewed agency receipt base';END IF;
 IF length(def)-length(replace(def,$a0$ actual_digest text;$a0$,''))<>length($a0$ actual_digest text;$a0$) THEN RAISE EXCEPTION 'Unexpected receipt approval anchor 0';END IF;
 def:=replace(def,$a0$ actual_digest text;$a0$,$b0$ actual_digest text; agency_approved_at timestamptz;$b0$);
 IF length(def)-length(replace(def,$a1$'snapshot',c.snapshot,'leaderMembershipId',$a1$,''))<>length($a1$'snapshot',c.snapshot,'leaderMembershipId',$a1$) THEN RAISE EXCEPTION 'Unexpected receipt approval anchor 1';END IF;
 def:=replace(def,$a1$'snapshot',c.snapshot,'leaderMembershipId',$a1$,$b1$'snapshot',c.snapshot,'agencyApproval',CASE WHEN mem.role='agency_admin' THEN (SELECT CASE WHEN x.approved_at IS NULL THEN 'pending' ELSE 'approved' END FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=c.id AND x.agency_id=org) END,'leaderMembershipId',$b1$);
 IF length(def)-length(replace(def,$a2$ IF p_action='read' THEN$a2$,''))<>length($a2$ IF p_action='read' THEN$a2$) THEN RAISE EXCEPTION 'Unexpected receipt approval anchor 2';END IF;
 def:=replace(def,$a2$ IF p_action='read' THEN$a2$,$b2$ IF p_action='approve-receipt' THEN
  IF mem.role<>'agency_admin' OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR NOT (p_input ?& ARRAY['id','organizationId','confirmed']) OR (p_input-ARRAY['id','organizationId','confirmed'])<>'{}'::jsonb
   THEN RAISE EXCEPTION 'Agency approval required' USING ERRCODE='42501';END IF;
  SELECT * INTO sheet FROM timeax_core.received_factory_timecards WHERE id=(p_input->>'id')::uuid AND agency_id=org;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own receipt required' USING ERRCODE='42501';END IF;
  UPDATE timeax_core.factory_receipt_agency_approvals SET approved_at=clock_timestamp(),approved_by=principal
   WHERE receipt_id=sheet.id AND agency_id=org AND approved_at IS NULL RETURNING approved_at INTO agency_approved_at;
  IF agency_approved_at IS NULL THEN
   SELECT approved_at INTO agency_approved_at FROM timeax_core.factory_receipt_agency_approvals
    WHERE receipt_id=sheet.id AND agency_id=org;
  END IF;
  IF agency_approved_at IS NULL THEN RAISE EXCEPTION 'Approval unavailable for receipt' USING ERRCODE='22023';END IF;
  RETURN jsonb_build_object('id',sheet.id,'state','approved','approvedAt',agency_approved_at);
 END IF;

 IF p_action='read' THEN$b2$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'6e6a748e3bf9a329d3bb1f0ddfa79e9c52125b22471bfaeec4b22625eec9e818' THEN RAISE EXCEPTION 'Unreviewed receipt approval result';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_factory_timecards_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'6e6a748e3bf9a329d3bb1f0ddfa79e9c52125b22471bfaeec4b22625eec9e818' THEN RAISE EXCEPTION 'Persisted receipt approval fingerprint differs';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $rewrite$;
COMMIT;
