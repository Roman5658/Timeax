-- Separate direct factory workers' timekeeping and cabinet-only payslips. Apply after private own-staff foremen scope.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
DO $pre$
DECLARE target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
BEGIN
 IF current_user<>'postgres'
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_factory_timecards_owner'::regrole
  OR encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'64be99398d235b538af6c90c567c0892e790406fa091b64c92d1eb8ff1801e84'
  OR to_regprocedure('timeax_core.leader_is_own_staff(uuid)') IS NULL
 THEN RAISE EXCEPTION 'Unexpected Timeax factory own-staff predecessor';END IF;
END $pre$;

-- These tables serve factory employee memberships only; never join to or write the agency payroll/delivery ledger.
CREATE TABLE timeax_core.factory_own_staff_shifts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), factory_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 worksite_id uuid NOT NULL, member_id uuid NOT NULL, work_day date NOT NULL, started_at timestamptz NOT NULL, ended_at timestamptz NOT NULL,
 data jsonb NOT NULL, source text NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','nfc')), status text NOT NULL CHECK(status IN ('pending','approved','cancelled')), revision integer NOT NULL CHECK(revision>0),
 CHECK(ended_at>started_at)
);
CREATE INDEX factory_own_staff_shifts_month ON timeax_core.factory_own_staff_shifts(factory_id,work_day,member_id);
CREATE TABLE timeax_core.factory_own_staff_deliveries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), factory_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 worksite_id uuid NOT NULL, leader_id uuid NOT NULL, month date NOT NULL, snapshot jsonb NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','returned')),
 revision integer NOT NULL DEFAULT 1, reason text, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX factory_own_staff_deliveries_page ON timeax_core.factory_own_staff_deliveries(factory_id,created_at DESC,id DESC);
CREATE TABLE timeax_core.factory_own_staff_delivery_locks(
 shift_id uuid PRIMARY KEY REFERENCES timeax_core.factory_own_staff_shifts(id) ON DELETE CASCADE,
 delivery_id uuid NOT NULL REFERENCES timeax_core.factory_own_staff_deliveries(id) ON DELETE CASCADE
);
CREATE INDEX factory_own_staff_delivery_locks_delivery ON timeax_core.factory_own_staff_delivery_locks(delivery_id);
CREATE TABLE timeax_core.factory_own_staff_sheets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), factory_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 month date NOT NULL, snapshot jsonb NOT NULL, digest text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(factory_id,month,digest)
);
CREATE INDEX factory_own_staff_sheets_page ON timeax_core.factory_own_staff_sheets(factory_id,created_at DESC,id DESC);
CREATE TABLE timeax_core.factory_own_staff_payslips(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), factory_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 month date NOT NULL, member_id uuid NOT NULL, sheet_id uuid NOT NULL REFERENCES timeax_core.factory_own_staff_sheets(id) ON DELETE CASCADE,
 rate_cents integer NOT NULL CHECK(rate_cents BETWEEN 1 AND 1000000), deductions jsonb NOT NULL,
 paid_minutes integer NOT NULL CHECK(paid_minutes>0), gross_cents bigint NOT NULL, net_cents bigint NOT NULL, deduction_cents bigint NOT NULL,
 revision integer NOT NULL CHECK(revision>0), issued_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(factory_id,month,member_id), CHECK(gross_cents=net_cents+deduction_cents AND net_cents>=0)
);
CREATE INDEX factory_own_staff_payslips_page ON timeax_core.factory_own_staff_payslips(factory_id,issued_at DESC,id DESC) WHERE issued_at IS NOT NULL;
CREATE TABLE timeax_core.factory_own_staff_operations(
 factory_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, action text NOT NULL, input jsonb NOT NULL, result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(factory_id,actor_id,operation_id)
);
DO $private$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['factory_own_staff_shifts','factory_own_staff_deliveries','factory_own_staff_delivery_locks','factory_own_staff_sheets',
    'factory_own_staff_payslips','factory_own_staff_operations'] LOOP
  EXECUTE format('ALTER TABLE timeax_core.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE timeax_core.%I FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_factory_timecards_owner',t);
 END LOOP;
END $private$;

CREATE FUNCTION timeax_core.factory_own_staff_shift_json(s timeax_core.factory_own_staff_shifts) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $fn$
 SELECT jsonb_build_object('organizationId',s.factory_id,'id',s.id,'worksiteId',s.worksite_id,'membershipId',s.member_id,
  'revision',s.revision,'status',s.status,'source',s.source,'data',s.data);
$fn$;
CREATE FUNCTION timeax_core.factory_own_staff_pay_json(s timeax_core.factory_own_staff_payslips) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $fn$
 SELECT jsonb_build_object('organizationId',s.factory_id,'id',s.id,'month',to_char(s.month,'YYYY-MM'),'workerId',s.member_id,
  'sheetId',s.sheet_id,'rateCents',s.rate_cents,'deductions',s.deductions,'paidMinutes',s.paid_minutes,'grossCents',s.gross_cents,
  'netCents',s.net_cents,'deductionCents',s.deduction_cents,'revision',s.revision,'state',CASE WHEN s.issued_at IS NULL THEN 'draft' ELSE 'issued' END,
  'issuedAt',s.issued_at);
$fn$;
CREATE FUNCTION timeax_core.factory_own_staff_delivery_json(s timeax_core.factory_own_staff_deliveries) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $fn$
 SELECT s.snapshot||jsonb_build_object('id',s.id,'worksiteId',s.worksite_id,'leaderId',s.leader_id,
  'createdAt',s.created_at,'state',s.state,'revision',s.revision,'reason',s.reason);
$fn$;

-- Per-request roster/scoped proof is deliberately distinct from connected staffing.
CREATE FUNCTION timeax_core.factory_own_staff_assigned(p_org uuid,p_member uuid,p_site uuid,p_start timestamptz,p_end timestamptz) RETURNS boolean
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $fn$
 SELECT EXISTS(
  SELECT 1 FROM timeax_core.memberships m
  JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
  JOIN timeax_core.identity_issuers ii ON ii.issuer=i.issuer AND ii.active
  JOIN timeax_core.worksites w ON w.id=p_site AND w.owner_organization_id=p_org AND w.active
  JOIN timeax_core.worksite_membership_grants g ON g.worksite_id=w.id AND g.organization_id=p_org AND g.membership_id=m.id
  WHERE m.id=p_member AND m.organization_id=p_org AND m.organization_kind='factory' AND m.role='worker' AND m.state='active'
   AND g.state='active' AND g.valid_from<=COALESCE(p_start,statement_timestamp())
   AND (g.valid_until IS NULL OR g.valid_until>=COALESCE(p_end,statement_timestamp()))
 );
