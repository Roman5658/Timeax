-- Adds only opt-in worker publication pages after the existing verified agency membership check.
-- Immutable issued documents, exact document reads, agency/assigned accountant, exports and draft writes are unchanged.
BEGIN;
SET LOCAL lock_timeout='4s';
DO $install$
DECLARE rpc CONSTANT regprocedure := 'timeax_api.payslips(text,text,text,jsonb)'::regprocedure;
        old_def text := pg_get_functiondef(rpc);
        needle CONSTANT text := $anchor$ IF p_action='context' THEN$anchor$;
        installer oid := current_user::regrole;
        owner_oid oid := 'timeax_payroll_owner'::regrole;
        grants_before jsonb;
        grant_row record;
BEGIN
 IF current_user<>'postgres'
    OR encode(sha256(convert_to(old_def,'UTF8')),'hex')<>'746c84a4e316d98af92d73a7b92bdefdab24c3bdd0c4c53a25835316ec2ca57c'
    OR (SELECT proowner FROM pg_proc WHERE oid=rpc)<>owner_oid
    OR length(old_def)-length(replace(old_def,needle,''))<>length(needle)
 THEN RAISE EXCEPTION 'Unexpected Timeax payslips RPC; review before adding worker history'; END IF;
 SELECT coalesce(jsonb_object_agg(grantor::text,to_jsonb(g)),'{}'::jsonb) INTO grants_before
 FROM pg_auth_members g WHERE roleid=owner_oid AND member=installer;
 IF NOT pg_has_role(installer,owner_oid,'USAGE') THEN
  GRANT timeax_payroll_owner TO CURRENT_USER WITH INHERIT TRUE;
 END IF;
 EXECUTE replace(old_def,needle,$replacement$ IF p_action='context' AND mem.role='worker' AND p_input->>'workerPublicationPage' IS NOT NULL THEN
  DECLARE cursor_value text := p_input->>'workerPublicationPage';
          before_time timestamptz;
          before_id uuid;
          rows_json jsonb;
          next_cursor text;
  BEGIN
   IF cursor_value <> 'first' THEN
    IF cursor_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{6}Z~[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
     RAISE EXCEPTION 'Invalid publication cursor' USING ERRCODE='22023';
    END IF;
    before_time:=split_part(cursor_value,'~',1)::timestamptz;
    before_id:=split_part(cursor_value,'~',2)::uuid;
   END IF;
   WITH candidate AS MATERIALIZED (
    SELECT x.id,x.issued_at FROM timeax_core.payroll_publications x
    JOIN timeax_core.payroll_drafts q ON q.id=x.id
    WHERE q.agency_id=org AND q.member_id=mem.id
      AND (before_time IS NULL OR (x.issued_at,x.id)<(before_time,before_id))
    ORDER BY x.issued_at DESC,x.id DESC LIMIT 11
   ), visible AS MATERIALIZED (
    SELECT c.id,c.issued_at FROM candidate c ORDER BY c.issued_at DESC,c.id DESC LIMIT 10
   )
   SELECT COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY v.issued_at DESC,v.id DESC)
                    FROM visible v JOIN timeax_core.payroll_publications x ON x.id=v.id),'[]'::jsonb),
     CASE WHEN (SELECT count(*) FROM candidate)=11 THEN (
       SELECT to_char(v.issued_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'~'||v.id
       FROM visible v ORDER BY v.issued_at,v.id LIMIT 1
     ) END INTO rows_json,next_cursor;
   RETURN jsonb_build_object('organizationId',org,'membershipId',mem.id,'role','worker','notification','disabled',
     'settings',NULL,'workers','[]'::jsonb,'accountants','[]'::jsonb,'groups','[]'::jsonb,
     'rates','[]'::jsonb,'groupAssignments','[]'::jsonb,'sources','[]'::jsonb,'drafts','[]'::jsonb,
     'published',rows_json,'workerPublicationPage',jsonb_build_object('next',next_cursor));
  END;
 END IF;

 IF p_action='context' THEN$replacement$);
 IF encode(sha256(convert_to(pg_get_functiondef(rpc),'UTF8')),'hex')<>'6ed8ae63c58c7a52ce94bc37af06970489c2adffc99287d7d99a818d061c421d'
 THEN RAISE EXCEPTION 'Unexpected worker publication page fingerprint'; END IF;
 FOR grant_row IN SELECT grantor,inherit_option FROM pg_auth_members WHERE roleid=owner_oid AND member=installer LOOP
  IF NOT grants_before ? (grant_row.grantor::text) THEN
   EXECUTE format('REVOKE timeax_payroll_owner FROM %I GRANTED BY %I RESTRICT',current_user,pg_get_userbyid(grant_row.grantor));
  ELSIF grant_row.inherit_option AND NOT (grants_before->(grant_row.grantor::text)->>'inherit_option')::boolean THEN
   EXECUTE format('REVOKE INHERIT OPTION FOR timeax_payroll_owner FROM %I GRANTED BY %I RESTRICT',current_user,pg_get_userbyid(grant_row.grantor));
  END IF;
 END LOOP;
 IF grants_before IS DISTINCT FROM (SELECT coalesce(jsonb_object_agg(grantor::text,to_jsonb(g)),'{}'::jsonb)
   FROM pg_auth_members g WHERE roleid=owner_oid AND member=installer)
 THEN RAISE EXCEPTION 'Unexpected payroll role grants'; END IF;
END $install$;
CREATE INDEX payroll_drafts_own_worker_publication ON timeax_core.payroll_drafts(agency_id,member_id,id);
COMMIT;
