-- Draft workflow for missed ends. Requires calendar-missing-end-timeout.sql.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
ALTER TABLE timeax_core.nfc_missing_ends DROP CONSTRAINT timeout_is_not_a_clock_out;
ALTER TABLE timeax_core.nfc_missing_ends
 ADD COLUMN close_reason text NOT NULL DEFAULT 'timeout' CHECK(close_reason IN ('timeout','worker-report')),
 ADD COLUMN review_state text NOT NULL DEFAULT 'needs-end' CHECK(review_state IN ('needs-end','submitted','approved','rejected')),
 ADD COLUMN requested_end timestamptz,
 ADD COLUMN worker_comment text,
 ADD COLUMN reviewed_end timestamptz,
 ADD COLUMN reviewer_id uuid,
 ADD COLUMN reviewed_at timestamptz,
 ADD COLUMN shift_id uuid,
 ADD COLUMN request_at timestamptz,
 ADD COLUMN worker_seen_at timestamptz,
 ADD CONSTRAINT missed_end_deadline CHECK(
   (close_reason='timeout' AND closed_at=started_at+interval '24 hours')
   OR (close_reason='worker-report' AND closed_at BETWEEN started_at AND started_at+interval '24 hours')
 );
CREATE INDEX nfc_missing_ends_pending ON timeax_core.nfc_missing_ends(membership_id,closed_at DESC)
 WHERE review_state IN ('needs-end','submitted');