$fn$;
CREATE FUNCTION timeax_core.factory_own_staff_report(p_org uuid,p_month date,p_workers uuid[],p_site uuid,p_leader uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $fn$
 WITH scoped AS MATERIALIZED(
  SELECT s.* FROM timeax_core.factory_own_staff_shifts s
  JOIN timeax_core.worksites w ON w.id=s.worksite_id AND w.owner_organization_id=p_org
  JOIN timeax_core.memberships m ON m.id=s.member_id AND m.organization_id=p_org AND m.organization_kind='factory' AND m.role='worker'
  WHERE s.factory_id=p_org AND s.work_day>=p_month AND s.work_day<(p_month+interval '1 month')::date AND s.status<>'cancelled'
   AND (p_workers IS NULL OR s.member_id=ANY(p_workers))
   AND (p_site IS NULL OR s.worksite_id=p_site)
   AND (p_leader IS NULL OR timeax_core.leader_team_has_worker(p_leader,s.member_id,s.worksite_id)
       AND NOT EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_delivery_locks l WHERE l.shift_id=s.id)
       AND s.status='pending')
 ), approved AS MATERIALIZED(
  SELECT * FROM scoped WHERE ended_at<=statement_timestamp() AND (p_leader IS NOT NULL OR status='approved')
 ), doc AS (
  SELECT jsonb_build_object('organizationId',p_org,'month',to_char(p_month,'YYYY-MM'),
   'workerIds',COALESCE((SELECT jsonb_agg(DISTINCT member_id ORDER BY member_id) FROM scoped),'[]'),
   'rows',COALESCE((SELECT jsonb_agg(timeax_core.factory_own_staff_shift_json(s) ORDER BY a.work_day,a.started_at,a.id) FROM approved a JOIN timeax_core.factory_own_staff_shifts s ON s.id=a.id),'[]'),
   'paidMinutes',COALESCE((SELECT sum((data->>'paidMinutes')::int) FROM approved),0),
   'grossMinutes',COALESCE((SELECT sum((data->>'grossMinutes')::int) FROM approved),0),
   'pendingCount',(SELECT count(*) FROM scoped)-(SELECT count(*) FROM approved),
   'worksiteId',p_site) AS v
 )
 SELECT v||jsonb_build_object('digest',encode(sha256(convert_to(v::text,'UTF8')),'hex')) FROM doc;
