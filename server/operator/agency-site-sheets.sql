-- Agency-only, versioned exports of approved connected-factory hours; never feeds payroll.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';

DO $pre$
DECLARE target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
BEGIN
 IF current_user<>'postgres'
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_factory_timecards_owner'::regrole
  OR encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'a21cbc11d469c6179aab37e64c4398c7a4817e59bbd4cd25dac8170705a62dd3'
  OR to_regclass('timeax_core.factory_receipt_returns') IS NULL
 THEN RAISE EXCEPTION 'Unexpected Timeax factory site sheets predecessor';END IF;
END $pre$;

-- Filing an agency-owned worksite report never creates a payroll source or locks worked time.
CREATE TABLE timeax_core.agency_site_sheets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agency_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 worksite_id uuid NOT NULL,
 month date NOT NULL CHECK(extract(day from month)=1),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 created_by uuid NOT NULL,
 operation_id uuid NOT NULL,
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 snapshot jsonb NOT NULL,
 UNIQUE(agency_id,operation_id),
 UNIQUE(agency_id,worksite_id,month,digest)
);
CREATE INDEX agency_site_sheet_recent ON timeax_core.agency_site_sheets(agency_id,worksite_id,month,created_at DESC,id DESC);
ALTER TABLE timeax_core.agency_site_sheets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.agency_site_sheets FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_factory_timecards_owner;

CREATE FUNCTION timeax_core.agency_site_sheet_meta(s timeax_core.agency_site_sheets) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $meta$
 SELECT jsonb_build_object('organizationId',s.agency_id,'id',s.id,'worksiteId',s.worksite_id,'worksiteName',s.snapshot->>'worksiteName',
  'month',s.snapshot->>'month','workerCount',s.snapshot->'workerCount','paidMinutes',s.snapshot->'paidMinutes','createdAt',s.created_at);
$meta$;
REVOKE ALL ON FUNCTION timeax_core.agency_site_sheet_meta(timeax_core.agency_site_sheets) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_factory_timecards_owner;