CREATE FUNCTION timeax_api.nfc_missing_end_case(p_issuer text,p_subject uuid,p_session text,p_org uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE
 actor uuid; membership timeax_core.memberships%ROWTYPE; picked uuid; target_member uuid; target_site uuid;
 site_owner uuid; c timeax_core.nfc_missing_ends%ROWTYPE; opened timeax_core.nfc_calendar_open%ROWTYPE;
 v_now timestamptz; end_local timestamp; requested timestamptz;
 started timestamptz; begun_day date; ended_day date; mins integer; data jsonb; sid uuid; note text;
BEGIN
 IF session_user<>'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR p_org IS NULL
  OR COALESCE(p_session,'')!~'^[a-f0-9]{64}$' OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
  OR COALESCE(p_action,'') NOT IN ('list','report','approve','reject','seen') THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i
  JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
  JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp()
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT m.* INTO membership FROM timeax_core.memberships m
 JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.state='active' AND o.kind='agency'
 WHERE m.identity_id=actor AND m.organization_id=p_org AND m.state='active'
 AND m.role IN ('worker','agency_admin') FOR SHARE OF m,o;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF membership.role='worker' AND NOT EXISTS(SELECT 1 FROM timeax_core.worker_terms_receipts r WHERE r.user_id=p_subject
  AND r.document_version='2026-11-27' AND r.document_sha256='fb3399d1d8a5a9334310091bc247b810e189bbd92a7b2b682be890c099f2559e') THEN RETURN NULL; END IF;
 IF p_action='list' THEN
  IF p_input<>'{}'::jsonb THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('role',membership.role,
   'pendingCount',CASE WHEN membership.role='agency_admin' THEN (SELECT count(*) FROM timeax_core.nfc_missing_ends nc
    JOIN timeax_core.memberships nm ON nm.id=nc.membership_id AND nm.organization_id=p_org AND nm.state='active'
    WHERE nc.review_state IN ('needs-end','submitted')) ELSE 0 END,
   'items',COALESCE((
   SELECT jsonb_agg(q.item ORDER BY q.begun DESC,q.id) FROM (
    SELECT n.started_at AS begun,n.open_id AS id,jsonb_build_object('id',n.open_id,'site',w.name,'siteId',w.id,'memberId',m.id,
        'start',n.started_at,'status',n.review_state,'noticeAt',CASE WHEN n.review_state IN ('approved','rejected') THEN n.reviewed_at ELSE COALESCE(n.request_at,n.closed_at) END,'endLocal',to_char(COALESCE(n.reviewed_end,n.requested_end) AT TIME ZONE 'Europe/Warsaw','YYYY-MM-DD"T"HH24:MI'),'comment',n.worker_comment) AS item
    FROM timeax_core.nfc_missing_ends n JOIN timeax_core.memberships m ON m.id=n.membership_id AND m.organization_id=p_org AND m.state='active'
    JOIN timeax_core.worksites w ON w.id=n.worksite_id
    WHERE (membership.role='worker' AND m.id=membership.id AND (n.review_state IN ('needs-end','submitted') OR n.review_state IN ('approved','rejected') AND n.worker_seen_at IS NULL)
           OR membership.role='agency_admin' AND n.review_state IN ('needs-end','submitted'))
    UNION ALL
    SELECT n.start_at,n.id,jsonb_build_object('id',n.id,'site',w.name,'siteId',w.id,'memberId',n.membership_id,
        'start',n.start_at,'status','open')
    FROM timeax_core.nfc_calendar_open n JOIN timeax_core.nfc_calendar_cards card ON card.id=n.card_id AND card.organization_id=p_org
    JOIN timeax_core.worksites w ON w.id=card.worksite_id
    WHERE membership.role='worker' AND n.membership_id=membership.id
    ORDER BY begun DESC,id LIMIT 30
   ) q),'[]'::jsonb));
 END IF;

 IF p_action='seen' THEN
  IF membership.role<>'worker' OR (p_input-'id')<>'{}'::jsonb OR COALESCE(p_input->>'id','')!~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL;END IF;
  UPDATE timeax_core.nfc_missing_ends SET worker_seen_at=COALESCE(worker_seen_at,clock_timestamp()) WHERE open_id=(p_input->>'id')::uuid
   AND membership_id=membership.id AND review_state IN ('approved','rejected');
  IF NOT FOUND THEN RETURN NULL;END IF;
  RETURN jsonb_build_object('state','seen','id',p_input->'id');
 END IF;
 IF (p_input-ARRAY['id','endLocal','comment'])<>'{}'::jsonb OR COALESCE(p_input->>'id','')!~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  OR (membership.role='worker')<>(p_action='report') THEN RETURN NULL; END IF;
 picked:=(p_input->>'id')::uuid;
 IF p_action<>'reject' THEN
  IF jsonb_typeof(p_input->'endLocal') IS DISTINCT FROM 'string' OR p_input->>'endLocal'!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' THEN RETURN NULL; END IF;
  end_local:=(p_input->>'endLocal')::timestamp;
  requested:=end_local AT TIME ZONE 'Europe/Warsaw';
  IF requested AT TIME ZONE 'Europe/Warsaw'<>end_local THEN RETURN NULL; END IF;
 ELSE
  IF p_input?'endLocal' THEN RETURN NULL; END IF;
 END IF;
 IF p_action='report' THEN
  note:=btrim(COALESCE(p_input->>'comment',''));
  IF p_input?'comment' AND (jsonb_typeof(p_input->'comment') IS DISTINCT FROM 'string' OR length(note)>500 OR note~'[[:cntrl:]]') THEN RETURN NULL; END IF;
 ELSIF p_input?'comment' THEN RETURN NULL;
 END IF;

 SELECT r.member_id,r.site_id INTO target_member,target_site FROM (
  SELECT x.membership_id AS member_id,x.worksite_id AS site_id FROM timeax_core.nfc_missing_ends x WHERE x.open_id=picked
  UNION ALL
  SELECT x.membership_id,card.worksite_id FROM timeax_core.nfc_calendar_open x
  JOIN timeax_core.nfc_calendar_cards card ON card.id=x.card_id AND card.organization_id=p_org WHERE x.id=picked AND p_action='report'
 ) r JOIN timeax_core.memberships m ON m.id=r.member_id AND m.organization_id=p_org AND m.state='active' AND m.role='worker'
 WHERE membership.role='agency_admin' OR r.member_id=membership.id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT w.owner_organization_id INTO site_owner FROM timeax_core.worksites w WHERE w.id=target_site AND w.active;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF site_owner<>p_org THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||target_site,0)); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||target_site,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||target_member,0));
 v_now:=clock_timestamp();
 IF NOT EXISTS(SELECT 1 FROM timeax_core.web_sessions w
  WHERE w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>v_now) THEN RETURN NULL; END IF;
 -- Lock open first when both paths are possible; matches the scheduler's order.
 IF p_action='report' THEN SELECT x.* INTO opened FROM timeax_core.nfc_calendar_open x WHERE x.id=picked AND x.membership_id=target_member FOR UPDATE; END IF;
 SELECT x.* INTO c FROM timeax_core.nfc_missing_ends x
 WHERE x.open_id=picked AND x.worksite_id=target_site AND x.membership_id=target_member FOR UPDATE;
 IF c.open_id IS NULL AND (p_action<>'report' OR opened.id IS NULL) THEN RETURN NULL; END IF;
 IF p_action='report' AND c.review_state='submitted' AND c.requested_end=requested AND c.worker_comment IS NOT DISTINCT FROM note
 THEN RETURN jsonb_build_object('state','submitted','id',picked); END IF;
 IF p_action='approve' AND c.review_state='approved' AND c.reviewed_end=requested
 THEN RETURN jsonb_build_object('state','approved','id',picked,'shiftId',c.shift_id); END IF;
 IF c.open_id IS NOT NULL AND c.review_state NOT IN ('needs-end','submitted') THEN RETURN NULL; END IF;
 IF p_action='report' AND c.review_state='submitted' THEN RETURN NULL; END IF;
 IF p_action='reject' THEN
  UPDATE timeax_core.nfc_missing_ends SET review_state='rejected',reviewer_id=membership.id,reviewed_at=v_now WHERE open_id=picked;
  RETURN jsonb_build_object('state','rejected','id',picked);
 END IF;

 started:=date_trunc('minute',COALESCE(c.started_at,opened.start_at));
 IF requested<=started OR requested>v_now OR
    requested>COALESCE(c.started_at,opened.start_at)+interval '24 hours' THEN RETURN NULL; END IF;
 begun_day:=(started AT TIME ZONE 'Europe/Warsaw')::date;
 ended_day:=(requested AT TIME ZONE 'Europe/Warsaw')::date;
 IF NOT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=p_org
  AND g.worksite_id=target_site AND g.membership_id=target_member AND g.state='active'
  AND g.valid_from<=COALESCE(c.started_at,opened.start_at) AND (g.valid_until IS NULL OR requested<=g.valid_until)) THEN RETURN NULL; END IF;
 IF site_owner<>p_org AND (NOT timeax_core.connected_nfc_site(target_site,p_org,false)
  OR NOT EXISTS(SELECT 1 FROM timeax_core.factory_worker_placements fp WHERE fp.worksite_id=target_site
     AND fp.agency_id=p_org AND fp.membership_id=target_member AND fp.state='approved'
     AND fp.starts_at<=COALESCE(c.started_at,opened.start_at))) THEN RETURN NULL; END IF;
 IF (site_owner=p_org AND EXISTS (SELECT 1 FROM timeax_core.internal_timecards s WHERE s.organization_id=p_org AND s.worksite_id=target_site
       AND s.date_from<=ended_day AND s.date_to>=begun_day))
 OR (site_owner<>p_org AND (timeax_core.factory_receipt_locks_shift(target_site,p_org,begun_day,NULL::uuid)
    OR timeax_core.factory_receipt_locks_shift(target_site,p_org,ended_day,NULL::uuid))) THEN RETURN NULL; END IF;

 IF p_action='report' THEN
  IF opened.id IS NOT NULL THEN
   INSERT INTO timeax_core.nfc_missing_ends(open_id,membership_id,card_id,worksite_id,started_at,scan_observed_at,closed_at,close_reason)
    VALUES(picked,target_member,opened.card_id,target_site,opened.start_at,opened.scan_observed_at,
       LEAST(v_now,opened.start_at+interval '24 hours'),CASE WHEN v_now>=opened.start_at+interval '24 hours' THEN 'timeout' ELSE 'worker-report' END);
   DELETE FROM timeax_core.nfc_calendar_open WHERE id=picked AND membership_id=target_member;
  END IF;
  UPDATE timeax_core.nfc_missing_ends SET requested_end=requested,worker_comment=note,request_at=v_now,review_state='submitted' WHERE open_id=picked;
  RETURN jsonb_build_object('state','submitted','id',picked);
 END IF;

 IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts s WHERE s.membership_id=target_member AND s.cancelled_at IS NULL
  AND s.start_at<requested AND s.end_at>started)
 OR EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s WHERE s.membership_id=target_member AND s.state<>'cancelled'
  AND s.start_at<requested AND s.end_at>started)
 OR EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_open x WHERE x.membership_id=target_member AND x.start_at<requested)
 THEN RETURN NULL; END IF;
 mins:=floor(extract(epoch FROM requested-started)/60)::int;
 data:=jsonb_build_object('localDate',begun_day::text,'startTime',to_char(started AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
  'endTime',to_char(requested AT TIME ZONE 'Europe/Warsaw','HH24:MI'),'startAt',to_char(started AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'endAt',to_char(requested AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'timeZone','Europe/Warsaw',
  'grossMinutes',mins,'paidMinutes',mins,'breakMinutes',0,'breakTreatment','unpaid','breakStatus','not-reported','comment','',
  'nfcMissingEnd',true);
 IF site_owner=p_org THEN
  INSERT INTO timeax_core.timecard_shifts(organization_id,worksite_id,membership_id,local_date,start_at,end_at,data)
  VALUES(p_org,target_site,target_member,begun_day,started,requested,data) RETURNING id INTO sid;
  INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason)
  VALUES(sid,1,actor,picked,jsonb_build_object('source','reviewed-missing-nfc-end','caseId',picked),data,'missing NFC end approved');
 ELSE
  INSERT INTO timeax_core.factory_timecard_shifts(worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision,created_at)
  VALUES(target_site,p_org,target_member,begun_day,started,requested,data,'self','ready',1,v_now) RETURNING id INTO sid;
  INSERT INTO timeax_core.factory_timecard_events(worksite_id,shift_id,actor_identity,operation_id,action,input,result,before_record,after_record)
  VALUES(target_site,sid,actor,picked,'create',jsonb_build_object('source','reviewed-missing-nfc-end','caseId',picked),
   jsonb_build_object('id',sid,'revision',1,'state','ready'),NULL,
   jsonb_build_object('id',sid,'worksite_id',target_site,'agency_id',p_org,'membership_id',target_member,'local_date',begun_day,
    'start_at',started,'end_at',requested,'data',data,'source','self','state','ready','revision',1,'created_at',v_now));
 END IF;
 UPDATE timeax_core.nfc_missing_ends SET review_state='approved',reviewer_id=membership.id,reviewed_at=v_now,reviewed_end=requested,shift_id=sid WHERE open_id=picked;
 RETURN jsonb_build_object('state','approved','id',picked,'shiftId',sid);
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN NULL;
END
$f$;
REVOKE ALL ON FUNCTION timeax_api.nfc_missing_end_case(text,uuid,text,uuid,text,jsonb)
 FROM PUBLIC,anon,authenticated,service_role,timeax_timecards_login;
GRANT EXECUTE ON FUNCTION timeax_api.nfc_missing_end_case(text,uuid,text,uuid,text,jsonb) TO timeax_nfc_bridge_owner;
CREATE TEMP TABLE nfc_missing_end_bridge_lease ON COMMIT DROP AS
 SELECT m.admin_option,m.inherit_option,m.set_option,has_schema_privilege('timeax_nfc_bridge_owner','timeax_api','CREATE') AS had_create
 FROM (SELECT 1) k LEFT JOIN pg_auth_members m ON m.roleid='timeax_nfc_bridge_owner'::regrole AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole;
GRANT timeax_nfc_bridge_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_bridge_owner;
SET LOCAL ROLE timeax_nfc_bridge_owner;
DO $bridge$
DECLARE
 f constant regprocedure:='timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 a constant text:=$old$ CASE kind
  WHEN 'calendar' THEN$old$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>current_user OR
  encode(sha256(convert_to(d,'UTF8')),'hex')<>'30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9' OR cardinality(string_to_array(d,a))<>2
 THEN RAISE EXCEPTION 'Unexpected missing end bridge predecessor'; END IF;
 d:=replace(d,$size$OR octet_length(payload::text)>512$size$,$size$OR octet_length(payload::text)>(CASE WHEN kind='missing-end' THEN 2048 ELSE 512 END)$size$);
 d:=replace(d,a,$new$ CASE kind
  WHEN 'missing-end' THEN
   IF org IS NULL OR site IS NOT NULL OR command IS NULL OR command NOT IN ('list','report','approve','reject','seen') THEN RETURN NULL; END IF;
   RETURN timeax_api.nfc_missing_end_case(issuer,subject,digest,org,command,payload);
  WHEN 'calendar' THEN$new$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'13e1acff6d53de2dc59aa8d7f36964bb54fceea972c916b160819cf73f70014e' THEN RAISE EXCEPTION 'Unexpected missing end bridge projection'; END IF;
 EXECUTE d;
END
$bridge$;
RESET ROLE;
DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO STRICT prior FROM pg_temp.nfc_missing_end_bridge_lease;
 IF NOT prior.had_create THEN REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_bridge_owner; END IF;
 IF prior.admin_option IS NULL THEN REVOKE timeax_nfc_bridge_owner FROM postgres GRANTED BY postgres;
 ELSE EXECUTE format('GRANT timeax_nfc_bridge_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
  prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END
$restore$;
COMMIT;
