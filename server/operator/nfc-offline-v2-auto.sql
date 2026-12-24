-- NFC-only auto-finalization, keep original online bridge and existing review path.
BEGIN;
SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='60s';
DO $check$ BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid='timeax_nfc_calendar_owner'::regrole AND m.member='postgres'::regrole)<>1 OR NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid='timeax_nfc_calendar_owner'::regrole AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option) OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') THEN RAISE EXCEPTION 'Unexpected owner grant';END IF;
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'b3a2eb93d85cae879eff2e939d9c44dd1df9e9532accef708a47ebad57b4aeed' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb)'::regprocedure))<>'timeax_nfc_calendar_owner' THEN RAISE EXCEPTION 'Unexpected nfc_offline_decide predecessor';END IF;
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'63676c9821550ba2307db108ae7b7c006dc2d2329ec0e1696d56ebd7239da25a' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb)'::regprocedure))<>'timeax_nfc_calendar_owner' THEN RAISE EXCEPTION 'Unexpected nfc_offline_ingress predecessor';END IF;
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.nfc_offline_status(text,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'66b3093f8cc612060f9e15e1fe76046a8a74165d422b595f31683544ee84a147' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='timeax_api.nfc_offline_status(text,uuid,text,jsonb)'::regprocedure))<>'timeax_nfc_calendar_owner' THEN RAISE EXCEPTION 'Unexpected nfc_offline_status predecessor';END IF;
END $check$;
GRANT timeax_nfc_calendar_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner;
-- Keep original reviewer policies unchanged; add only paths for auto metadata.
CREATE POLICY nfc_offline_auto_own_insert ON timeax_core.factory_own_staff_shifts FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(source='nfc' AND status='pending' AND revision=1 AND data->'nfcOffline'->'automatic'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='false'::jsonb);
CREATE POLICY nfc_offline_auto_own_read ON timeax_core.factory_own_staff_shifts FOR SELECT TO timeax_nfc_calendar_owner USING(source='nfc' AND data->'nfcOffline'->'automatic'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='false'::jsonb);
CREATE POLICY nfc_offline_auto_revision_insert ON timeax_core.timecard_revisions FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(revision=1 AND input->>'source'='automatic-offline-nfc' AND input->'nfcOffline'->'automatic'='true'::jsonb AND input->'nfcOffline'->'confirmedByReviewer'='false'::jsonb AND data->'nfcOffline'->'automatic'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='false'::jsonb);
CREATE POLICY nfc_offline_auto_factory_shift ON timeax_core.factory_timecard_shifts FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(source='self' AND revision=1 AND state='ready' AND data->'nfcOffline'->'automatic'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='false'::jsonb AND jsonb_typeof(data->'nfcOffline'->'endReceivedAt')='string');
CREATE POLICY nfc_offline_auto_factory_event ON timeax_core.factory_timecard_events FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(action='create' AND shift_id IS NOT NULL AND before_record IS NULL AND input->>'source'='automatic-offline-nfc' AND input->'nfcOffline'->'automatic'='true'::jsonb AND input->'nfcOffline'->'confirmedByReviewer'='false'::jsonb);
SET LOCAL ROLE timeax_nfc_calendar_owner;