$fn$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_shift_json(timeax_core.factory_own_staff_shifts),
 timeax_core.factory_own_staff_pay_json(timeax_core.factory_own_staff_payslips),timeax_core.factory_own_staff_delivery_json(timeax_core.factory_own_staff_deliveries),
 timeax_core.factory_own_staff_assigned(uuid,uuid,uuid,timestamptz,timestamptz),timeax_core.factory_own_staff_report(uuid,date,uuid[],uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_factory_timecards_owner;
CREATE FUNCTION timeax_core.factory_own_staff_action(p_org uuid,p_member uuid,p_role text,p_actor uuid,p_action text,p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $body$
DECLARE 
 admin boolean:=p_role='factory_admin'; leader boolean:=p_role='team_leader'; worker boolean:=p_role='worker';
 v_month date; v_site uuid; v_worker uuid; member_ids uuid[]; prior_shift timeax_core.factory_own_staff_shifts%ROWTYPE;
 delivery timeax_core.factory_own_staff_deliveries%ROWTYPE; sheet timeax_core.factory_own_staff_sheets%ROWTYPE; pay timeax_core.factory_own_staff_payslips%ROWTYPE; prior timeax_core.factory_own_staff_operations%ROWTYPE;
 v_nfc_site uuid; v_nfc_sites uuid[]:='{}'; v_nfc_state boolean;
 v_shift uuid; op uuid; starts timestamptz; ends timestamptz; workday date; span integer; break_mins integer; minutes integer; previous_day date; r_amount integer; gross bigint; deduct bigint; net bigint; out_doc jsonb; data_doc jsonb; verified_rows jsonb; selected_count int; cents numeric; action_kind text; after_time timestamptz; after_id uuid;
BEGIN
 IF NOT (admin OR leader OR worker) OR p_input->>'organizationId' IS DISTINCT FROM p_org::text
    OR leader AND NOT timeax_core.leader_is_own_staff(p_member)
 THEN RAISE EXCEPTION 'Direct factory staff only' USING ERRCODE='42501';END IF;
 IF p_input ? 'month' THEN
  IF jsonb_typeof(p_input->'month') IS DISTINCT FROM 'string' OR p_input->>'month'!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'
   THEN RAISE EXCEPTION 'Invalid own staff month' USING ERRCODE='22023';END IF;
  v_month:=((p_input->>'month')||'-01')::date;
 END IF;
 IF p_input ? 'worksiteId' THEN
  v_site:=(p_input->>'worksiteId')::uuid;
  IF NOT EXISTS(SELECT 1 FROM timeax_core.worksites w WHERE w.id=v_site AND w.owner_organization_id=p_org AND w.active)
   OR leader AND NOT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.worksite_id=v_site AND g.organization_id=p_org AND g.membership_id=p_member
    AND g.state='active' AND g.valid_from<=statement_timestamp() AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp()))
  THEN RAISE EXCEPTION 'Own assigned factory site required' USING ERRCODE='42501';END IF;
 END IF;

 IF p_action='own-staff-context' THEN
  IF v_month IS NULL OR (p_input-ARRAY['organizationId','month'])<>'{}'::jsonb
    THEN RAISE EXCEPTION 'Invalid own staff context' USING ERRCODE='22023';END IF;
  IF to_regprocedure('timeax_core.factory_own_staff_nfc_manual_off(uuid,uuid)') IS NOT NULL THEN
   FOR v_nfc_site IN SELECT w.id FROM timeax_core.worksites w WHERE w.owner_organization_id=p_org AND w.active AND
    (admin OR EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.worksite_id=w.id AND g.organization_id=p_org AND g.membership_id=p_member
      AND g.state='active' AND g.valid_from<=statement_timestamp() AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp()))) LOOP
    EXECUTE 'SELECT timeax_core.factory_own_staff_nfc_manual_off($1,$2)' INTO v_nfc_state USING p_org,v_nfc_site;
    IF v_nfc_state IS TRUE THEN v_nfc_sites:=array_append(v_nfc_sites,v_nfc_site);END IF;
   END LOOP;
  END IF;
  RETURN (
   WITH sites AS MATERIALIZED(SELECT w.id,w.name FROM timeax_core.worksites w WHERE w.owner_organization_id=p_org AND
    (admin OR EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g
      WHERE g.worksite_id=w.id AND g.organization_id=p_org AND g.membership_id=p_member AND g.state='active'
       AND g.valid_from<=statement_timestamp() AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp())))),
   assigned AS (
    SELECT m.id,COALESCE(n.display_name,'') AS name,jsonb_agg(DISTINCT w.id ORDER BY w.id) AS ids
    FROM sites w JOIN timeax_core.worksite_membership_grants g ON g.worksite_id=w.id AND g.organization_id=p_org
    JOIN timeax_core.memberships m ON m.id=g.membership_id AND m.organization_id=p_org AND m.organization_kind='factory' AND m.role='worker'
    LEFT JOIN timeax_core.member_display_names n ON n.membership_id=m.id AND n.organization_id=p_org
    WHERE (admin OR worker AND m.id=p_member OR leader AND timeax_core.leader_team_has_worker(p_member,m.id,w.id))
     AND timeax_core.factory_own_staff_assigned(p_org,m.id,w.id,NULL,NULL)
    GROUP BY m.id,n.display_name
   ), notices AS (
    SELECT d.id,d.worksite_id,d.month,d.leader_id,d.state,d.revision,d.created_at,d.reason
    FROM timeax_core.factory_own_staff_deliveries d WHERE d.factory_id=p_org AND d.month=v_month AND
      (admin OR leader AND d.leader_id=p_member AND EXISTS(SELECT 1 FROM sites w WHERE w.id=d.worksite_id))
    ORDER BY (d.state='pending') DESC,d.created_at DESC,d.id DESC LIMIT 10
   )
   SELECT jsonb_build_object('organizationId',p_org,'membershipId',p_member,'role',p_role,'month',to_char(v_month,'YYYY-MM'),'ownStaffEnabled',true,
    'sites',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'nfc',id=ANY(v_nfc_sites)) ORDER BY name,id) FROM sites),'[]'),
    'workers',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'worksiteIds',ids) ORDER BY name,id) FROM assigned),'[]'),
    'shifts',COALESCE((SELECT jsonb_agg(timeax_core.factory_own_staff_shift_json(s) ORDER BY s.work_day,s.started_at,s.id)
       FROM timeax_core.factory_own_staff_shifts s JOIN sites w ON w.id=s.worksite_id
       WHERE s.factory_id=p_org AND s.work_day>=v_month AND s.work_day<(v_month+interval '1 month')::date AND
        (admin OR worker AND s.member_id=p_member OR leader AND timeax_core.leader_team_has_worker(p_member,s.member_id,s.worksite_id))),'[]'),
    'drafts',COALESCE((SELECT jsonb_agg(timeax_core.factory_own_staff_pay_json(p) ORDER BY p.created_at,p.id)
       FROM timeax_core.factory_own_staff_payslips p WHERE admin AND p.factory_id=p_org AND p.month=v_month AND p.issued_at IS NULL),'[]'),
    'deliveries',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'worksiteId',worksite_id,'leaderId',leader_id,
       'month',to_char(month,'YYYY-MM'),'state',state,'revision',revision,'createdAt',created_at,'reason',reason)
       ORDER BY (state='pending') DESC,created_at DESC,id DESC) FROM notices),'[]'))
  );
 END IF;

 IF p_action IN ('own-staff-sheet-read','own-staff-payslip-read','own-staff-delivery-read') THEN
  IF NOT (p_input ? 'id') OR (p_input-ARRAY['organizationId','id'])<>'{}'::jsonb
   THEN RAISE EXCEPTION 'Invalid staff document lookup' USING ERRCODE='22023';END IF;
  IF p_action='own-staff-sheet-read' THEN
   IF NOT admin THEN RAISE EXCEPTION 'Own factory office required' USING ERRCODE='42501';END IF;
   SELECT * INTO sheet FROM timeax_core.factory_own_staff_sheets WHERE id=(p_input->>'id')::uuid AND factory_id=p_org;
   IF NOT FOUND THEN RAISE EXCEPTION 'Own timesheet required' USING ERRCODE='42501';END IF;
   RETURN sheet.snapshot||jsonb_build_object('id',sheet.id,'createdAt',sheet.created_at,'state','saved');
  ELSIF p_action='own-staff-delivery-read' THEN
   SELECT * INTO delivery FROM timeax_core.factory_own_staff_deliveries d WHERE d.id=(p_input->>'id')::uuid AND d.factory_id=p_org
    AND (admin OR leader AND d.leader_id=p_member AND EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g
     WHERE g.worksite_id=d.worksite_id AND g.organization_id=p_org AND g.membership_id=p_member AND g.state='active'
      AND g.valid_from<=statement_timestamp() AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp())));
   IF NOT FOUND THEN RAISE EXCEPTION 'Own delivery required' USING ERRCODE='42501';END IF;
   RETURN timeax_core.factory_own_staff_delivery_json(delivery);
  END IF;
  SELECT * INTO pay FROM timeax_core.factory_own_staff_payslips p WHERE p.id=(p_input->>'id')::uuid AND p.factory_id=p_org
   AND (admin OR worker AND p.member_id=p_member AND p.issued_at IS NOT NULL);
  IF NOT FOUND THEN RAISE EXCEPTION 'Own payslip required' USING ERRCODE='42501';END IF;
  RETURN timeax_core.factory_own_staff_pay_json(pay);
 END IF;

 IF p_action='own-staff-history' THEN
  action_kind:=p_input->>'kind';
  IF (p_input-ARRAY['organizationId','kind','month','before'])<>'{}'::jsonb OR action_kind IS NULL
    OR action_kind NOT IN ('timesheets','payslips','deliveries') THEN RAISE EXCEPTION 'Invalid staff history' USING ERRCODE='22023';END IF;
  IF NOT (admin OR worker AND action_kind='payslips' OR leader AND action_kind='deliveries')
   THEN RAISE EXCEPTION 'Own staff history required' USING ERRCODE='42501';END IF;
  IF p_input ? 'before' THEN
   after_time:=(p_input#>>'{before,createdAt}')::timestamptz; after_id:=(p_input#>>'{before,id}')::uuid;
   IF jsonb_typeof(p_input->'before') IS DISTINCT FROM 'object' OR ((p_input->'before')-ARRAY['createdAt','id'])<>'{}'::jsonb OR after_time IS NULL OR after_id IS NULL
    THEN RAISE EXCEPTION 'Invalid staff cursor' USING ERRCODE='22023';END IF;
  END IF;
  RETURN (WITH candidates AS (
    SELECT s.id,s.month,s.created_at,s.snapshot->'workerIds' AS ids,NULL::uuid AS member,NULL::uuid AS site,NULL::uuid AS sender,
     (s.snapshot->>'paidMinutes')::int AS minutes,'saved'::text AS state,NULL::int AS rev,NULL::text AS reason
    FROM timeax_core.factory_own_staff_sheets s WHERE action_kind='timesheets' AND s.factory_id=p_org
    UNION ALL
    SELECT p.id,p.month,p.issued_at,NULL,p.member_id,NULL,NULL,p.paid_minutes,'issued',p.revision,NULL
    FROM timeax_core.factory_own_staff_payslips p WHERE action_kind='payslips' AND p.factory_id=p_org AND p.issued_at IS NOT NULL
     AND (admin OR p.member_id=p_member)
    UNION ALL
    SELECT d.id,d.month,d.created_at,d.snapshot->'workerIds',NULL,d.worksite_id,d.leader_id,
     (d.snapshot->>'paidMinutes')::int,d.state,d.revision,d.reason
    FROM timeax_core.factory_own_staff_deliveries d WHERE action_kind='deliveries' AND d.factory_id=p_org
     AND (admin OR d.leader_id=p_member AND EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g
       WHERE g.worksite_id=d.worksite_id AND g.organization_id=p_org AND g.membership_id=p_member AND g.state='active'
       AND g.valid_from<=statement_timestamp() AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp())))
   ), picked AS MATERIALIZED(SELECT * FROM candidates q WHERE (v_month IS NULL OR q.month=v_month)
    AND (after_time IS NULL OR (q.created_at,q.id)<(after_time,after_id)) ORDER BY q.created_at DESC,q.id DESC LIMIT 11),
   limited AS MATERIALIZED(SELECT * FROM picked ORDER BY created_at DESC,id DESC LIMIT 10)
   SELECT jsonb_build_object('organizationId',p_org,'kind',action_kind,'items',COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,
    'month',to_char(month,'YYYY-MM'),'createdAt',created_at,'workerIds',ids,'workerId',member,'paidMinutes',limited.minutes,'state',state,
    'worksiteId',site,'leaderId',sender,'revision',rev,'reason',reason)) ORDER BY created_at DESC,id DESC) FROM limited),'[]'),
    'next',CASE WHEN (SELECT count(*) FROM picked)>10 THEN
      (SELECT jsonb_build_object('createdAt',created_at,'id',id) FROM limited ORDER BY created_at,id LIMIT 1) END));
 END IF;

 IF p_action IN ('own-staff-sheet-preview','own-staff-save-sheet','own-staff-delivery-preview','own-staff-send-sheet') THEN
  IF NOT (admin AND p_action IN ('own-staff-sheet-preview','own-staff-save-sheet') AND v_site IS NULL
      OR leader AND p_action IN ('own-staff-delivery-preview','own-staff-send-sheet') AND v_site IS NOT NULL)
   THEN RAISE EXCEPTION 'Staff timesheet access required' USING ERRCODE='42501';END IF;
  IF v_month IS NULL OR (p_input-ARRAY['organizationId','month','workerIds','worksiteId','operationId','expectedDigest'])<>'{}'::jsonb
   THEN RAISE EXCEPTION 'Invalid timesheet selection' USING ERRCODE='22023';END IF;
  IF p_input ? 'workerIds' THEN
   IF jsonb_typeof(p_input->'workerIds') IS DISTINCT FROM 'array'
    THEN RAISE EXCEPTION 'Select valid workers' USING ERRCODE='22023';END IF;
   selected_count:=jsonb_array_length(p_input->'workerIds');
   IF selected_count NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Select valid workers' USING ERRCODE='22023';END IF;
   SELECT array_agg(DISTINCT value::uuid ORDER BY value::uuid) INTO member_ids FROM jsonb_array_elements_text(p_input->'workerIds') AS e(value) WHERE value IS NOT NULL;
   IF COALESCE(cardinality(member_ids),0)<>selected_count THEN RAISE EXCEPTION 'Select unique workers' USING ERRCODE='22023';END IF;
   IF EXISTS(SELECT 1 FROM unnest(member_ids) g(id) WHERE NOT EXISTS(SELECT 1 FROM timeax_core.memberships m
      WHERE m.id=g.id AND m.organization_id=p_org AND m.organization_kind='factory' AND m.role='worker'
      AND (NOT leader OR timeax_core.leader_team_has_worker(p_member,m.id,v_site)))) THEN
    RAISE EXCEPTION 'Own assigned workers required' USING ERRCODE='42501';END IF;
  END IF;
  IF p_action IN ('own-staff-sheet-preview','own-staff-delivery-preview') THEN
   IF p_input ? 'operationId' OR p_input ? 'expectedDigest' THEN RAISE EXCEPTION 'Invalid preview' USING ERRCODE='22023';END IF;
   RETURN timeax_core.factory_own_staff_report(p_org,v_month,member_ids,v_site,CASE WHEN leader THEN p_member END);
  END IF;
 END IF;

 IF p_action IN ('own-staff-approve','own-staff-approve-delivery','own-staff-return-delivery','own-staff-save-payslip','own-staff-issue-payslip') AND NOT admin
 OR p_action='own-staff-cancel' AND NOT (admin OR leader)
 OR p_action NOT IN ('own-staff-record','own-staff-correct','own-staff-approve','own-staff-cancel','own-staff-save-sheet','own-staff-send-sheet',
   'own-staff-approve-delivery','own-staff-return-delivery','own-staff-save-payslip','own-staff-issue-payslip')
 THEN RAISE EXCEPTION 'Own staff action unavailable' USING ERRCODE='42501';END IF;

 op:=(p_input->>'operationId')::uuid;
 IF op IS NULL THEN RAISE EXCEPTION 'Own staff operation required' USING ERRCODE='22023';END IF;
 -- One narrow lock family, also used by the direct NFC writer. Mutations never lock or change agency rows.
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||p_org,0));
 SELECT * INTO prior FROM timeax_core.factory_own_staff_operations WHERE factory_id=p_org AND actor_id=p_actor AND operation_id=op;
 IF FOUND THEN
  IF prior.action<>p_action OR prior.input<>p_input THEN RAISE EXCEPTION 'Own staff operation differs' USING ERRCODE='23505';END IF;
  IF leader AND p_action IN ('own-staff-record','own-staff-correct','own-staff-cancel') AND
     NOT timeax_core.leader_team_has_worker(p_member,(prior.result->>'membershipId')::uuid,(prior.result->>'worksiteId')::uuid)
  THEN RAISE EXCEPTION 'Own worker assigned to foreman required' USING ERRCODE='42501';END IF;
  RETURN prior.result;
 END IF;

 IF p_action IN ('own-staff-record','own-staff-correct','own-staff-approve','own-staff-cancel') THEN
  IF p_action<>'own-staff-record' THEN
   SELECT * INTO prior_shift FROM timeax_core.factory_own_staff_shifts WHERE factory_id=p_org AND id=(p_input->>'id')::uuid;
   IF NOT FOUND OR prior_shift.status='cancelled'
     OR worker AND (p_member<>prior_shift.member_id OR prior_shift.status<>'pending' OR prior_shift.source<>'manual')
     OR leader AND NOT timeax_core.leader_team_has_worker(p_member,prior_shift.member_id,prior_shift.worksite_id)
   THEN RAISE EXCEPTION 'Own editable shift required' USING ERRCODE='42501';END IF;
   v_shift:=prior_shift.id;previous_day:=prior_shift.work_day;
   IF prior_shift.revision IS DISTINCT FROM (p_input->>'revision')::int THEN RAISE EXCEPTION 'Own shift changed' USING ERRCODE='23505';END IF;
   IF EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_delivery_locks l WHERE l.shift_id=v_shift)
    OR EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_payslips p WHERE p.factory_id=p_org AND p.member_id=prior_shift.member_id
      AND p.month=date_trunc('month',previous_day::timestamp)::date AND p.issued_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Own staff shift is already filed' USING ERRCODE='P0001';END IF;
  END IF;
  IF p_action IN ('own-staff-approve','own-staff-cancel') THEN
   IF (p_input-ARRAY['organizationId','id','revision','operationId','reason'])<>'{}'::jsonb
    OR p_action='own-staff-approve' AND (p_input ? 'reason' OR prior_shift.status<>'pending' OR prior_shift.ended_at>clock_timestamp())
    OR p_action='own-staff-cancel' AND COALESCE(char_length(btrim(p_input->>'reason')),0) NOT BETWEEN 2 AND 500
   THEN RAISE EXCEPTION 'Invalid own staff shift decision' USING ERRCODE='22023';END IF;
   UPDATE timeax_core.factory_own_staff_shifts SET status=CASE WHEN p_action='own-staff-approve' THEN 'approved' ELSE 'cancelled' END,
      revision=revision+1 WHERE id=v_shift RETURNING * INTO prior_shift;
   out_doc:=timeax_core.factory_own_staff_shift_json(prior_shift);
  ELSE
   IF (p_input-ARRAY['organizationId','worksiteId','workerId','operationId','data','id','revision','reason'])<>'{}'::jsonb OR v_site IS NULL
    OR p_action='own-staff-record' AND (p_input ? 'id' OR p_input ? 'revision' OR p_input ? 'reason')
    OR p_action='own-staff-correct' AND COALESCE(char_length(btrim(p_input->>'reason')),0) NOT BETWEEN 2 AND 500
    OR worker AND p_input ? 'workerId' OR NOT worker AND NOT (p_input ? 'workerId')
    THEN RAISE EXCEPTION 'Invalid direct shift input' USING ERRCODE='22023';END IF;
   v_worker:=CASE WHEN worker THEN p_member ELSE (p_input->>'workerId')::uuid END;
   data_doc:=p_input->'data';
   IF jsonb_typeof(data_doc) IS DISTINCT FROM 'object'
    OR NOT(data_doc ?& ARRAY['localDate','startAt','endAt','startTime','endTime','grossMinutes','paidMinutes','breakMinutes','breakStatus','breakTreatment','comment','timeZone'])
    OR (data_doc-ARRAY['localDate','startAt','endAt','startTime','endTime','grossMinutes','paidMinutes','breakMinutes','breakStatus','breakTreatment','comment','timeZone'])<>'{}'::jsonb
    OR data_doc->>'timeZone' IS DISTINCT FROM 'Europe/Warsaw' OR length(data_doc->>'comment')>500
    OR data_doc->>'breakTreatment' NOT IN ('paid','unpaid') OR data_doc->>'breakStatus' NOT IN ('taken','not-taken','not-reported')
   THEN RAISE EXCEPTION 'Invalid direct work interval' USING ERRCODE='22023';END IF;
   starts:=(data_doc->>'startAt')::timestamptz;ends:=(data_doc->>'endAt')::timestamptz;
   workday:=(data_doc->>'localDate')::date;span:=floor(extract(epoch from (ends-starts))/60)::int;
   break_mins:=(data_doc->>'breakMinutes')::int;minutes:=span-CASE WHEN data_doc->>'breakTreatment'='unpaid' THEN break_mins ELSE 0 END;
   IF starts IS NULL OR ends IS NULL OR workday IS NULL OR ends>clock_timestamp() OR
     (starts AT TIME ZONE 'Europe/Warsaw')::date<>workday OR date_trunc('minute',starts)<>starts OR date_trunc('minute',ends)<>ends
     OR to_char(starts AT TIME ZONE 'Europe/Warsaw','HH24:MI') IS DISTINCT FROM data_doc->>'startTime'
     OR to_char(ends AT TIME ZONE 'Europe/Warsaw','HH24:MI') IS DISTINCT FROM data_doc->>'endTime' OR span NOT BETWEEN 1 AND 1440
     OR break_mins IS NULL OR break_mins<0 OR break_mins>=span OR span IS DISTINCT FROM (data_doc->>'grossMinutes')::int
     OR minutes IS DISTINCT FROM (data_doc->>'paidMinutes')::int
     OR data_doc->>'breakStatus'<>'taken' AND break_mins<>0 OR data_doc->>'breakStatus'='not-reported' AND data_doc->>'breakTreatment'<>'unpaid'
     OR data_doc->>'breakStatus'='taken' AND data_doc->>'breakTreatment'='unpaid' AND break_mins=0
   THEN RAISE EXCEPTION 'Only completed, valid own work intervals may be recorded' USING ERRCODE='22023';END IF;
   IF NOT timeax_core.factory_own_staff_assigned(p_org,v_worker,v_site,starts,ends)
    OR leader AND NOT timeax_core.leader_team_has_worker(p_member,v_worker,v_site)
    OR v_shift IS NOT NULL AND (prior_shift.member_id<>v_worker OR prior_shift.worksite_id<>v_site)
   THEN RAISE EXCEPTION 'Own worker/site assignment required' USING ERRCODE='42501';END IF;
   IF EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_payslips p WHERE p.factory_id=p_org AND p.member_id=v_worker
    AND p.month=date_trunc('month',workday::timestamp)::date AND p.issued_at IS NOT NULL)
   THEN RAISE EXCEPTION 'Own worker month is already issued' USING ERRCODE='P0001';END IF;
   IF worker AND to_regprocedure('timeax_core.factory_own_staff_nfc_manual_off(uuid,uuid)') IS NOT NULL THEN
    EXECUTE 'SELECT timeax_core.factory_own_staff_nfc_manual_off($1,$2)' INTO v_nfc_state USING p_org,v_site;
    IF v_nfc_state IS TRUE THEN RAISE EXCEPTION 'NFC time entry is enabled' USING ERRCODE='42501';END IF;
   END IF;
   IF to_regprocedure('timeax_core.factory_own_staff_nfc_has_conflict(uuid,uuid,timestamptz,timestamptz)') IS NOT NULL THEN
    EXECUTE 'SELECT timeax_core.factory_own_staff_nfc_has_conflict($1,$2,$3,$4)' INTO v_nfc_state USING p_org,v_worker,starts,ends;
    IF v_nfc_state IS TRUE THEN RAISE EXCEPTION 'Open NFC shift at this site' USING ERRCODE='P0002';END IF;
   END IF;
   IF EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_shifts s WHERE s.factory_id=p_org AND s.member_id=v_worker AND s.id IS DISTINCT FROM v_shift
    AND s.status<>'cancelled' AND s.started_at<ends AND starts<s.ended_at)
   THEN RAISE EXCEPTION 'Overlapping own worker shift' USING ERRCODE='23505';END IF;
   IF v_shift IS NULL THEN
    INSERT INTO timeax_core.factory_own_staff_shifts(factory_id,worksite_id,member_id,work_day,started_at,ended_at,data,status,revision)
    VALUES(p_org,v_site,v_worker,workday,starts,ends,data_doc,'pending',1) RETURNING * INTO prior_shift;
   ELSE
    data_doc:=data_doc||CASE WHEN prior_shift.data ? 'nfcTaps' THEN jsonb_build_object('nfcTaps',prior_shift.data->'nfcTaps') ELSE '{}' END;
    UPDATE timeax_core.factory_own_staff_shifts SET work_day=workday,started_at=starts,ended_at=ends,data=data_doc,status='pending',
     revision=revision+1 WHERE id=v_shift RETURNING * INTO prior_shift;
   END IF;
   out_doc:=timeax_core.factory_own_staff_shift_json(prior_shift);
  END IF;

 ELSIF p_action IN ('own-staff-save-sheet','own-staff-send-sheet') THEN
  out_doc:=timeax_core.factory_own_staff_report(p_org,v_month,member_ids,v_site,CASE WHEN leader THEN p_member END);
  IF p_input->>'expectedDigest' IS DISTINCT FROM out_doc->>'digest' THEN RAISE EXCEPTION 'Staff timesheet changed; reload preview' USING ERRCODE='23505';END IF;
  IF (out_doc->>'pendingCount')::int>0 OR jsonb_array_length(out_doc->'rows')=0
     OR selected_count IS NOT NULL AND jsonb_array_length(out_doc->'workerIds')<>selected_count
   THEN RAISE EXCEPTION 'Own staff timesheet not ready' USING ERRCODE='P0002';END IF;
  -- Optional NFC migration adds this private check; an open direct tap never becomes a paid row.
  IF to_regprocedure('timeax_core.factory_own_staff_nfc_has_open(uuid,uuid,date)') IS NOT NULL THEN
   FOR v_worker IN SELECT value::uuid FROM jsonb_array_elements_text(out_doc->'workerIds') LOOP
    EXECUTE 'SELECT to_jsonb(timeax_core.factory_own_staff_nfc_has_open($1,$2,$3))' INTO verified_rows USING p_org,v_worker,v_month;
    IF verified_rows='true'::jsonb THEN RAISE EXCEPTION 'An own NFC shift is still open' USING ERRCODE='P0002';END IF;
   END LOOP;
  END IF;
  IF p_action='own-staff-save-sheet' THEN
   INSERT INTO timeax_core.factory_own_staff_sheets(factory_id,month,snapshot,digest)
    VALUES(p_org,v_month,out_doc,out_doc->>'digest') ON CONFLICT DO NOTHING RETURNING * INTO sheet;
   IF NOT FOUND THEN SELECT * INTO sheet FROM timeax_core.factory_own_staff_sheets WHERE factory_id=p_org AND month=v_month AND digest=out_doc->>'digest'; END IF;
   out_doc:=sheet.snapshot||jsonb_build_object('id',sheet.id,'createdAt',sheet.created_at,'state','saved');
  ELSE
   INSERT INTO timeax_core.factory_own_staff_deliveries(factory_id,worksite_id,leader_id,month,snapshot)
    VALUES(p_org,v_site,p_member,v_month,out_doc) RETURNING * INTO delivery;
   INSERT INTO timeax_core.factory_own_staff_delivery_locks(shift_id,delivery_id)
    SELECT (v->>'id')::uuid,delivery.id FROM jsonb_array_elements(out_doc->'rows') v;
   out_doc:=timeax_core.factory_own_staff_delivery_json(delivery);
  END IF;

 ELSIF p_action IN ('own-staff-approve-delivery','own-staff-return-delivery') THEN
  IF (p_input-ARRAY['organizationId','id','revision','operationId','reason'])<>'{}'::jsonb
   OR p_action='own-staff-return-delivery' AND COALESCE(length(btrim(p_input->>'reason')),0) NOT BETWEEN 2 AND 500
   OR p_action='own-staff-approve-delivery' AND p_input ? 'reason'
  THEN RAISE EXCEPTION 'Invalid staff delivery decision' USING ERRCODE='22023';END IF;
  SELECT * INTO delivery FROM timeax_core.factory_own_staff_deliveries d WHERE d.id=(p_input->>'id')::uuid AND d.factory_id=p_org;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own delivery required' USING ERRCODE='42501';END IF;
  IF (delivery.state<>'pending' AND NOT (delivery.state='approved' AND p_action='own-staff-return-delivery')) OR delivery.revision IS DISTINCT FROM (p_input->>'revision')::int
   THEN RAISE EXCEPTION 'Own staff delivery is no longer pending' USING ERRCODE='23505';END IF;
  IF p_action='own-staff-approve-delivery' THEN
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(delivery.snapshot->'rows') v WHERE NOT EXISTS(
      SELECT 1 FROM timeax_core.factory_own_staff_delivery_locks l JOIN timeax_core.factory_own_staff_shifts s ON s.id=l.shift_id
      JOIN timeax_core.worksites w ON w.id=s.worksite_id AND w.owner_organization_id=p_org
      WHERE l.delivery_id=delivery.id AND s.id=(v->>'id')::uuid AND s.revision=(v->>'revision')::int AND s.status='pending'
       AND s.factory_id=p_org AND s.worksite_id=delivery.worksite_id AND s.ended_at<=clock_timestamp()))
    THEN RAISE EXCEPTION 'Delivery hours changed' USING ERRCODE='23505';END IF;
   UPDATE timeax_core.factory_own_staff_shifts s SET status='approved',revision=s.revision+1
    FROM timeax_core.factory_own_staff_delivery_locks l WHERE l.delivery_id=delivery.id AND s.id=l.shift_id AND s.factory_id=p_org;
   UPDATE timeax_core.factory_own_staff_deliveries SET state='approved',revision=revision+1 WHERE id=delivery.id RETURNING * INTO delivery;
  ELSE
   IF EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_payslips p WHERE p.factory_id=p_org AND p.month=delivery.month AND p.issued_at IS NOT NULL
       AND delivery.snapshot->'workerIds' ? p.member_id::text)
    THEN RAISE EXCEPTION 'An issued payslip locks this delivery' USING ERRCODE='P0001';END IF;
   IF delivery.state='approved' THEN
    UPDATE timeax_core.factory_own_staff_shifts s SET status='pending',revision=s.revision+1
     FROM timeax_core.factory_own_staff_delivery_locks l WHERE l.delivery_id=delivery.id AND s.id=l.shift_id AND s.factory_id=p_org;
   END IF;
   DELETE FROM timeax_core.factory_own_staff_delivery_locks WHERE delivery_id=delivery.id;
   UPDATE timeax_core.factory_own_staff_deliveries SET state='returned',revision=revision+1,reason=btrim(p_input->>'reason')
    WHERE id=delivery.id RETURNING * INTO delivery;
  END IF;
  out_doc:=timeax_core.factory_own_staff_delivery_json(delivery);

 ELSIF p_action IN ('own-staff-save-payslip','own-staff-issue-payslip') THEN
  IF p_action='own-staff-save-payslip' THEN
   IF NOT(p_input ?& ARRAY['month','workerId','sheetId','rateCents','deductions','revision','operationId'])
    OR (p_input-ARRAY['organizationId','month','workerId','sheetId','rateCents','deductions','revision','operationId'])<>'{}'::jsonb
    OR v_month IS NULL OR jsonb_typeof(p_input->'rateCents') IS DISTINCT FROM 'number' OR p_input->>'rateCents' !~ '^[0-9]{1,7}$'
    OR jsonb_typeof(p_input->'deductions') IS DISTINCT FROM 'array'
   THEN RAISE EXCEPTION 'Invalid own staff calculation' USING ERRCODE='22023';END IF;
   v_worker:=(p_input->>'workerId')::uuid; r_amount:=(p_input->>'rateCents')::int;
   IF jsonb_array_length(p_input->'deductions')>20 OR r_amount NOT BETWEEN 1 AND 1000000
    THEN RAISE EXCEPTION 'Invalid own staff calculation' USING ERRCODE='22023';END IF;
   SELECT * INTO sheet FROM timeax_core.factory_own_staff_sheets s WHERE s.id=(p_input->>'sheetId')::uuid AND s.factory_id=p_org AND s.month=v_month
    AND s.snapshot->'workerIds' ? v_worker::text;
   IF NOT FOUND THEN RAISE EXCEPTION 'Own saved approved timesheet required' USING ERRCODE='42501';END IF;
   SELECT * INTO pay FROM timeax_core.factory_own_staff_payslips p WHERE p.factory_id=p_org AND p.month=v_month AND p.member_id=v_worker;
   IF pay.issued_at IS NOT NULL THEN RAISE EXCEPTION 'Own issued payslip immutable' USING ERRCODE='P0001';END IF;
   IF COALESCE(pay.revision,0) IS DISTINCT FROM (p_input->>'revision')::int
    THEN RAISE EXCEPTION 'Staff draft changed' USING ERRCODE='23505';END IF;
  ELSE
   IF NOT(p_input ?& ARRAY['id','revision','confirmed','operationId']) OR (p_input-ARRAY['organizationId','id','revision','confirmed','operationId'])<>'{}'::jsonb
     OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
    THEN RAISE EXCEPTION 'Confirm issuing the staff payslip' USING ERRCODE='22023';END IF;
   SELECT * INTO pay FROM timeax_core.factory_own_staff_payslips p WHERE p.id=(p_input->>'id')::uuid AND p.factory_id=p_org;
   IF NOT FOUND THEN RAISE EXCEPTION 'Own staff draft required' USING ERRCODE='42501';END IF;
   IF pay.issued_at IS NOT NULL OR pay.revision IS DISTINCT FROM (p_input->>'revision')::int
    THEN RAISE EXCEPTION 'Staff draft changed' USING ERRCODE='23505';END IF;
   v_worker:=pay.member_id;v_month:=pay.month;
   SELECT * INTO sheet FROM timeax_core.factory_own_staff_sheets WHERE id=pay.sheet_id AND factory_id=p_org AND month=v_month;
   IF NOT FOUND THEN RAISE EXCEPTION 'Own saved approved timesheet required' USING ERRCODE='42501';END IF;
  END IF;

  IF to_regprocedure('timeax_core.factory_own_staff_nfc_has_open(uuid,uuid,date)') IS NOT NULL THEN
   EXECUTE 'SELECT to_jsonb(timeax_core.factory_own_staff_nfc_has_open($1,$2,$3))' INTO verified_rows USING p_org,v_worker,v_month;
   IF verified_rows='true'::jsonb THEN RAISE EXCEPTION 'An own NFC shift is still open' USING ERRCODE='P0002';END IF;
  END IF;
  -- A document selected for one or many staff may be used, but this worker's
  -- snapshot must equal their complete current approved month across all own sites.
  out_doc:=timeax_core.factory_own_staff_report(p_org,v_month,ARRAY[v_worker],NULL,NULL);
  SELECT COALESCE(jsonb_agg(v ORDER BY ord),'[]') INTO verified_rows
   FROM jsonb_array_elements(sheet.snapshot->'rows') WITH ORDINALITY AS j(v,ord) WHERE v->>'membershipId'=v_worker::text;
  IF (out_doc->>'pendingCount')::int>0 OR jsonb_array_length(out_doc->'rows')=0
   THEN RAISE EXCEPTION 'Own staff month contains outstanding hours' USING ERRCODE='P0002';END IF;
  IF out_doc->'rows' IS DISTINCT FROM verified_rows THEN RAISE EXCEPTION 'Staff month changed; save a current timesheet' USING ERRCODE='23505';END IF;

  IF p_action='own-staff-save-payslip' THEN
   minutes:=(out_doc->>'paidMinutes')::int;deduct:=0;
   FOR data_doc IN SELECT value FROM jsonb_array_elements(p_input->'deductions') LOOP
    IF jsonb_typeof(data_doc) IS DISTINCT FROM 'object' OR NOT(data_doc ?& ARRAY['name','cents']) OR (data_doc-ARRAY['name','cents'])<>'{}'::jsonb
     OR jsonb_typeof(data_doc->'name') IS DISTINCT FROM 'string' OR length(btrim(data_doc->>'name')) NOT BETWEEN 2 AND 80
     OR jsonb_typeof(data_doc->'cents') IS DISTINCT FROM 'number' OR data_doc->>'cents' !~ '^[0-9]{1,10}$'
    THEN RAISE EXCEPTION 'Invalid named deduction' USING ERRCODE='22023';END IF;
    cents:=(data_doc->>'cents')::numeric;
    IF cents NOT BETWEEN 1 AND 1000000000 THEN RAISE EXCEPTION 'Invalid named deduction' USING ERRCODE='22023';END IF;
    deduct:=deduct+cents;
   END LOOP;
   gross:=round(minutes::numeric*r_amount/60)::bigint;net:=gross-deduct;
   IF minutes NOT BETWEEN 1 AND 527040 OR gross NOT BETWEEN 1 AND 1000000000 OR net<0
    THEN RAISE EXCEPTION 'Own staff calculation totals invalid' USING ERRCODE='22023';END IF;
   IF pay.id IS NULL THEN
    INSERT INTO timeax_core.factory_own_staff_payslips(factory_id,month,member_id,sheet_id,rate_cents,deductions,paid_minutes,gross_cents,net_cents,deduction_cents,revision)
    VALUES(p_org,v_month,v_worker,sheet.id,r_amount,p_input->'deductions',minutes,gross,net,deduct,1) RETURNING * INTO pay;
   ELSE
    UPDATE timeax_core.factory_own_staff_payslips SET sheet_id=sheet.id,rate_cents=r_amount,deductions=p_input->'deductions',
     paid_minutes=minutes,gross_cents=gross,net_cents=net,deduction_cents=deduct,revision=revision+1 WHERE id=pay.id RETURNING * INTO pay;
   END IF;
  ELSE
   IF (out_doc->>'paidMinutes')::int<>pay.paid_minutes THEN RAISE EXCEPTION 'Staff month changed' USING ERRCODE='23505';END IF;
   UPDATE timeax_core.factory_own_staff_payslips SET issued_at=clock_timestamp(),revision=revision+1 WHERE id=pay.id RETURNING * INTO pay;
  END IF;
  out_doc:=timeax_core.factory_own_staff_pay_json(pay);
 END IF;

 IF out_doc IS NULL THEN RAISE EXCEPTION 'Own staff action unavailable' USING ERRCODE='22023';END IF;
 INSERT INTO timeax_core.factory_own_staff_operations(factory_id,actor_id,operation_id,action,input,result)
 VALUES(p_org,p_actor,op,p_action,p_input,out_doc);
 RETURN out_doc;