CREATE FUNCTION timeax_core.agency_site_sheet_action(p_org uuid,p_actor uuid,p_action text,p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $body$
DECLARE site uuid; site_name text; month_start date; month_end date; choices jsonb; worker_ids uuid[]; selected_count int;
 approved_rows jsonb; waiting int; matching_count int; unique_workers int; paid int8; gross int8; snapshot jsonb; hash text;
 op uuid; prior timeax_core.agency_site_sheets%ROWTYPE; after_at timestamptz; after_id uuid;
BEGIN
 IF p_action='agency-site-sheet-read' THEN
  IF NOT (p_input ?& ARRAY['organizationId','id']) OR (p_input-ARRAY['organizationId','id'])<>'{}'::jsonb
   THEN RAISE EXCEPTION 'Invalid site report read' USING ERRCODE='22023';END IF;
  SELECT * INTO prior FROM timeax_core.agency_site_sheets WHERE id=(p_input->>'id')::uuid AND agency_id=p_org;
  IF NOT FOUND THEN RAISE EXCEPTION 'Agency site report unavailable' USING ERRCODE='42501';END IF;
  RETURN timeax_core.agency_site_sheet_meta(prior)||jsonb_build_object('state','saved','snapshot',prior.snapshot);
 END IF;

 IF NOT (p_input ?& ARRAY['organizationId','worksiteId','month'])
  OR jsonb_typeof(p_input->'worksiteId') IS DISTINCT FROM 'string' OR jsonb_typeof(p_input->'month') IS DISTINCT FROM 'string'
  OR p_input->>'month' !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'
 THEN RAISE EXCEPTION 'Invalid site report scope' USING ERRCODE='22023';END IF;
 site:=(p_input->>'worksiteId')::uuid;
 month_start:=((p_input->>'month')||'-01')::date;
 month_end:=(month_start+interval '1 month')::date;

 IF p_action='agency-site-sheet-list' THEN
  IF (p_input-ARRAY['organizationId','worksiteId','month','before'])<>'{}'::jsonb
   THEN RAISE EXCEPTION 'Invalid site report list' USING ERRCODE='22023';END IF;
  IF p_input ? 'before' THEN
   IF jsonb_typeof(p_input->'before') IS DISTINCT FROM 'object' OR NOT (p_input->'before' ?& ARRAY['createdAt','id'])
    OR ((p_input->'before')-ARRAY['createdAt','id'])<>'{}'::jsonb
    OR jsonb_typeof(p_input#>'{before,createdAt}') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_input#>'{before,id}') IS DISTINCT FROM 'string'
   THEN RAISE EXCEPTION 'Invalid site report cursor' USING ERRCODE='22023';END IF;
   after_at:=(p_input#>>'{before,createdAt}')::timestamptz;
   after_id:=(p_input#>>'{before,id}')::uuid;
  END IF;
  RETURN (
   WITH picked AS MATERIALIZED(SELECT s.* FROM timeax_core.agency_site_sheets s
    WHERE s.agency_id=p_org AND s.worksite_id=site AND s.month=month_start
     AND (after_at IS NULL OR (s.created_at,s.id)<(after_at,after_id))
    ORDER BY s.created_at DESC,s.id DESC LIMIT 11),
   limited AS MATERIALIZED(SELECT * FROM picked ORDER BY created_at DESC,id DESC LIMIT 10)
   SELECT jsonb_build_object('organizationId',p_org,'items',COALESCE((SELECT jsonb_agg(timeax_core.agency_site_sheet_meta(s) ORDER BY s.created_at DESC,s.id DESC)
       FROM limited l JOIN timeax_core.agency_site_sheets s ON s.id=l.id),'[]'::jsonb),
    'next',CASE WHEN (SELECT count(*) FROM picked)>10 THEN
     (SELECT jsonb_build_object('createdAt',created_at,'id',id) FROM limited ORDER BY created_at,id LIMIT 1) END)
  );
 END IF;

 IF (p_action='agency-site-sheet-save' AND (NOT (p_input ?& ARRAY['selection','expectedDigest','operationId'])
    OR (p_input-ARRAY['organizationId','worksiteId','month','selection','expectedDigest','operationId'])<>'{}'::jsonb
    OR jsonb_typeof(p_input->'expectedDigest') IS DISTINCT FROM 'string' OR p_input->>'expectedDigest'!~'^[0-9a-f]{64}$'
    OR jsonb_typeof(p_input->'operationId') IS DISTINCT FROM 'string'))
  OR (p_action='agency-site-sheet-preview' AND (p_input-ARRAY['organizationId','worksiteId','month','selection'])<>'{}'::jsonb)
  OR p_action NOT IN ('agency-site-sheet-preview','agency-site-sheet-save')
  OR jsonb_typeof(p_input->'selection') IS DISTINCT FROM 'object'
 THEN RAISE EXCEPTION 'Invalid site report action' USING ERRCODE='22023';END IF;
 choices:=p_input->'selection';
 IF choices->>'type'='selected' THEN
  IF (choices-ARRAY['type','workerIds'])<>'{}'::jsonb OR jsonb_typeof(choices->'workerIds') IS DISTINCT FROM 'array'
   THEN RAISE EXCEPTION 'Select valid workers' USING ERRCODE='22023';END IF;
  selected_count:=jsonb_array_length(choices->'workerIds');
  IF selected_count NOT BETWEEN 1 AND 200
   THEN RAISE EXCEPTION 'Select valid workers' USING ERRCODE='22023';END IF;
  SELECT array_agg(DISTINCT value::uuid ORDER BY value::uuid) INTO worker_ids
   FROM jsonb_array_elements_text(choices->'workerIds') AS v(value) WHERE value IS NOT NULL;
  IF COALESCE(cardinality(worker_ids),0)<>selected_count THEN RAISE EXCEPTION 'Select unique workers' USING ERRCODE='22023';END IF;
  choices:=jsonb_build_object('type','selected','workerIds',worker_ids);
 ELSIF choices IS DISTINCT FROM '{"type":"all"}'::jsonb THEN
  RAISE EXCEPTION 'Invalid worker selection' USING ERRCODE='22023';
 END IF;

 IF p_action='agency-site-sheet-save' THEN
  op:=(p_input->>'operationId')::uuid;
  -- Same ordering as foreman sends and returns; no payroll table writes.
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||site,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-monthly-payroll/'||p_org,0));
  SELECT * INTO prior FROM timeax_core.agency_site_sheets WHERE agency_id=p_org AND operation_id=op;
  IF FOUND THEN
   IF prior.worksite_id<>site OR prior.month<>month_start OR prior.digest<>p_input->>'expectedDigest'
     OR prior.snapshot->'selection'<>choices THEN RAISE EXCEPTION 'Site report operation differs' USING ERRCODE='23505';END IF;
   RETURN (timeax_core.agency_site_sheet_meta(prior)-ARRAY['createdAt','worksiteName'])||jsonb_build_object('state','saved');
  END IF;
 END IF;

 -- An active factory connection or an existing receipt belonging to this agency
 -- is evidence of access. Former connections still allow their own historical receipts.
 SELECT w.name INTO site_name FROM timeax_core.worksites w
  JOIN timeax_core.organizations o ON o.id=w.owner_organization_id AND o.kind='factory'
  WHERE w.id=site AND (EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants g WHERE g.worksite_id=site
   AND g.organization_id=p_org AND g.state='active' AND w.active AND o.state='active')
   OR EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards r WHERE r.worksite_id=site AND r.agency_id=p_org));
 IF NOT FOUND THEN RAISE EXCEPTION 'Agency site report unavailable' USING ERRCODE='42501';END IF;

 WITH receipts AS MATERIALIZED(
  SELECT r.id,r.date_from,r.date_to,r.created_at,COALESCE(a.reconciled_snapshot,r.snapshot) AS doc,
   (a.receipt_id IS NULL OR a.agency_id=p_org AND a.approved_at IS NOT NULL AND a.approved_by IS NOT NULL) AS accepted
  FROM timeax_core.received_factory_timecards r
  LEFT JOIN timeax_core.factory_receipt_agency_approvals a ON a.receipt_id=r.id
  WHERE r.agency_id=p_org AND r.worksite_id=site AND r.date_from<month_end AND r.date_to>=month_start
   AND r.snapshot->>'status'='received' AND r.snapshot->>'organizationId'=p_org::text AND r.snapshot->>'worksiteId'=site::text
   AND NOT EXISTS(SELECT 1 FROM timeax_core.factory_receipt_returns x WHERE x.receipt_id=r.id AND x.agency_id=p_org)
 ), eligible AS MATERIALIZED(
  SELECT r.id AS receipt_id,r.created_at,j.v,j.v->>'id' AS shift_id,m.id AS member_id,
    (j.v#>>'{data,localDate}')::date AS work_day,
    (j.v->>'revision')::int AS revision,r.accepted
  FROM receipts r
  CROSS JOIN LATERAL jsonb_array_elements(r.doc->'rows') j(v)
  JOIN timeax_core.memberships m ON m.id=(j.v->>'membershipId')::uuid AND m.organization_id=p_org AND m.role='worker'
  WHERE (worker_ids IS NULL OR m.id=ANY(worker_ids))
    AND (j.v#>>'{data,localDate}')::date BETWEEN r.date_from AND r.date_to
 ), approved AS MATERIALIZED(
  SELECT DISTINCT ON (shift_id) * FROM eligible
  WHERE work_day>=month_start AND work_day<month_end AND accepted
  ORDER BY shift_id,revision DESC,created_at DESC,receipt_id DESC
 ), waiting_rows AS MATERIALIZED(
  SELECT e.shift_id,e.member_id FROM eligible e WHERE e.work_day>=month_start AND e.work_day<month_end AND NOT e.accepted
  UNION
  SELECT s.id::text,s.membership_id FROM timeax_core.factory_timecard_shifts s
  WHERE s.worksite_id=site AND s.agency_id=p_org AND s.local_date>=month_start AND s.local_date<month_end
    AND s.cancelled_at IS NULL AND (worker_ids IS NULL OR s.membership_id=ANY(worker_ids))
    AND NOT EXISTS(SELECT 1 FROM approved a WHERE a.shift_id=s.id::text)
 ), selected_roster AS (
  SELECT member_id FROM approved UNION SELECT member_id FROM waiting_rows
 )
 SELECT COALESCE((SELECT jsonb_agg(v ORDER BY work_day, v#>>'{data,startAt}', shift_id) FROM approved),'[]'::jsonb),
  (SELECT count(DISTINCT shift_id)::int FROM waiting_rows),
  (SELECT count(*)::int FROM selected_roster),
  (SELECT count(DISTINCT member_id)::int FROM approved),
  COALESCE((SELECT sum((v#>>'{data,paidMinutes}')::int) FROM approved),0),
  COALESCE((SELECT sum(COALESCE((v#>>'{data,grossMinutes}')::int,(v#>>'{data,paidMinutes}')::int)) FROM approved),0)
 INTO approved_rows,waiting,matching_count,unique_workers,paid,gross;

 IF selected_count IS NOT NULL AND matching_count<>selected_count
 THEN RAISE EXCEPTION 'Own site workers required' USING ERRCODE='42501';END IF;

 snapshot:=jsonb_build_object('organizationId',p_org,'worksiteId',site,'worksiteName',site_name,'month',p_input->>'month','selection',choices,
  'rows',approved_rows,'paidMinutes',paid,'grossMinutes',gross,'workerCount',unique_workers,'pendingCount',waiting);
 hash:=encode(sha256(convert_to(snapshot::text,'UTF8')),'hex');
 snapshot:=snapshot||jsonb_build_object('digest',hash);
 IF p_action='agency-site-sheet-preview' THEN RETURN snapshot;END IF;
 IF hash<>p_input->>'expectedDigest' THEN RAISE EXCEPTION 'Site report changed; reload preview' USING ERRCODE='23505';END IF;
 IF waiting>0 OR jsonb_array_length(approved_rows)=0 THEN
  RAISE EXCEPTION 'Only complete agency site reports may be saved' USING ERRCODE='P0002';END IF;

 INSERT INTO timeax_core.agency_site_sheets(agency_id,worksite_id,month,created_by,operation_id,digest,snapshot)
 VALUES(p_org,site,month_start,p_actor,op,hash,snapshot)
 ON CONFLICT(agency_id,worksite_id,month,digest) DO NOTHING RETURNING * INTO prior;
 IF NOT FOUND THEN
  SELECT * INTO prior FROM timeax_core.agency_site_sheets WHERE agency_id=p_org AND worksite_id=site AND month=month_start AND digest=hash;
 END IF;
 RETURN (timeax_core.agency_site_sheet_meta(prior)-ARRAY['createdAt','worksiteName'])||jsonb_build_object('state','saved');
END $body$;
REVOKE ALL ON FUNCTION timeax_core.agency_site_sheet_action(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login;
GRANT EXECUTE ON FUNCTION timeax_core.agency_site_sheet_action(uuid,uuid,text,jsonb) TO timeax_factory_timecards_owner;


CREATE TEMP TABLE agency_site_sheet_lease ON COMMIT DROP AS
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
 IF cardinality(string_to_array(d,$from$ IF p_action='return-receipt' THEN$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected agency site sheets anchor 0'; END IF;
 d:=replace(d,$from$ IF p_action='return-receipt' THEN$from$,$to$ IF p_action IN ('agency-site-sheet-preview','agency-site-sheet-save','agency-site-sheet-list','agency-site-sheet-read') THEN
  IF mem.role<>'agency_admin' OR mem.organization_kind<>'agency'
   THEN RAISE EXCEPTION 'Agency site report unavailable' USING ERRCODE='42501';END IF;
  RETURN timeax_core.agency_site_sheet_action(org,principal,p_action,p_input);
 END IF;

 IF p_action='return-receipt' THEN$to$);
 IF cardinality(string_to_array(d,$from$'factoryAdminRead',mem.role='factory_admin','scopeMonth'$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected agency site sheets anchor 1'; END IF;
 d:=replace(d,$from$'factoryAdminRead',mem.role='factory_admin','scopeMonth'$from$,$to$'factoryAdminRead',mem.role='factory_admin','agencySiteSheetsEnabled',mem.role='agency_admin','scopeMonth'$to$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'64be99398d235b538af6c90c567c0892e790406fa091b64c92d1eb8ff1801e84'
 THEN RAISE EXCEPTION 'Unexpected factory site sheets result';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'64be99398d235b538af6c90c567c0892e790406fa091b64c92d1eb8ff1801e84'
 THEN RAISE EXCEPTION 'Unexpected persisted factory site sheets result';END IF;
END $rpc$;
DO $restore$
DECLARE prior record; current_options record;
BEGIN
 SELECT * INTO prior FROM pg_temp.agency_site_sheet_lease;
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