CREATE OR REPLACE FUNCTION timeax_api.nfc_offline_decide(p_issuer text,p_subject uuid,p_session text,p_org uuid,p_cmd text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; reviewer uuid; org_kind text; site_owner uuid; worker uuid; end_id uuid; start_id uuid;
 e timeax_core.nfc_offline_pending%ROWTYPE; s timeax_core.nfc_offline_pending%ROWTYPE;
 opened timeax_core.nfc_calendar_open%ROWTYPE; missing_id uuid; missing_start timestamptz;
 c timeax_core.nfc_calendar_cards%ROWTYPE; connected boolean; own_factory boolean; new_shift_id uuid; kind text;
 raw_start timestamptz; raw_end timestamptz; started timestamptz; finished timestamptz; t timestamptz:=clock_timestamp();
 d date; end_day date; mins integer; data jsonb; audit jsonb; shift_state text; automatic boolean:=p_cmd='auto'; start_source text; choices integer;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR p_org IS NULL OR
    COALESCE(p_session,'') !~ '^[a-f0-9]{64}$' OR COALESCE(p_cmd,'') NOT IN ('approve','reject','auto') OR
    jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>512 THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>t
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active FOR SHARE OF i,j,w;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT m.id,o.kind INTO reviewer,org_kind FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.state='active'
 WHERE m.identity_id=actor AND m.organization_id=p_org AND m.state='active' AND
 ((automatic AND m.role='worker') OR (NOT automatic AND ((o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin')))) FOR SHARE OF m,o;
 IF NOT FOUND THEN RETURN NULL; END IF;
 own_factory:=org_kind='factory';
 IF automatic THEN
  IF NOT(p_input?'endId') OR (p_input-'endId')<>'{}'::jsonb THEN RETURN NULL;END IF;
  BEGIN end_id:=(p_input->>'endId')::uuid; EXCEPTION WHEN invalid_text_representation THEN RETURN NULL; END;
 ELSIF p_cmd='reject' THEN
  IF NOT(p_input?'id') OR (p_input-'id')<>'{}'::jsonb THEN RETURN NULL; END IF;
  BEGIN end_id:=(p_input->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN RETURN NULL; END;
 ELSE
  IF NOT(p_input ?& ARRAY['startId','startSource','endId']) OR (p_input-ARRAY['startId','startSource','endId'])<>'{}'::jsonb OR
     COALESCE(p_input->>'startSource','') NOT IN ('offline','online') THEN RETURN NULL; END IF;
  BEGIN end_id:=(p_input->>'endId')::uuid;start_id:=(p_input->>'startId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;END;
  IF end_id IS NULL OR start_id IS NULL OR end_id=start_id THEN RETURN NULL; END IF;
  start_source:=p_input->>'startSource';
 END IF;
 -- Find exact reviewer-owned scope first. Lock card before the canonical
 -- site/worker lane in the same order as the live NFC calendar path.
 SELECT * INTO e FROM timeax_core.nfc_offline_pending WHERE id=end_id AND organization_id=p_org;
 IF NOT FOUND OR (automatic AND (e.actor_identity<>actor OR e.membership_id<>reviewer)) THEN RETURN NULL; END IF;
 SELECT * INTO c FROM timeax_core.nfc_calendar_cards WHERE id=e.card_id AND organization_id=p_org AND worksite_id=e.worksite_id FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF own_factory THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||p_org,0)); END IF;
 SELECT w.owner_organization_id INTO site_owner FROM timeax_core.worksites w WHERE w.id=e.worksite_id AND w.active FOR SHARE;
 IF NOT FOUND OR (own_factory AND site_owner<>p_org) THEN RETURN NULL; END IF;
 connected:=site_owner<>p_org;
 IF connected THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||e.worksite_id,0)); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||e.worksite_id,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||e.membership_id,0));
 SELECT * INTO e FROM timeax_core.nfc_offline_pending WHERE id=end_id AND organization_id=p_org;
 IF NOT FOUND THEN RETURN NULL; END IF;
 t:=clock_timestamp();
 IF p_cmd='reject' THEN
  IF e.state='rejected' THEN RETURN jsonb_build_object('id',e.id,'state','rejected'); END IF;
  IF e.state<>'pending_review' THEN RETURN NULL; END IF;
  UPDATE timeax_core.nfc_offline_pending SET state='rejected',reviewed_by=reviewer,reviewed_at=t WHERE id=e.id;
  RETURN jsonb_build_object('id',e.id,'state','rejected');
 END IF;
 IF e.state='approved' THEN
  IF (automatic OR e.paired_start_id=start_id) AND e.canonical_shift_id IS NOT NULL THEN RETURN jsonb_build_object('id',e.id,'state','approved','shiftId',e.canonical_shift_id); END IF;
  RETURN NULL;
 END IF;
 IF e.state<>'pending_review' OR e.action<>'end' THEN RETURN NULL; END IF;
 SELECT m.id INTO worker FROM timeax_core.memberships m WHERE m.id=e.membership_id AND m.organization_id=p_org AND m.role='worker' AND m.state='active' AND m.identity_id=e.actor_identity FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 raw_end:=e.observed_at;
 IF automatic THEN
  IF NOT c.active OR NOT c.direct_calendar OR c.verified_at IS DISTINCT FROM e.generation OR e.actor_identity<>actor OR worker<>reviewer THEN RETURN NULL;END IF;
  -- Only unambiguous exact-worker/card/epoch, ordered pairs are auto-written.
  -- An online start must have its consumed, committed proof (not merely an offer).
  SELECT count(*) INTO choices FROM (
   SELECT p.id,'offline' src FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.worksite_id=e.worksite_id AND p.membership_id=worker AND p.actor_identity=actor AND p.card_id=e.card_id AND p.generation=e.generation AND p.action='start' AND p.state='pending_review' AND p.counter<e.counter AND p.observed_at<raw_end AND p.observed_at>=raw_end-interval '24 hours'
   UNION ALL
   SELECT x.id,'online' FROM timeax_core.nfc_calendar_open x WHERE x.membership_id=worker AND x.card_id=e.card_id AND x.start_at<raw_end AND x.start_at>=raw_end-interval '24 hours' AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.card_id=e.card_id AND q.generation=e.generation AND q.online_result_id=x.id AND q.online_member=worker AND q.online_actor=actor AND q.online_action='start' AND q.counter<e.counter)
   UNION ALL
   SELECT x.open_id,'online' FROM timeax_core.nfc_missing_ends x WHERE x.membership_id=worker AND x.card_id=e.card_id AND x.worksite_id=e.worksite_id AND x.review_state='needs-end' AND x.started_at<raw_end AND x.started_at>=raw_end-interval '24 hours' AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.card_id=e.card_id AND q.generation=e.generation AND q.online_result_id=x.open_id AND q.online_member=worker AND q.online_actor=actor AND q.online_action='start' AND q.counter<e.counter)
  ) q;
  IF choices<>1 THEN RETURN NULL; END IF;
  SELECT q.id,q.src INTO start_id,start_source FROM (
   SELECT p.id,'offline' src FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.worksite_id=e.worksite_id AND p.membership_id=worker AND p.actor_identity=actor AND p.card_id=e.card_id AND p.generation=e.generation AND p.action='start' AND p.state='pending_review' AND p.counter<e.counter AND p.observed_at<raw_end AND p.observed_at>=raw_end-interval '24 hours'
   UNION ALL
   SELECT x.id,'online' FROM timeax_core.nfc_calendar_open x WHERE x.membership_id=worker AND x.card_id=e.card_id AND x.start_at<raw_end AND x.start_at>=raw_end-interval '24 hours' AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.card_id=e.card_id AND q.generation=e.generation AND q.online_result_id=x.id AND q.online_member=worker AND q.online_actor=actor AND q.online_action='start' AND q.counter<e.counter)
   UNION ALL
   SELECT x.open_id,'online' FROM timeax_core.nfc_missing_ends x WHERE x.membership_id=worker AND x.card_id=e.card_id AND x.worksite_id=e.worksite_id AND x.review_state='needs-end' AND x.started_at<raw_end AND x.started_at>=raw_end-interval '24 hours' AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.card_id=e.card_id AND q.generation=e.generation AND q.online_result_id=x.open_id AND q.online_member=worker AND q.online_actor=actor AND q.online_action='start' AND q.counter<e.counter)
  ) q;
 END IF;
 IF start_source='offline' THEN
  SELECT * INTO s FROM timeax_core.nfc_offline_pending WHERE id=start_id AND organization_id=p_org AND worksite_id=e.worksite_id AND membership_id=worker AND card_id=e.card_id AND generation=e.generation AND actor_identity=e.actor_identity AND action='start' AND state='pending_review' FOR UPDATE;
  IF NOT FOUND OR s.counter>=e.counter THEN RETURN NULL; END IF;
  raw_start:=s.observed_at;
 ELSE
  SELECT * INTO opened FROM timeax_core.nfc_calendar_open x WHERE x.id=start_id AND x.membership_id=worker AND x.card_id=e.card_id FOR UPDATE;
  IF FOUND THEN raw_start:=opened.start_at;
  ELSE SELECT x.open_id,x.started_at INTO missing_id,missing_start FROM timeax_core.nfc_missing_ends x WHERE x.open_id=start_id AND x.membership_id=worker AND x.card_id=e.card_id AND x.worksite_id=e.worksite_id AND x.review_state IN ('needs-end','submitted') FOR UPDATE;
   IF NOT FOUND THEN RETURN NULL; END IF;raw_start:=missing_start;
  END IF;
 END IF;
 started:=date_trunc('minute',raw_start);finished:=date_trunc('minute',raw_end);
 d:=(started AT TIME ZONE 'Europe/Warsaw')::date;end_day:=(finished AT TIME ZONE 'Europe/Warsaw')::date;
 mins:=floor(extract(epoch FROM finished-started)/60)::integer;
 IF raw_start>=raw_end OR raw_end>t OR mins NOT BETWEEN 1 AND 1440 OR end_day>d+1 OR to_char(started AT TIME ZONE 'Europe/Warsaw','HH24:MI')=to_char(finished AT TIME ZONE 'Europe/Warsaw','HH24:MI') THEN RETURN NULL; END IF;
 -- A reviewer must resolve ambiguous local marks separately, never auto-pair
 -- overlapping shifts or silently ignore another observed start/end.
 IF EXISTS(SELECT 1 FROM timeax_core.nfc_offline_pending p WHERE p.membership_id=worker AND p.state='pending_review' AND p.id NOT IN (start_id,end_id) AND p.observed_at BETWEEN raw_start AND raw_end) THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=p_org AND g.worksite_id=e.worksite_id AND g.membership_id=worker AND g.state='active' AND g.valid_from<=raw_start AND (g.valid_until IS NULL OR raw_end<=g.valid_until)) THEN RETURN NULL; END IF;
 IF connected AND (NOT timeax_core.connected_nfc_site(e.worksite_id,p_org,false) OR NOT EXISTS(
 SELECT 1 FROM timeax_core.factory_worker_placements fp WHERE fp.worksite_id=e.worksite_id AND fp.agency_id=p_org AND fp.membership_id=worker AND fp.state='approved' AND fp.starts_at<=started AND COALESCE((SELECT ev.action='approve-placement' AND ev.created_at<=raw_start FROM timeax_core.factory_timecard_events ev WHERE ev.worksite_id=e.worksite_id AND ev.result->>'id'=fp.id::text AND ev.action IN ('approve-placement','revoke-placement') ORDER BY ev.created_at DESC,ev.id DESC LIMIT 1),false))) THEN RETURN NULL; END IF;
 IF (NOT connected AND NOT own_factory AND EXISTS(SELECT 1 FROM timeax_core.internal_timecards x WHERE x.organization_id=p_org AND x.worksite_id=e.worksite_id AND x.date_from<=end_day AND x.date_to>=d)) OR
 (connected AND (timeax_core.factory_receipt_locks_shift(e.worksite_id,p_org,d,NULL::uuid) OR timeax_core.factory_receipt_locks_shift(e.worksite_id,p_org,end_day,NULL::uuid))) THEN RETURN NULL; END IF;
 IF own_factory AND timeax_core.factory_own_staff_nfc_admit(p_org,e.worksite_id,worker,started,finished) IS DISTINCT FROM 'allowed' THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts x WHERE x.membership_id=worker AND x.cancelled_at IS NULL AND x.start_at<finished AND x.end_at>started)
 OR EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts x WHERE x.membership_id=worker AND x.cancelled_at IS NULL AND x.start_at<finished AND x.end_at>started)
 OR EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_open x WHERE x.membership_id=worker AND x.id IS DISTINCT FROM opened.id AND x.start_at<finished)
 OR EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests x WHERE x.worker_id=worker AND x.agency_id=p_org AND x.state='pending' AND x.input->'data'->>'localDate' IN (d::text,end_day::text)) THEN RETURN NULL; END IF;
 -- Client time is not a trusted online NFC observation. Preserve it as
 -- reviewed-offline metadata, without forging nfcTaps or presenceVerified.
 data:=jsonb_build_object('localDate',d::text,'startTime',to_char(started AT TIME ZONE 'Europe/Warsaw','HH24:MI'),'endTime',to_char(finished AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
 'startAt',to_char(started AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'endAt',to_char(finished AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'timeZone','Europe/Warsaw',
 'grossMinutes',mins,'paidMinutes',mins,'breakMinutes',0,'breakTreatment','unpaid','breakStatus','not-reported','comment',CASE WHEN automatic THEN 'NFC offline' ELSE '' END,
 'nfcOffline',jsonb_build_object('startAt',raw_start,'endAt',raw_end,'startSource',start_source,'startReceivedAt',CASE WHEN start_source='offline' THEN s.received_at ELSE raw_start END,'endReceivedAt',e.received_at,'reviewedAt',t,'confirmedByReviewer',NOT automatic,'automatic',automatic));
 audit:=jsonb_build_object('source',CASE WHEN automatic THEN 'automatic-offline-nfc' ELSE 'reviewed-offline-nfc' END,'startId',start_id,'endId',end_id,'cardId',e.card_id,'presenceVerified',false,'nfcOffline',data->'nfcOffline');
 IF own_factory THEN
  kind:='own-factory';
  -- Own factory's usual NFC output remains pending for its normal payroll
  -- approval. Do not turn a client-reported timestamp into issued pay.
  INSERT INTO timeax_core.factory_own_staff_shifts(id,factory_id,worksite_id,member_id,work_day,started_at,ended_at,data,status,revision,source)
  VALUES(end_id,p_org,e.worksite_id,worker,d,started,finished,data,'pending',1,'nfc') RETURNING id INTO new_shift_id;
 ELSIF connected THEN
  kind:='connected';shift_state:=CASE WHEN automatic AND NOT EXISTS(SELECT 1 FROM timeax_core.foreman_nfc_presence p WHERE p.worksite_id=e.worksite_id AND p.leader_membership_id=timeax_core.leader_team_for_worker(worker,e.worksite_id)) THEN 'ready' ELSE 'needs-review' END;
  -- Keep the factory-side review/presence path for a delayed mark.
  INSERT INTO timeax_core.factory_timecard_shifts(worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision,created_at)
  VALUES(e.worksite_id,p_org,worker,d,started,finished,data,'self',shift_state,1,t) RETURNING id INTO new_shift_id;
  INSERT INTO timeax_core.factory_timecard_events(worksite_id,shift_id,actor_identity,operation_id,action,input,result,before_record,after_record)
  VALUES(e.worksite_id,new_shift_id,actor,end_id,'create',audit,jsonb_build_object('id',new_shift_id,'revision',1,'state',shift_state),NULL,
    jsonb_build_object('id',new_shift_id,'worksite_id',e.worksite_id,'agency_id',p_org,'membership_id',worker,'local_date',d,'start_at',started,'end_at',finished,'data',data,'source','self','state',shift_state,'revision',1,'created_at',t));
 ELSE
  kind:='internal';
  INSERT INTO timeax_core.timecard_shifts(organization_id,worksite_id,membership_id,local_date,start_at,end_at,data) VALUES(p_org,e.worksite_id,worker,d,started,finished,data) RETURNING id INTO new_shift_id;
  INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason) VALUES(new_shift_id,1,actor,end_id,audit,data,CASE WHEN automatic THEN 'automatic offline NFC' ELSE 'reviewed offline NFC' END);
 END IF;
 IF opened.id IS NOT NULL THEN DELETE FROM timeax_core.nfc_calendar_open x WHERE x.id=opened.id AND x.membership_id=worker; END IF;
 IF missing_id IS NOT NULL THEN UPDATE timeax_core.nfc_missing_ends SET review_state='approved',reviewer_id=reviewer,reviewed_at=t,reviewed_end=finished,shift_id=new_shift_id WHERE open_id=missing_id; END IF;
 UPDATE timeax_core.nfc_offline_pending p SET state='approved',reviewed_by=reviewer,reviewed_at=t,canonical_shift_id=new_shift_id,canonical_kind=kind,paired_start_id=start_id
 WHERE p.id=end_id OR (s.id IS NOT NULL AND p.id=s.id);
 RETURN jsonb_build_object('id',e.id,'state','approved','shiftId',new_shift_id);
END $$;
CREATE OR REPLACE FUNCTION timeax_api.nfc_offline_ingress(p_issuer text,p_subject uuid,p_session text,p_cmd text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; member_id uuid; site_owner uuid; card timeax_core.nfc_calendar_cards%ROWTYPE;
 own_factory boolean; connected boolean; at_time timestamptz:=clock_timestamp(); observed timestamptz; issued timestamptz; placement_id uuid;
 counter_value integer; event_id uuid; selected_card uuid; receipt jsonb; candidate uuid;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR
    COALESCE(p_session,'') !~ '^[0-9a-f]{64}$' OR COALESCE(p_cmd,'') NOT IN ('prepare','submit') OR
    jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>512 THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i
 JOIN timeax_core.identity_issuers ii ON ii.issuer=i.issuer
 JOIN timeax_core.web_sessions ws ON ws.subject=p_subject AND ws.token_digest=p_session
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active AND ii.active AND ws.expires_at>at_time FOR SHARE OF i,ii,ws;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM timeax_core.worker_terms_receipts r WHERE r.user_id=p_subject AND r.document_version='2026-11-27'
 AND r.document_sha256='fb3399d1d8a5a9334310091bc247b810e189bbd92a7b2b682be890c099f2559e' FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_cmd='prepare' THEN
  IF p_input<>'{}'::jsonb THEN RETURN NULL; END IF;
  -- Only prepare on users with at least one current exact eligible NFC site.
  -- The signed preparation ticket is not a site grant: submit repeats checks.
  RETURN jsonb_build_object('eligible',EXISTS(
   SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id
   JOIN timeax_core.worksite_membership_grants g ON g.organization_id=o.id AND g.membership_id=m.id AND g.state='active'
   JOIN timeax_core.nfc_calendar_cards c ON c.organization_id=o.id AND c.worksite_id=g.worksite_id AND c.active AND c.direct_calendar
   JOIN timeax_core.nfc_offline_epochs e ON e.card_id=c.id AND e.generation=c.verified_at AND e.disabled_at IS NULL
   JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.active
   WHERE m.identity_id=actor AND m.role='worker' AND m.state='active' AND o.state='active' AND g.valid_from<=at_time AND (g.valid_until IS NULL OR g.valid_until>at_time)
   AND ((o.kind='factory' AND w.owner_organization_id=o.id AND EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_nfc_sites p WHERE p.factory_id=o.id AND p.worksite_id=w.id AND p.enabled))
    OR (o.kind='agency' AND EXISTS(SELECT 1 FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=o.id AND p.worksite_id=w.id AND p.planned_time_mode='nfc_stationary')
     AND (w.owner_organization_id=o.id OR (timeax_core.connected_nfc_site(w.id,o.id,true) AND EXISTS(
      SELECT 1 FROM timeax_core.factory_worker_placements fp WHERE fp.worksite_id=w.id AND fp.agency_id=o.id AND fp.membership_id=m.id AND fp.state='approved' AND fp.starts_at<=at_time)))))));
 END IF;
 IF NOT(p_input ?& ARRAY['id','cardId','counter','tapDigest','action','observedAt','issuedAt']) OR
   (p_input-ARRAY['id','cardId','counter','tapDigest','action','observedAt','issuedAt'])<>'{}'::jsonb OR
   coalesce(p_input->>'tapDigest','') !~ '^[0-9a-f]{64}$' OR coalesce(p_input->>'action','') NOT IN ('start','end') OR
   jsonb_typeof(p_input->'counter') IS DISTINCT FROM 'number' OR p_input->>'counter' !~ '^[1-9][0-9]{0,7}$' OR
   jsonb_typeof(p_input->'observedAt') IS DISTINCT FROM 'number' OR p_input->>'observedAt' !~ '^[0-9]{13}$' OR
   jsonb_typeof(p_input->'issuedAt') IS DISTINCT FROM 'number' OR p_input->>'issuedAt' !~ '^[0-9]{13}$' THEN RETURN NULL; END IF;
 BEGIN
  event_id:=(p_input->>'id')::uuid;selected_card:=(p_input->>'cardId')::uuid;counter_value:=(p_input->>'counter')::integer;
  observed:=to_timestamp((p_input->>'observedAt')::double precision/1000);issued:=to_timestamp((p_input->>'issuedAt')::double precision/1000);
 EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR datetime_field_overflow THEN RETURN NULL; END;
 IF event_id IS NULL OR selected_card IS NULL OR counter_value>16777215 OR observed>at_time+interval '60 seconds' OR observed<at_time-interval '7 days' THEN RETURN NULL; END IF;
 SELECT c.* INTO card FROM timeax_core.nfc_calendar_cards c WHERE c.id=selected_card AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT o.kind='factory' INTO own_factory FROM timeax_core.organizations o WHERE o.id=card.organization_id;
 IF own_factory THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||card.organization_id,0)); END IF;
 SELECT m.id,w.owner_organization_id INTO member_id,site_owner FROM timeax_core.memberships m
 JOIN timeax_core.organizations o ON o.id=m.organization_id
 JOIN timeax_core.worksites w ON w.id=card.worksite_id AND (w.owner_organization_id=o.id OR (NOT own_factory AND timeax_core.connected_nfc_site(w.id,o.id,false)))
 WHERE m.organization_id=card.organization_id AND m.identity_id=actor AND m.role='worker' AND m.state='active'
 AND o.kind=CASE WHEN own_factory THEN 'factory' ELSE 'agency' END AND o.state='active' AND w.active FOR SHARE OF m,o,w;
 IF NOT FOUND THEN RETURN NULL; END IF;
 connected:=site_owner<>card.organization_id;
 IF connected THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||card.worksite_id,0)); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||card.worksite_id,0));
 IF connected AND NOT timeax_core.connected_nfc_site(card.worksite_id,card.organization_id,true) THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||member_id,0));
 -- Exact current mode and historical assignment at the claimed capture time.
 -- An ended grant can be submitted only while its membership remains active;
 -- canonical review must recheck overlap and closed periods separately.
 IF own_factory THEN
  PERFORM 1 FROM timeax_core.factory_own_staff_nfc_sites p WHERE p.factory_id=card.organization_id AND p.worksite_id=card.worksite_id AND p.enabled;
 ELSE
  PERFORM 1 FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=card.organization_id AND p.worksite_id=card.worksite_id AND p.planned_time_mode='nfc_stationary' FOR SHARE;
 END IF;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=card.organization_id AND g.worksite_id=card.worksite_id AND g.membership_id=member_id AND g.state='active'
 AND g.valid_from<=observed AND (g.valid_until IS NULL OR observed<g.valid_until) FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF connected THEN
  SELECT p.id INTO placement_id FROM timeax_core.factory_worker_placements p WHERE p.worksite_id=card.worksite_id AND p.agency_id=card.organization_id AND p.membership_id=member_id AND p.state='approved' AND p.starts_at<=date_trunc('minute',observed) FOR SHARE OF p;
  IF NOT FOUND OR NOT COALESCE((SELECT e.action='approve-placement' AND e.created_at<=observed FROM timeax_core.factory_timecard_events e WHERE e.worksite_id=card.worksite_id AND e.result->>'id'=placement_id::text AND e.action IN ('approve-placement','revoke-placement') ORDER BY e.created_at DESC,e.id DESC LIMIT 1),false) THEN RETURN NULL; END IF;
 END IF;
 receipt:=timeax_core.nfc_offline_enqueue_verified(event_id,card.id,counter_value,member_id,card.organization_id,card.worksite_id,actor,p_input->>'tapDigest',p_input->>'action',observed,issued);
 IF receipt->>'state'='pending_review' THEN
  -- A delayed start may arrive after its end. Consider only this worker/card.
  SELECT p.id INTO candidate FROM timeax_core.nfc_offline_pending p WHERE p.actor_identity=actor AND p.membership_id=member_id AND p.card_id=card.id AND p.generation=card.verified_at AND p.action='end' AND p.state='pending_review' AND (p.id=event_id OR (p_input->>'action'='start' AND p.counter>counter_value AND p.observed_at>observed AND p.observed_at<=observed+interval '24 hours')) ORDER BY p.observed_at,p.counter LIMIT 1;
  IF candidate IS NOT NULL THEN BEGIN PERFORM timeax_api.nfc_offline_decide(p_issuer,p_subject,p_session,card.organization_id,'auto',jsonb_build_object('endId',candidate));EXCEPTION WHEN integrity_constraint_violation OR insufficient_privilege THEN NULL;END;END IF;
 END IF;
 RETURN receipt;
