-- Agency returns a pending immutable foreman delivery to its original sender.
-- Apply only after the paged worker/context RPC and monthly guard predecessors.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';

DO $check$
BEGIN
 IF current_user<>'postgres'
  OR (SELECT proowner FROM pg_proc WHERE oid='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure)<>'timeax_factory_timecards_owner'::regrole
  OR (SELECT proowner FROM pg_proc WHERE oid='timeax_core.guard_factory_monthly_publication()'::regprocedure)<>'postgres'::regrole
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'e42dda16f6ab043fbb3a9ca70c703ed5875a85a52565878465c5fca19dee2e99'
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_core.guard_factory_monthly_publication()'::regprocedure),'UTF8')),'hex')<>'393719d64c61d5eb7cbd3da3dc577261021b79676cd824d055b039a93fcc99f6'
  THEN RAISE EXCEPTION 'Unexpected factory timesheet return predecessor'; END IF;
END $check$;

-- Return only pending deliveries. The immutable receipt still carries its original rows.
CREATE TABLE timeax_core.factory_receipt_returns(
 receipt_id uuid PRIMARY KEY REFERENCES timeax_core.received_factory_timecards(id) ON DELETE CASCADE,
 agency_id uuid NOT NULL,
 worksite_id uuid NOT NULL,
 foreman_membership_id uuid NOT NULL,
 returned_by uuid NOT NULL,
 returned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500 AND reason !~ '[[:cntrl:]\u202a-\u202e\u2066-\u2069]' AND length(btrim(reason))>0)
);
CREATE INDEX factory_receipt_returns_foreman ON timeax_core.factory_receipt_returns(foreman_membership_id,returned_at DESC,receipt_id);
ALTER TABLE timeax_core.factory_receipt_returns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.factory_receipt_returns FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_payroll_login;
GRANT SELECT ON timeax_core.factory_receipt_returns TO timeax_factory_timecards_owner;
CREATE POLICY factory_receipt_returns_read ON timeax_core.factory_receipt_returns FOR SELECT TO timeax_factory_timecards_owner USING (true);

