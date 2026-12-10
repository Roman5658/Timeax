-- Load only visible publication summaries for staff. The exact selected payroll period
-- still returns its full authorized documents; legacy contexts and all write paths are unchanged.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='20s';
DO $install$
DECLARE rpc CONSTANT regprocedure := 'timeax_api.payslips(text,text,text,jsonb)'::regprocedure;
        old_def text := pg_get_functiondef(rpc);
        needle CONSTANT text := $anchor$ IF p_action='context' THEN$anchor$;
        context_line CONSTANT text := $old_publications$   'published',COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.issued_at DESC) FROM timeax_core.payroll_publications x JOIN timeax_core.payroll_drafts q ON q.id=x.id WHERE q.agency_id=org AND (is_owner OR mem.role='accountant' AND q.assignee_id=mem.id OR mem.role='worker' AND q.member_id=mem.id)),'[]'));$old_publications$;
        installer oid := current_user::regrole;
        owner_oid oid := 'timeax_payroll_owner'::regrole;
        grants_before jsonb;
        grant_row record;
BEGIN
 IF current_user<>'postgres'
    OR encode(sha256(convert_to(old_def,'UTF8')),'hex')<>'b0e7acd39fbd31bf737ddc558dfcb03621c98da570f37c7ab0368d2ee969a168'
    OR (SELECT proowner FROM pg_proc WHERE oid=rpc)<>owner_oid
    OR length(old_def)-length(replace(old_def,needle,''))<>length(needle)
    OR length(old_def)-length(replace(old_def,context_line,''))<>length(context_line)
 THEN RAISE EXCEPTION 'Unexpected Timeax payroll predecessor; review staff history migration'; END IF;
 SELECT coalesce(jsonb_object_agg(grantor::text,to_jsonb(g)),'{}'::jsonb) INTO grants_before
 FROM pg_auth_members g WHERE roleid=owner_oid AND member=installer;
 IF NOT pg_has_role(installer,owner_oid,'USAGE') THEN
  GRANT timeax_payroll_owner TO CURRENT_USER WITH INHERIT TRUE;
 END IF;
 EXECUTE replace(replace(old_def,needle,$staff_actions$ IF p_action='staff-publication-history' THEN
  DECLARE cursor_value text := p_input->>'before';
          before_time timestamptz;
          before_id uuid;
          rows_json jsonb;
          next_cursor text;
  BEGIN
   IF NOT (is_owner OR mem.role='accountant') THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';END IF;
   IF jsonb_typeof(p_input)<>'object' OR (p_input-ARRAY['organizationId','before'])<>'{}'::jsonb
    OR (p_input?'before') AND jsonb_typeof(p_input->'before')<>'string' THEN
    RAISE EXCEPTION 'Invalid publication history input' USING ERRCODE='22023';END IF;
   IF cursor_value IS NOT NULL THEN
    IF cursor_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{6}Z~[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
     RAISE EXCEPTION 'Invalid publication cursor' USING ERRCODE='22023';END IF;
    before_time:=split_part(cursor_value,'~',1)::timestamptz;
    before_id:=split_part(cursor_value,'~',2)::uuid;
   END IF;
   WITH candidate AS MATERIALIZED (
    SELECT x.id,x.issued_at FROM timeax_core.payroll_publications x JOIN timeax_core.payroll_drafts q ON q.id=x.id
    WHERE q.agency_id=org AND (is_owner OR q.assignee_id=mem.id)
      AND (before_time IS NULL OR (x.issued_at,x.id)<(before_time,before_id))
    ORDER BY x.issued_at DESC,x.id DESC LIMIT 11
   ), visible AS MATERIALIZED (
    SELECT c.id,c.issued_at FROM candidate c ORDER BY c.issued_at DESC,c.id DESC LIMIT 10
   )
   SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('id',v.id,'issuedAt',v.issued_at,
       'workerKey',q.member_id,'siteName',x.document#>>'{source,siteName}','workerLabel',x.document#>'{source,workerLabel}',
       'dateFrom',x.document#>>'{source,dateFrom}','dateTo',x.document#>>'{source,dateTo}','paidMinutes',x.document#>'{source,paidMinutes}',
       'netCents',x.document#>'{calculation,netCents}')
       ORDER BY v.issued_at DESC,v.id DESC)
       FROM visible v JOIN timeax_core.payroll_publications x ON x.id=v.id
       JOIN timeax_core.payroll_drafts q ON q.id=v.id),'[]'::jsonb),
     CASE WHEN (SELECT count(*) FROM candidate)=11 THEN (
       SELECT to_char(v.issued_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'~'||v.id
       FROM visible v ORDER BY v.issued_at,v.id LIMIT 1
     ) END INTO rows_json,next_cursor;
   RETURN jsonb_build_object('organizationId',org,'membershipId',mem.id,'role',mem.role,'items',rows_json,'next',next_cursor);
  END;
 END IF;

 IF p_action='staff-publication-period' THEN
  DECLARE scope_id uuid;
          scope_kind text := p_input->>'kind';
          scope_exact boolean := (p_input->>'exactSource')::boolean;
          bounds jsonb;
  BEGIN
   IF NOT is_owner THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';END IF;
   IF (p_input-ARRAY['organizationId','kind','sourceId','exactSource'])<>'{}'::jsonb
     OR scope_kind IS NULL OR scope_kind NOT IN ('internal','factory')
     OR jsonb_typeof(p_input->'exactSource') IS DISTINCT FROM 'boolean'
   THEN RAISE EXCEPTION 'Invalid period input' USING ERRCODE='22023';END IF;
   scope_id:=(p_input->>'sourceId')::uuid;
   SELECT s.payload INTO bounds FROM timeax_core.payroll_sources s
    WHERE s.agency_id=org AND s.source_id=scope_id AND s.kind=scope_kind ORDER BY s.member_id LIMIT 1;
   IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';END IF;
   RETURN jsonb_build_object('organizationId',org,'membershipId',mem.id,'role',mem.role,'sourceId',scope_id,'kind',scope_kind,
     'documents',COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.issued_at DESC,x.id DESC)
       FROM timeax_core.payroll_publications x JOIN timeax_core.payroll_drafts q ON q.id=x.id
       WHERE q.agency_id=org AND (NOT scope_exact OR x.document#>>'{source,sourceId}'=scope_id::text)
         AND (CASE WHEN bounds->'factoryMonthly'='true'::jsonb THEN x.document#>>'{source,kind}'='factory'
              ELSE x.document#>>'{source,siteId}'=bounds->>'siteId' END)
         AND x.document#>>'{source,dateFrom}'<=bounds->>'dateTo' AND bounds->>'dateFrom'<=x.document#>>'{source,dateTo}'
     ),'[]'::jsonb));
  END;
 END IF;

 IF p_action='context' THEN$staff_actions$),context_line,$compact_context$   'published',CASE WHEN mem.role IN ('agency_admin','accountant') AND p_input->'staffArchive'='true'::jsonb
    THEN '[]'::jsonb ELSE COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.issued_at DESC) FROM timeax_core.payroll_publications x JOIN timeax_core.payroll_drafts q ON q.id=x.id WHERE q.agency_id=org AND (is_owner OR mem.role='accountant' AND q.assignee_id=mem.id OR mem.role='worker' AND q.member_id=mem.id)),'[]') END)
    ||CASE WHEN mem.role IN ('agency_admin','accountant') AND p_input->'staffArchive'='true'::jsonb THEN
      jsonb_build_object('staffPublicationArchive',true,'issuedSources',CASE WHEN is_owner THEN COALESCE((
       SELECT jsonb_agg(jsonb_build_object('kind',s.kind,'sourceId',s.source_id,'workerKey',s.member_id))
       FROM timeax_core.payroll_sources s
       WHERE s.agency_id=org AND EXISTS(
         SELECT 1 FROM timeax_core.payroll_drafts q JOIN timeax_core.payroll_publications x ON x.id=q.id
         WHERE q.agency_id=org AND q.member_id=s.member_id
           AND (CASE WHEN s.payload->'factoryMonthly'='true'::jsonb THEN x.document#>>'{source,kind}'='factory'
                ELSE x.document#>>'{source,siteId}'=s.payload->>'siteId' END)
           AND x.document#>>'{source,dateFrom}'<=s.payload->>'dateTo'
           AND s.payload->>'dateFrom'<=x.document#>>'{source,dateTo}'
       )),'[]'::jsonb) ELSE '[]'::jsonb END)
    ELSE '{}'::jsonb END;$compact_context$);
 IF encode(sha256(convert_to(pg_get_functiondef(rpc),'UTF8')),'hex')<>'e609fcbc212532dbbdb6b540fef39f6bde35f05643794f5a617cc02aa394e091'
 THEN RAISE EXCEPTION 'Unexpected staff publication fingerprint'; END IF;
 FOR grant_row IN SELECT grantor,inherit_option FROM pg_auth_members WHERE roleid=owner_oid AND member=installer LOOP
  IF NOT grants_before ? (grant_row.grantor::text) THEN
   EXECUTE format('REVOKE timeax_payroll_owner FROM %I GRANTED BY %I RESTRICT',current_user,pg_get_userbyid(grant_row.grantor));
  ELSIF grant_row.inherit_option AND NOT (grants_before->(grant_row.grantor::text)->>'inherit_option')::boolean THEN
   EXECUTE format('GRANT timeax_payroll_owner TO %I WITH INHERIT FALSE GRANTED BY %I',current_user,pg_get_userbyid(grant_row.grantor));
  END IF;
 END LOOP;
 IF grants_before IS DISTINCT FROM (SELECT coalesce(jsonb_object_agg(grantor::text,to_jsonb(g)),'{}'::jsonb)
   FROM pg_auth_members g WHERE roleid=owner_oid AND member=installer)
 THEN RAISE EXCEPTION 'Unexpected payroll role grants'; END IF;
END $install$;
CREATE INDEX payroll_publications_history_keyset ON timeax_core.payroll_publications(issued_at DESC,id DESC);
CREATE INDEX payroll_drafts_own_accountant_history ON timeax_core.payroll_drafts(agency_id,assignee_id,id) WHERE assignee_id IS NOT NULL;
COMMIT;