END $$;
CREATE OR REPLACE FUNCTION timeax_api.nfc_offline_status(p_issuer text,p_subject uuid,p_session text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; candidate record;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR COALESCE(p_session,'')!~'^[a-f0-9]{64}$' OR
 jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR (p_input-'ids')<>'{}'::jsonb OR jsonb_typeof(p_input->'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'ids')>12 OR
 EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'ids') x WHERE jsonb_typeof(x) IS DISTINCT FROM 'string' OR trim(both '"' from x::text)!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$') THEN RETURN NULL;END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp() WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active;
 IF NOT FOUND THEN RETURN NULL;END IF;
 -- Recover one previously delivered pending end for this exact actor on a
 -- normal status retry. Only a complete, unambiguous pair is written.
 SELECT p.id,p.organization_id INTO candidate FROM timeax_core.nfc_offline_pending p WHERE p.actor_identity=actor AND p.id IN (SELECT value::uuid FROM jsonb_array_elements_text(p_input->'ids')) AND p.action='end' AND p.state='pending_review' ORDER BY p.observed_at,p.counter LIMIT 1;
 IF FOUND THEN BEGIN PERFORM timeax_api.nfc_offline_decide(p_issuer,p_subject,p_session,candidate.organization_id,'auto',jsonb_build_object('endId',candidate.id));EXCEPTION WHEN integrity_constraint_violation OR insufficient_privilege THEN NULL;END;END IF;
 RETURN jsonb_build_object('items',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'state',p.state)) FROM timeax_core.nfc_offline_pending p WHERE p.actor_identity=actor AND p.id IN (SELECT value::uuid FROM jsonb_array_elements_text(p_input->'ids'))),'[]'::jsonb));
END $$;

RESET ROLE;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner;
REVOKE timeax_nfc_calendar_owner FROM postgres GRANTED BY postgres;
DO $check$ BEGIN
 IF (SELECT count(*) FROM pg_auth_members m WHERE m.roleid='timeax_nfc_calendar_owner'::regrole AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)<>1 OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') OR has_function_privilege('authenticated','timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('timeax_timecards_login','timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected post-migration grant';END IF;
END $check$;
COMMIT;