END $body$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login;
GRANT EXECUTE ON FUNCTION timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb) TO timeax_factory_timecards_owner;

CREATE TEMP TABLE factory_own_staff_role_lease ON COMMIT DROP AS
 SELECT m.admin_option,m.inherit_option,m.set_option FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 END IF;
END $lease$;
DO $rpc$
DECLARE target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
BEGIN
 IF cardinality(string_to_array(d,$from$ IF p_action IN ('agency-site-sheet-preview','agency-site-sheet-save','agency-site-sheet-list','agency-site-sheet-read') THEN$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected factory own staff entry point'; END IF;
 d:=replace(d,$from$ IF p_action IN ('agency-site-sheet-preview','agency-site-sheet-save','agency-site-sheet-list','agency-site-sheet-read') THEN$from$,$to$ IF p_action IN ('own-staff-context','own-staff-record','own-staff-correct','own-staff-approve','own-staff-cancel',
    'own-staff-sheet-preview','own-staff-save-sheet','own-staff-sheet-read','own-staff-save-payslip','own-staff-issue-payslip',
    'own-staff-payslip-read','own-staff-history','own-staff-delivery-preview','own-staff-send-sheet','own-staff-delivery-read',
    'own-staff-approve-delivery','own-staff-return-delivery') THEN
  IF mem.organization_kind<>'factory' OR mem.role NOT IN ('factory_admin','team_leader','worker')
   THEN RAISE EXCEPTION 'Direct factory staff only' USING ERRCODE='42501';END IF;
  RETURN timeax_core.factory_own_staff_action(org,mem.id,mem.role,principal,p_action,p_input);
 END IF;

 IF p_action IN ('agency-site-sheet-preview','agency-site-sheet-save','agency-site-sheet-list','agency-site-sheet-read') THEN$to$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'0054f9f14a33ae81a57eabb4099f20f59e9cdd6430e90f554fa0c21448189e20'
 THEN RAISE EXCEPTION 'Unexpected factory own staff result';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'0054f9f14a33ae81a57eabb4099f20f59e9cdd6430e90f554fa0c21448189e20'
 THEN RAISE EXCEPTION 'Unexpected persisted factory own staff result';END IF;
END $rpc$;
DO $restore$
DECLARE prior record; current_options record;
BEGIN
 SELECT * INTO prior FROM pg_temp.factory_own_staff_role_lease;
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