-- Distinguish an active delivery from a returned one. A returned shift remains
-- reserved to its original sender, even if its business date changes.
CREATE FUNCTION timeax_core.factory_return_shift_available(p_site uuid,p_agency uuid,p_day date,p_shift uuid,p_foreman uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $fn$
 SELECT NOT EXISTS(
  SELECT 1 FROM timeax_core.received_factory_timecards c
  LEFT JOIN timeax_core.factory_receipt_returns r ON r.receipt_id=c.id
  WHERE c.worksite_id=p_site AND c.agency_id=p_agency
    AND ((c.leader_membership_id IS NULL AND p_day BETWEEN c.date_from AND c.date_to)
      OR p_shift IS NOT NULL AND (p_day BETWEEN c.date_from AND c.date_to OR r.receipt_id IS NOT NULL) AND c.snapshot->'rows' @> jsonb_build_array(jsonb_build_object('id',p_shift)))
    AND (r.receipt_id IS NULL OR p_foreman IS NOT NULL AND r.foreman_membership_id<>p_foreman)
 );
$fn$;
REVOKE ALL ON FUNCTION timeax_core.factory_return_shift_available(uuid,uuid,date,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_payroll_login;
GRANT EXECUTE ON FUNCTION timeax_core.factory_return_shift_available(uuid,uuid,date,uuid,uuid) TO timeax_factory_timecards_owner;

CREATE FUNCTION timeax_core.return_pending_factory_receipt(p_org uuid,p_actor uuid,p_receipt uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $fn$
DECLARE delivery timeax_core.received_factory_timecards%ROWTYPE; approved timestamptz; already text;
BEGIN
 IF p_reason IS NULL OR p_reason<>btrim(p_reason) OR char_length(p_reason) NOT BETWEEN 1 AND 500 OR
   p_reason~'[[:cntrl:]\u202a-\u202e\u2066-\u2069]' THEN RAISE EXCEPTION 'Invalid return reason' USING ERRCODE='22023';END IF;
 SELECT * INTO delivery FROM timeax_core.received_factory_timecards WHERE id=p_receipt AND agency_id=p_org;
 IF NOT FOUND THEN RAISE EXCEPTION 'Own receipt required' USING ERRCODE='42501';END IF;
 -- The send/correction path takes site first; approvals take the receipt then
 -- the same monthly lock. Take the same locks in the same order.
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||delivery.worksite_id,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-receipt-approval/'||delivery.id,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-monthly-payroll/'||p_org,0));
 SELECT r.reason INTO already FROM timeax_core.factory_receipt_returns r WHERE r.receipt_id=delivery.id;
 IF FOUND THEN
  IF already IS DISTINCT FROM p_reason THEN RAISE EXCEPTION 'Timesheet already returned' USING ERRCODE='23505';END IF;
  RETURN jsonb_build_object('ok',true,'receiptId',delivery.id,'status','returned');
 END IF;
 SELECT a.approved_at INTO approved FROM timeax_core.factory_receipt_agency_approvals a
 WHERE a.receipt_id=delivery.id AND a.agency_id=p_org;
 IF NOT FOUND OR approved IS NOT NULL OR delivery.leader_membership_id IS NULL
  THEN RAISE EXCEPTION 'Only pending deliveries can be returned' USING ERRCODE='23505';END IF;
 PERFORM 1 FROM timeax_core.worksites w
  JOIN timeax_core.organizations o ON o.id=w.owner_organization_id AND o.kind='factory' AND o.state='active'
  JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.id AND g.organization_id=p_org AND g.state='active'
  JOIN timeax_core.memberships m ON m.organization_id=o.id AND m.id=delivery.leader_membership_id AND m.role='team_leader' AND m.state='active'
  JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
  JOIN timeax_core.worksite_membership_grants lg ON lg.worksite_id=w.id AND lg.organization_id=o.id AND lg.membership_id=m.id
    AND lg.state='active' AND lg.valid_from<=statement_timestamp() AND (lg.valid_until IS NULL OR lg.valid_until>statement_timestamp())
  WHERE w.id=delivery.worksite_id AND w.active FOR SHARE OF w,o,g,m,i,lg;
 IF NOT FOUND THEN RAISE EXCEPTION 'Original foreman no longer assigned' USING ERRCODE='23505';END IF;
 IF EXISTS(
  SELECT 1 FROM jsonb_array_elements(delivery.snapshot->'rows') j
  JOIN timeax_core.payroll_drafts d ON d.agency_id=p_org AND d.kind='factory' AND d.member_id=(j->>'membershipId')::uuid
  JOIN timeax_core.payroll_publications p ON p.id=d.id
  WHERE (j#>>'{data,localDate}')::date BETWEEN (d.source->>'dateFrom')::date AND (d.source->>'dateTo')::date
 ) THEN RAISE EXCEPTION 'Factory payroll already issued for this month; correction required' USING ERRCODE='23505';END IF;
 INSERT INTO timeax_core.factory_receipt_returns(receipt_id,agency_id,worksite_id,foreman_membership_id,returned_by,reason)
 VALUES(delivery.id,p_org,delivery.worksite_id,delivery.leader_membership_id,p_actor,p_reason);
 -- This feature's state should not be lost if optional push infrastructure fails.
 BEGIN
  PERFORM timeax_push.enqueue_notification(delivery.leader_membership_id);
 EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'Timeax optional factory receipt return push unavailable (SQLSTATE %)',SQLSTATE;
 END;
 RETURN jsonb_build_object('ok',true,'receiptId',delivery.id,'status','returned');
END
$fn$;
REVOKE ALL ON FUNCTION timeax_core.return_pending_factory_receipt(uuid,uuid,uuid,text)
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_payroll_login;
GRANT EXECUTE ON FUNCTION timeax_core.return_pending_factory_receipt(uuid,uuid,uuid,text) TO timeax_factory_timecards_owner;


CREATE TEMP TABLE receipt_return_role_lease ON COMMIT DROP AS
 SELECT m.admin_option,m.inherit_option,m.set_option FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 END IF;
END $lease$;

DO $rpc$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
BEGIN
 IF cardinality(string_to_array(d,$from$ IF p_action='receipt-history' THEN$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 0'; END IF;
 d:=replace(d,$from$ IF p_action='receipt-history' THEN$from$,$to$ IF p_action='return-receipt' THEN
  IF mem.role<>'agency_admin' OR mem.organization_kind<>'agency' THEN RAISE EXCEPTION 'Agency membership required' USING ERRCODE='42501';END IF;
  IF NOT (p_input ?& ARRAY['receiptId','organizationId','reason']) OR (p_input-ARRAY['receiptId','organizationId','reason'])<>'{}'::jsonb
    OR jsonb_typeof(p_input->'receiptId') IS DISTINCT FROM 'string' OR jsonb_typeof(p_input->'reason') IS DISTINCT FROM 'string'
    THEN RAISE EXCEPTION 'Invalid timesheet return' USING ERRCODE='22023';END IF;
  RETURN timeax_core.return_pending_factory_receipt(org,principal,(p_input->>'receiptId')::uuid,p_input->>'reason');
 END IF;

 IF p_action='receipt-history' THEN$to$);
 IF cardinality(string_to_array(d,$from$'agencyApproval',CASE WHEN a.receipt_id IS NULL THEN NULL
       WHEN a.approved_at IS NULL THEN 'pending' ELSE 'approved' END,
     'needsReconciliation',CASE WHEN a.receipt_id IS NOT NULL AND a.approved_at IS NULL$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 1'; END IF;
 d:=replace(d,$from$'agencyApproval',CASE WHEN a.receipt_id IS NULL THEN NULL
       WHEN a.approved_at IS NULL THEN 'pending' ELSE 'approved' END,
     'needsReconciliation',CASE WHEN a.receipt_id IS NOT NULL AND a.approved_at IS NULL$from$,$to$'agencyApproval',CASE WHEN ret.receipt_id IS NOT NULL THEN 'returned' WHEN a.receipt_id IS NULL THEN NULL
       WHEN a.approved_at IS NULL THEN 'pending' ELSE 'approved' END,'returnReason',ret.reason,'returnedAt',ret.returned_at,
     'needsReconciliation',CASE WHEN ret.receipt_id IS NULL AND a.receipt_id IS NOT NULL AND a.approved_at IS NULL$to$);
 IF cardinality(string_to_array(d,$from$    CROSS JOIN LATERAL (SELECT COALESCE(a.reconciled_snapshot,c.snapshot) AS doc) s$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 2'; END IF;
 d:=replace(d,$from$    CROSS JOIN LATERAL (SELECT COALESCE(a.reconciled_snapshot,c.snapshot) AS doc) s$from$,$to$    LEFT JOIN timeax_core.factory_receipt_returns ret ON ret.receipt_id=c.id AND ret.agency_id=c.agency_id
      AND (mem.role='agency_admin' OR mem.role='team_leader' AND ret.foreman_membership_id=mem.id)
    CROSS JOIN LATERAL (SELECT COALESCE(a.reconciled_snapshot,c.snapshot) AS doc) s$to$);
 IF cardinality(string_to_array(d,$from$AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,org,s.local_date,s.id)$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 3'; END IF;
 d:=replace(d,$from$AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,org,s.local_date,s.id)$from$,$to$AND timeax_core.factory_return_shift_available(s.worksite_id,org,s.local_date,s.id,NULL)$to$);
 IF cardinality(string_to_array(d,$from$'shifts',CASE WHEN mem.role IN ('team_leader','worker','factory_admin')$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 4'; END IF;
 d:=replace(d,$from$'shifts',CASE WHEN mem.role IN ('team_leader','worker','factory_admin')$from$,$to$'returnedReceipts',CASE WHEN mem.role='team_leader' THEN COALESCE((SELECT jsonb_agg(z.notice ORDER BY z.returned_at DESC,z.receipt_id)
   FROM (SELECT ret.returned_at,ret.receipt_id,jsonb_build_object('id',r.id,'worksiteId',r.worksite_id,'agencyId',r.agency_id,
     'dateFrom',r.date_from,'dateTo',r.date_to,'returnReason',ret.reason,'returnedAt',ret.returned_at) AS notice
    FROM timeax_core.factory_receipt_returns ret JOIN timeax_core.received_factory_timecards r ON r.id=ret.receipt_id
    JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=r.worksite_id AND g.organization_id=r.agency_id AND g.state='active'
    JOIN timeax_core.organizations o ON o.id=r.agency_id AND o.kind='agency' AND o.state='active'
    WHERE ret.foreman_membership_id=mem.id AND r.leader_membership_id=mem.id
      AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w WHERE w.worksite_id=r.worksite_id)
      AND EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s WHERE s.worksite_id=r.worksite_id AND s.agency_id=r.agency_id
       AND s.cancelled_at IS NULL AND r.snapshot->'rows' @> jsonb_build_array(jsonb_build_object('id',s.id))
       AND timeax_core.factory_return_shift_available(s.worksite_id,s.agency_id,s.local_date,s.id,mem.id))
    ORDER BY ret.returned_at DESC,ret.receipt_id LIMIT 10) z),'[]'::jsonb) ELSE '[]'::jsonb END,
  'shifts',CASE WHEN mem.role IN ('team_leader','worker','factory_admin')$to$);
 IF cardinality(string_to_array(d,$from$'sent',timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id),$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 5'; END IF;
 d:=replace(d,$from$'sent',timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id),$from$,$to$'sent',CASE WHEN mem.role='team_leader' THEN NOT timeax_core.factory_return_shift_available(s.worksite_id,s.agency_id,s.local_date,s.id,mem.id)
      ELSE timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id) END,$to$);
 IF cardinality(string_to_array(d,$from$'leaderCanCorrect',mem.role='team_leader' AND NOT (s.data ? 'nfcForemanProposal') AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending' AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 6'; END IF;
 d:=replace(d,$from$'leaderCanCorrect',mem.role='team_leader' AND NOT (s.data ? 'nfcForemanProposal') AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending' AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)$from$,$to$'leaderCanCorrect',mem.role='team_leader' AND NOT (s.data ? 'nfcForemanProposal') AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending' AND timeax_core.factory_return_shift_available(s.worksite_id,s.agency_id,s.local_date,s.id,mem.id)$to$);
 IF cardinality(string_to_array(d,$from$'reconcileRows',CASE WHEN mem.role='agency_admin' AND EXISTS(SELECT 1 FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=c.id AND x.agency_id=org AND x.approved_at IS NULL)$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 7'; END IF;
 d:=replace(d,$from$'reconcileRows',CASE WHEN mem.role='agency_admin' AND EXISTS(SELECT 1 FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=c.id AND x.agency_id=org AND x.approved_at IS NULL)$from$,$to$'reconcileRows',CASE WHEN ret.receipt_id IS NULL AND mem.role='agency_admin' AND EXISTS(SELECT 1 FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=c.id AND x.agency_id=org AND x.approved_at IS NULL)$to$);
 IF cardinality(string_to_array(d,$from$'agencyApproval',CASE WHEN mem.role='agency_admin' THEN (SELECT CASE WHEN x.approved_at IS NULL THEN 'pending' ELSE 'approved' END FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=c.id AND x.agency_id=org) END,'leaderMembershipId',CASE WHEN mem.role='team_leader' THEN c.leader_membership_id END) ORDER BY c.created_at DESC) FROM timeax_core.received_factory_timecards c$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 8'; END IF;
 d:=replace(d,$from$'agencyApproval',CASE WHEN mem.role='agency_admin' THEN (SELECT CASE WHEN x.approved_at IS NULL THEN 'pending' ELSE 'approved' END FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=c.id AND x.agency_id=org) END,'leaderMembershipId',CASE WHEN mem.role='team_leader' THEN c.leader_membership_id END) ORDER BY c.created_at DESC) FROM timeax_core.received_factory_timecards c$from$,$to$'agencyApproval',CASE WHEN ret.receipt_id IS NOT NULL THEN 'returned' WHEN mem.role='agency_admin' THEN (SELECT CASE WHEN x.approved_at IS NULL THEN 'pending' ELSE 'approved' END FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=c.id AND x.agency_id=org) END,
    'returnReason',ret.reason,'returnedAt',ret.returned_at,'leaderMembershipId',CASE WHEN mem.role='team_leader' THEN c.leader_membership_id END) ORDER BY c.created_at DESC) FROM timeax_core.received_factory_timecards c
    LEFT JOIN timeax_core.factory_receipt_returns ret ON ret.receipt_id=c.id AND ret.agency_id=c.agency_id
     AND (mem.role='agency_admin' OR mem.role='team_leader' AND ret.foreman_membership_id=mem.id)$to$);
 IF cardinality(string_to_array(d,$from$SELECT approved_at,reconciled_snapshot INTO agency_approved_at,receipt_snapshot FROM$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 9'; END IF;
 d:=replace(d,$from$SELECT approved_at,reconciled_snapshot INTO agency_approved_at,receipt_snapshot FROM$from$,$to$IF EXISTS(SELECT 1 FROM timeax_core.factory_receipt_returns ret WHERE ret.receipt_id=sheet.id AND ret.agency_id=org)
    THEN RAISE EXCEPTION 'Timesheet returned for recheck' USING ERRCODE='23505';END IF;
   SELECT approved_at,reconciled_snapshot INTO agency_approved_at,receipt_snapshot FROM$to$);
 IF cardinality(string_to_array(d,$from$|| CASE WHEN mem.role='agency_admin' THEN jsonb_build_object(
    'agencyApproval',(SELECT CASE WHEN x.approved_at IS NULL THEN 'pending' ELSE 'approved' END
      FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=sheet.id AND x.agency_id=org),$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 10'; END IF;
 d:=replace(d,$from$|| CASE WHEN mem.role='agency_admin' THEN jsonb_build_object(
    'agencyApproval',(SELECT CASE WHEN x.approved_at IS NULL THEN 'pending' ELSE 'approved' END
      FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=sheet.id AND x.agency_id=org),$from$,$to$|| COALESCE((SELECT jsonb_build_object('agencyApproval','returned','returnReason',ret.reason,'returnedAt',ret.returned_at,'reconcileRows','[]'::jsonb)
      FROM timeax_core.factory_receipt_returns ret WHERE ret.receipt_id=sheet.id AND ret.agency_id=sheet.agency_id
       AND (mem.role='agency_admin' OR mem.role='team_leader' AND ret.foreman_membership_id=mem.id)),
    CASE WHEN mem.role='agency_admin' THEN jsonb_build_object(
    'agencyApproval',(SELECT CASE WHEN x.approved_at IS NULL THEN 'pending' ELSE 'approved' END
      FROM timeax_core.factory_receipt_agency_approvals x WHERE x.receipt_id=sheet.id AND x.agency_id=org),$to$);
 IF cardinality(string_to_array(d,$from$ELSE '{}'::jsonb END;

 END IF;

 site_id=$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 11'; END IF;
 d:=replace(d,$from$ELSE '{}'::jsonb END;

 END IF;

 site_id=$from$,$to$ELSE '{}'::jsonb END);

 END IF;

 site_id=$to$);
 IF cardinality(string_to_array(d,$from$NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id)$from$))<>3
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 12'; END IF;
 d:=replace(d,$from$NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id)$from$,$to$timeax_core.factory_return_shift_available(site_id,agency,s.local_date,s.id,mem.id)$to$);
 IF cardinality(string_to_array(d,$from$IF timeax_core.factory_receipt_locks_shift(site_id,entry.agency_id,entry.local_date,entry.id) THEN RAISE EXCEPTION 'Shift sent' USING ERRCODE='P0001';END IF;$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 13'; END IF;
 d:=replace(d,$from$IF timeax_core.factory_receipt_locks_shift(site_id,entry.agency_id,entry.local_date,entry.id) THEN RAISE EXCEPTION 'Shift sent' USING ERRCODE='P0001';END IF;$from$,$to$IF (CASE WHEN leader THEN NOT timeax_core.factory_return_shift_available(site_id,entry.agency_id,entry.local_date,entry.id,mem.id)
       ELSE timeax_core.factory_receipt_locks_shift(site_id,entry.agency_id,entry.local_date,entry.id) END)
     THEN RAISE EXCEPTION 'Shift sent' USING ERRCODE='P0001';END IF;$to$);
 IF cardinality(string_to_array(d,$from$IF timeax_core.factory_receipt_locks_shift(site_id,worker.organization_id,day,entry.id) THEN RAISE EXCEPTION 'Period sent' USING ERRCODE='P0001';END IF;$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return rpc anchor 14'; END IF;
 d:=replace(d,$from$IF timeax_core.factory_receipt_locks_shift(site_id,worker.organization_id,day,entry.id) THEN RAISE EXCEPTION 'Period sent' USING ERRCODE='P0001';END IF;$from$,$to$IF leader AND entry.id IS NOT NULL AND date_trunc('month',day::timestamp)<>date_trunc('month',entry.local_date::timestamp)
      AND EXISTS(SELECT 1 FROM timeax_core.factory_receipt_returns ret
       JOIN timeax_core.received_factory_timecards returned ON returned.id=ret.receipt_id
       WHERE ret.foreman_membership_id=mem.id AND ret.worksite_id=site_id AND ret.agency_id=entry.agency_id
        AND returned.snapshot->'rows' @> jsonb_build_array(jsonb_build_object('id',entry.id)))
      THEN RAISE EXCEPTION 'Returned shift must stay in its payroll month' USING ERRCODE='23505';END IF;
    IF (CASE WHEN leader THEN NOT timeax_core.factory_return_shift_available(site_id,worker.organization_id,day,entry.id,mem.id)
      ELSE timeax_core.factory_receipt_locks_shift(site_id,worker.organization_id,day,entry.id) END)
     THEN RAISE EXCEPTION 'Period sent' USING ERRCODE='P0001';END IF;$to$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'a21cbc11d469c6179aab37e64c4398c7a4817e59bbd4cd25dac8170705a62dd3'
 THEN RAISE EXCEPTION 'Unexpected factory timesheet return rpc result'; END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'a21cbc11d469c6179aab37e64c4398c7a4817e59bbd4cd25dac8170705a62dd3'
 THEN RAISE EXCEPTION 'Unexpected persisted timesheet return rpc result'; END IF;
END $rpc$;

DO $guard$
DECLARE
 target constant regprocedure:='timeax_core.guard_factory_monthly_publication()'::regprocedure;
 d text:=pg_get_functiondef(target);
BEGIN
 IF cardinality(string_to_array(d,$from$WHERE c.worksite_id=s.worksite_id AND c.agency_id=s.agency_id AND s.local_date BETWEEN c.date_from AND c.date_to
       AND (c.leader_membership_id IS NULL OR c.snapshot->'rows' @> jsonb_build_array(jsonb_build_object('id',s.id)))$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return guard anchor 0'; END IF;
 d:=replace(d,$from$WHERE c.worksite_id=s.worksite_id AND c.agency_id=s.agency_id AND s.local_date BETWEEN c.date_from AND c.date_to
       AND (c.leader_membership_id IS NULL OR c.snapshot->'rows' @> jsonb_build_array(jsonb_build_object('id',s.id)))$from$,$to$WHERE c.worksite_id=s.worksite_id AND c.agency_id=s.agency_id AND s.local_date BETWEEN c.date_from AND c.date_to
       AND NOT EXISTS(SELECT 1 FROM timeax_core.factory_receipt_returns ret WHERE ret.receipt_id=c.id)
       AND (c.leader_membership_id IS NULL OR c.snapshot->'rows' @> jsonb_build_array(jsonb_build_object('id',s.id)))$to$);
 IF cardinality(string_to_array(d,$from$WHERE r.agency_id=new_org AND a.approved_at IS NULL AND r.date_from<=last_day AND r.date_to>=first_day$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected receipt return guard anchor 1'; END IF;
 d:=replace(d,$from$WHERE r.agency_id=new_org AND a.approved_at IS NULL AND r.date_from<=last_day AND r.date_to>=first_day$from$,$to$WHERE r.agency_id=new_org AND a.approved_at IS NULL AND r.date_from<=last_day AND r.date_to>=first_day
    AND NOT EXISTS(SELECT 1 FROM timeax_core.factory_receipt_returns ret WHERE ret.receipt_id=r.id)$to$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'d60008a2868eb10726a9eaeebb700918762f24cbb6033bfa9777fbbeb61bb32e'
 THEN RAISE EXCEPTION 'Unexpected factory timesheet return guard result'; END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'d60008a2868eb10726a9eaeebb700918762f24cbb6033bfa9777fbbeb61bb32e'
 THEN RAISE EXCEPTION 'Unexpected persisted timesheet return guard result'; END IF;
END $guard$;

-- Keep non-foreman callers locked if a returned shift is corrected to a different
-- day inside the same payroll month. Existing helper permissions remain intact.
DO $lock_shift$
DECLARE
 target constant regprocedure:='timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid)'::regprocedure;
 d text:=pg_get_functiondef(target);
BEGIN
 IF (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_factory_timecards_owner'::regrole
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'b7e783f471be5ec6b65ed488e9a6fc6c35f2d72c0187605dad21f718a3332c4b' THEN
  RAISE EXCEPTION 'Unexpected factory shift lock predecessor'; END IF;
 d:=replace(d,$from$  WHERE c.worksite_id=p_site AND c.agency_id=p_agency AND p_day BETWEEN c.date_from AND c.date_to$from$,$to$  WHERE c.worksite_id=p_site AND c.agency_id=p_agency
    AND (p_day BETWEEN c.date_from AND c.date_to OR EXISTS(
      SELECT 1 FROM timeax_core.factory_receipt_returns ret WHERE ret.receipt_id=c.id AND ret.agency_id=c.agency_id))$to$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'5206fe290df3f3750972a343718ae87b2a2b0b96a8413e7cbd3a1a85460f572b' THEN
  RAISE EXCEPTION 'Unexpected factory shift lock result';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'5206fe290df3f3750972a343718ae87b2a2b0b96a8413e7cbd3a1a85460f572b' THEN
  RAISE EXCEPTION 'Unexpected persisted factory shift lock result';END IF;
END $lock_shift$;

DO $restore$
DECLARE prior record; current_options record;
BEGIN
 SELECT * INTO prior FROM pg_temp.receipt_return_role_lease;
 SELECT m.admin_option,m.inherit_option,m.set_option INTO current_options FROM pg_auth_members m
 WHERE m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
 IF prior IS NOT DISTINCT FROM current_options THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $restore$;
COMMIT;
