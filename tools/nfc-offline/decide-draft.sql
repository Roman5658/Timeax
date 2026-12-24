-- ISOLATED candidate. Requires final least-privilege ownership and RLS review,
-- authenticated bridge/UI integration, review list/status, and production
-- compatibility tests. Do not execute against production as-is.
ALTER TABLE timeax_core.nfc_offline_pending ADD COLUMN reviewed_by uuid,
 ADD COLUMN reviewed_at timestamptz, ADD COLUMN canonical_shift_id uuid,
 ADD COLUMN canonical_kind text CHECK(canonical_kind IN ('internal','connected','own-factory')),
 ADD COLUMN paired_start_id uuid;

CREATE FUNCTION timeax_api.nfc_offline_decide(p_issuer text,p_subject uuid,p_session text,p_org uuid,p_cmd text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; reviewer uuid; org_kind text; site_owner uuid; worker uuid; end_id uuid; start_id uuid;
 e timeax_core.nfc_offline_pending%ROWTYPE; s timeax_core.nfc_offline_pending%ROWTYPE;
 opened timeax_core.nfc_calendar_open%ROWTYPE; missing_id uuid; missing_start timestamptz;
 c timeax_core.nfc_calendar_cards%ROWTYPE; connected boolean; own_factory boolean; new_shift_id uuid; kind text;
 raw_start timestamptz; raw_end timestamptz; started timestamptz; finished timestamptz; t timestamptz:=clock_timestamp();
 d date; end_day date; mins integer; data jsonb; audit jsonb; shift_state text;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR p_org IS NULL OR
    COALESCE(p_session,'') !~ '^[a-f0-9]{64}$' OR COALESCE(p_cmd,'') NOT IN ('approve','reject') OR
    jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>512 THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>t
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active FOR SHARE OF i,j,w;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT m.id,o.kind INTO reviewer,org_kind FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.state='active'
 WHERE m.identity_id=actor AND m.organization_id=p_org AND m.state='active' AND
 ((o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin')) FOR SHARE OF m,o;
 IF NOT FOUND THEN RETURN NULL; END IF;
 own_factory:=org_kind='factory';
 IF p_cmd='reject' THEN
  IF NOT(p_input?'id') OR (p_input-'id')<>'{}'::jsonb THEN RETURN NULL; END IF;
  BEGIN end_id:=(p_input->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN RETURN NULL; END;
 ELSE
  IF NOT(p_input ?& ARRAY['startId','startSource','endId']) OR (p_input-ARRAY['startId','startSource','endId'])<>'{}'::jsonb OR
     COALESCE(p_input->>'startSource','') NOT IN ('offline','online') THEN RETURN NULL; END IF;
  BEGIN end_id:=(p_input->>'endId')::uuid;start_id:=(p_input->>'startId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;END;
  IF end_id IS NULL OR start_id IS NULL OR end_id=start_id THEN RETURN NULL; END IF;
 END IF;
 -- Find exact reviewer-owned scope first. Lock card before the canonical
 -- site/worker lane in the same order as the live NFC calendar path.
 SELECT * INTO e FROM timeax_core.nfc_offline_pending WHERE id=end_id AND organization_id=p_org;
 IF NOT FOUND THEN RETURN NULL; END IF;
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
  IF e.paired_start_id=start_id AND e.canonical_shift_id IS NOT NULL THEN RETURN jsonb_build_object('id',e.id,'state','approved','shiftId',e.canonical_shift_id); END IF;
  RETURN NULL;
 END IF;
 IF e.state<>'pending_review' OR e.action<>'end' THEN RETURN NULL; END IF;
 SELECT m.id INTO worker FROM timeax_core.memberships m WHERE m.id=e.membership_id AND m.organization_id=p_org AND m.role='worker' AND m.state='active' AND m.identity_id=e.actor_identity FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 raw_end:=e.observed_at;
 IF p_input->>'startSource'='offline' THEN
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
 'grossMinutes',mins,'paidMinutes',mins,'breakMinutes',0,'breakTreatment','unpaid','breakStatus','not-reported','comment','',
 'nfcOffline',jsonb_build_object('startAt',raw_start,'endAt',raw_end,'startSource',p_input->>'startSource','reviewedAt',t,'confirmedByReviewer',true));
 audit:=jsonb_build_object('source','reviewed-offline-nfc','startId',start_id,'endId',end_id,'cardId',e.card_id,'presenceVerified',false,'nfcOffline',data->'nfcOffline');
 IF own_factory THEN
  kind:='own-factory';
  -- Own factory's usual NFC output remains pending for its normal payroll
  -- approval. Do not turn a client-reported timestamp into issued pay.
  INSERT INTO timeax_core.factory_own_staff_shifts(id,factory_id,worksite_id,member_id,work_day,started_at,ended_at,data,status,revision,source)
  VALUES(end_id,p_org,e.worksite_id,worker,d,started,finished,data,'pending',1,'nfc') RETURNING id INTO new_shift_id;
 ELSIF connected THEN
  kind:='connected';shift_state:='needs-review';
  -- Keep the factory-side review/presence path for a delayed mark.
  INSERT INTO timeax_core.factory_timecard_shifts(worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision,created_at)
  VALUES(e.worksite_id,p_org,worker,d,started,finished,data,'self',shift_state,1,t) RETURNING id INTO new_shift_id;
  INSERT INTO timeax_core.factory_timecard_events(worksite_id,shift_id,actor_identity,operation_id,action,input,result,before_record,after_record)
  VALUES(e.worksite_id,new_shift_id,actor,end_id,'create',audit,jsonb_build_object('id',new_shift_id,'revision',1,'state',shift_state),NULL,
    jsonb_build_object('id',new_shift_id,'worksite_id',e.worksite_id,'agency_id',p_org,'membership_id',worker,'local_date',d,'start_at',started,'end_at',finished,'data',data,'source','self','state',shift_state,'revision',1,'created_at',t));
 ELSE
  kind:='internal';
  INSERT INTO timeax_core.timecard_shifts(organization_id,worksite_id,membership_id,local_date,start_at,end_at,data) VALUES(p_org,e.worksite_id,worker,d,started,finished,data) RETURNING id INTO new_shift_id;
  INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason) VALUES(new_shift_id,1,actor,end_id,audit,data,'reviewed offline NFC');
 END IF;
 IF opened.id IS NOT NULL THEN DELETE FROM timeax_core.nfc_calendar_open x WHERE x.id=opened.id AND x.membership_id=worker; END IF;
 IF missing_id IS NOT NULL THEN UPDATE timeax_core.nfc_missing_ends SET review_state='approved',reviewer_id=reviewer,reviewed_at=t,reviewed_end=finished,shift_id=new_shift_id WHERE open_id=missing_id; END IF;
 UPDATE timeax_core.nfc_offline_pending p SET state='approved',reviewed_by=reviewer,reviewed_at=t,canonical_shift_id=new_shift_id,canonical_kind=kind,paired_start_id=start_id
 WHERE p.id=end_id OR (s.id IS NOT NULL AND p.id=s.id);
 RETURN jsonb_build_object('id',e.id,'state','approved','shiftId',new_shift_id);
END $$;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb) FROM PUBLIC;
