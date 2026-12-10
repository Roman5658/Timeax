-- Fixed-size receipt history and full selected calendar month for scoped factory reads.
-- Run the separate indexes first (each CONCURRENTLY outside a transaction).
BEGIN;
SET LOCAL search_path TO pg_catalog, pg_temp;
SET LOCAL lock_timeout TO '5s';

CREATE TEMP TABLE receipt_page_role_lease ON COMMIT DROP AS
 SELECT m.admin_option,m.inherit_option,m.set_option FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Expected Timeax migration operator'; END IF;
 EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
END
$lease$;

DO $migration$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_timecards_owner'
 OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'a0ef0a0f389c337b91433611ce32c7bf34b02bef44d0f91ae92cc70775d9ae21'
 THEN RAISE EXCEPTION 'Unexpected factory timecards procedure; re-review pagination';END IF;
 d:=replace(d,$from0$ IF p_action='context' THEN$from0$,$to0$ IF p_action='receipt-history' THEN
  IF NOT (mem.role='agency_admin' AND mem.organization_kind='agency' OR mem.role='team_leader' AND mem.organization_kind='factory')
   THEN RAISE EXCEPTION 'Receipt history unavailable' USING ERRCODE='42501'; END IF;
  IF (p_input-ARRAY['organizationId','worksiteId','dateFrom','dateTo','beforeDateTo','beforeCreatedAt','beforeId'])<>'{}'::jsonb
   OR (p_input ? 'dateFrom')<>(p_input ? 'dateTo')
   OR ((p_input ? 'beforeId') OR (p_input ? 'beforeDateTo') OR (p_input ? 'beforeCreatedAt'))
      AND NOT (p_input ?& ARRAY['beforeId','beforeDateTo','beforeCreatedAt'])
   OR COALESCE((p_input->>'dateFrom')::date > (p_input->>'dateTo')::date,false)
   THEN RAISE EXCEPTION 'Invalid receipt history filter' USING ERRCODE='22023'; END IF;
  RETURN (
   WITH picked AS MATERIALIZED(
    SELECT c.id,c.date_to,c.created_at FROM timeax_core.received_factory_timecards c
    WHERE (mem.role='agency_admin' AND c.agency_id=org OR mem.role='team_leader' AND c.leader_membership_id=mem.id
      AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w
       JOIN timeax_core.worksite_organization_grants grant_row ON grant_row.worksite_id=w.worksite_id
       JOIN timeax_core.organizations recipient ON recipient.id=grant_row.organization_id
       WHERE w.worksite_id=c.worksite_id AND grant_row.organization_id=c.agency_id
        AND grant_row.state='active' AND recipient.kind='agency' AND recipient.state='active'))
     AND (NOT (p_input ? 'worksiteId') OR c.worksite_id=(p_input->>'worksiteId')::uuid)
     AND (NOT (p_input ? 'dateFrom') OR c.date_to>=(p_input->>'dateFrom')::date AND c.date_from<=(p_input->>'dateTo')::date)
     AND (NOT (p_input ? 'beforeId') OR (c.date_to,c.created_at,c.id)<((p_input->>'beforeDateTo')::date,
       (p_input->>'beforeCreatedAt')::timestamptz,(p_input->>'beforeId')::uuid))
    ORDER BY c.date_to DESC,c.created_at DESC,c.id DESC LIMIT 11
   ), limited AS MATERIALIZED(
    SELECT * FROM picked ORDER BY date_to DESC,created_at DESC,id DESC LIMIT 10
   ), projected AS (
    SELECT l.date_to,l.created_at,l.id,jsonb_build_object('id',c.id,'worksiteId',c.worksite_id,'agencyId',c.agency_id,
     'dateFrom',c.date_from,'dateTo',c.date_to,'createdAt',c.created_at,'worksiteName',s.doc->>'worksiteName',
     'agencyName',s.doc->>'agencyName','factoryId',s.doc->>'factoryId','factoryName',s.doc->>'factoryName',
     'paidMinutes',s.doc->'paidMinutes','agencyApproval',CASE WHEN a.receipt_id IS NULL THEN NULL
       WHEN a.approved_at IS NULL THEN 'pending' ELSE 'approved' END,
     'needsReconciliation',CASE WHEN a.receipt_id IS NOT NULL AND a.approved_at IS NULL
       THEN jsonb_array_length(timeax_core.factory_receipt_reconcile_ids(c.snapshot,c.created_at,c.worksite_id))>0 ELSE false END) AS row
    FROM limited l JOIN timeax_core.received_factory_timecards c ON c.id=l.id
    LEFT JOIN timeax_core.factory_receipt_agency_approvals a ON mem.role='agency_admin' AND a.receipt_id=c.id AND a.agency_id=org
    CROSS JOIN LATERAL (SELECT COALESCE(a.reconciled_snapshot,c.snapshot) AS doc) s
   ) SELECT jsonb_build_object('organizationId',org,'membershipId',mem.id,'role',mem.role,
    'items',COALESCE((SELECT jsonb_agg(row ORDER BY date_to DESC,created_at DESC,id DESC) FROM projected),'[]'::jsonb),
    'next',CASE WHEN (SELECT count(*) FROM picked)>10 THEN
      (SELECT jsonb_build_object('dateTo',date_to,'createdAt',created_at,'id',id)
       FROM limited ORDER BY date_to,created_at,id LIMIT 1) END)
  );
 END IF;

 IF p_action='context' THEN
  IF p_input ? 'month' THEN
   IF NOT (mem.role='agency_admin' AND mem.organization_kind='agency' OR mem.role='team_leader' AND mem.organization_kind='factory')
    THEN RAISE EXCEPTION 'Monthly report unavailable' USING ERRCODE='42501'; END IF;
   IF (p_input-ARRAY['organizationId','month'])<>'{}'::jsonb OR
     (p_input->>'month') IS NULL OR (p_input->>'month')!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'
    THEN RAISE EXCEPTION 'Invalid month' USING ERRCODE='22023'; END IF;
   firstday=((p_input->>'month')||'-01')::date;
   lastday=(firstday+interval '1 month'-interval '1 day')::date;
  ELSIF p_input ? 'archive' THEN
   IF mem.role<>'team_leader' OR mem.organization_kind<>'factory'
    THEN RAISE EXCEPTION 'Receipt scope unavailable' USING ERRCODE='42501'; END IF;
   IF (p_input-ARRAY['organizationId','archive'])<>'{}'::jsonb OR (p_input->>'archive') IS DISTINCT FROM 'none'
    THEN RAISE EXCEPTION 'Invalid context scope' USING ERRCODE='22023'; END IF;
  END IF;$to0$);
 d:=replace(d,$from1$'factoryAdminRead',mem.role='factory_admin',$from1$,$to1$'factoryAdminRead',mem.role='factory_admin','scopeMonth',p_input->>'month','archiveOmitted',COALESCE(p_input->>'archive'='none',false),$to1$);
 d:=replace(d,$from2$WHERE s.cancelled_at IS NULL AND s.agency_id=org$from2$,$to2$WHERE s.cancelled_at IS NULL AND s.agency_id=org
         AND (firstday IS NULL OR s.local_date BETWEEN firstday AND lastday)$to2$);
 d:=replace(d,$from3$WHERE s.cancelled_at IS NULL AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w WHERE w.worksite_id=s.worksite_id)$from3$,$to3$WHERE s.cancelled_at IS NULL AND (firstday IS NULL OR s.local_date BETWEEN firstday AND lastday) AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w WHERE w.worksite_id=s.worksite_id)$to3$);
 d:=replace(d,$from4$'archive',COALESCE((SELECT jsonb_agg$from4$,$to4$'archive',CASE WHEN p_input->>'archive'='none' THEN '[]'::jsonb ELSE COALESCE((SELECT jsonb_agg$to4$);
 d:=replace(d,$from5$ ) OR mem.role='agency_admin' AND c.agency_id=org OR mem.role='team_leader' AND c.leader_membership_id=mem.id AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.worksite_id JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE w.worksite_id=c.worksite_id AND g.organization_id=c.agency_id AND g.state='active' AND a.state='active')),'[]'));$from5$,$to5$ ) OR mem.role='agency_admin' AND c.agency_id=org AND (firstday IS NULL OR c.date_to>=firstday AND c.date_from<=lastday) OR mem.role='team_leader' AND c.leader_membership_id=mem.id AND (firstday IS NULL OR c.date_to>=firstday AND c.date_from<=lastday) AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.worksite_id JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE w.worksite_id=c.worksite_id AND g.organization_id=c.agency_id AND g.state='active' AND a.state='active')),'[]') END);$to5$);
 d:=replace(d,$from6$  RETURN jsonb_build_object('id',sheet.id,'snapshot',CASE WHEN mem.role='agency_admin' THEN COALESCE((SELECT x.reconciled_snapshot FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=sheet.id AND x.agency_id=org),sheet.snapshot) ELSE sheet.snapshot END);$from6$,$to6$  RETURN jsonb_build_object('id',sheet.id,'snapshot',CASE WHEN mem.role='agency_admin' THEN COALESCE((SELECT x.reconciled_snapshot FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=sheet.id AND x.agency_id=org),sheet.snapshot) ELSE sheet.snapshot END)
   || CASE WHEN mem.role='agency_admin' THEN jsonb_build_object(
    'agencyApproval',(SELECT CASE WHEN x.approved_at IS NULL THEN 'pending' ELSE 'approved' END
      FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=sheet.id AND x.agency_id=org),
    'reconcileRows',CASE WHEN EXISTS(SELECT 1 FROM timeax_core.factory_receipt_agency_approvals x
      WHERE x.receipt_id=sheet.id AND x.agency_id=org AND x.approved_at IS NULL)
      THEN timeax_core.factory_receipt_reconcile_ids(sheet.snapshot,sheet.created_at,sheet.worksite_id) ELSE '[]'::jsonb END)
   ELSE '{}'::jsonb END;$to6$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'3ab06d9fac7358ce9cd1c3abb75272fd55014a9ff52d510567a58be113a5cfda'
 THEN RAISE EXCEPTION 'Unexpected paged factory timecards definition';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'3ab06d9fac7358ce9cd1c3abb75272fd55014a9ff52d510567a58be113a5cfda'
 THEN RAISE EXCEPTION 'Unexpected paged factory timecards fingerprint';END IF;
END
$migration$;

DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO prior FROM pg_temp.receipt_page_role_lease;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   CASE WHEN prior.admin_option THEN 'TRUE' ELSE 'FALSE' END,CASE WHEN prior.inherit_option THEN 'TRUE' ELSE 'FALSE' END,CASE WHEN prior.set_option THEN 'TRUE' ELSE 'FALSE' END);
 END IF;
END
$restore$;
COMMIT;
