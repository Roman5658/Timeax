-- Calendar-date review for agency internal worker entries. Deploy the compatible RPC pin before applying.
BEGIN;
ALTER TABLE timeax_core.earlier_shift_requests
 ADD COLUMN proposal jsonb,
 ADD COLUMN proposal_revision integer NOT NULL DEFAULT 0 CHECK(proposal_revision>=0),
 ADD COLUMN review_comment text,
 ADD COLUMN dispute_comment text,
 ADD COLUMN proposed_by uuid,
 ADD COLUMN worker_response text CHECK(worker_response IN ('waiting','accepted','disputed'));
DO $patch$
DECLARE f regprocedure:='timeax_api.timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 owner_role constant text:='timeax_timecards_owner';
 actor text:=current_user;
 had_usage boolean:=pg_has_role(current_user,owner_role,'USAGE');
 had_set boolean:=pg_has_role(current_user,owner_role,'SET');
 old_block text:=$old$  PERFORM 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=org AND g.worksite_id=site_id AND g.membership_id=mem.id AND g.state='active'

   AND g.valid_from<=clock_timestamp() AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp())

   AND g.valid_from<=starts AND (g.valid_until IS NULL OR ends<=g.valid_until) FOR SHARE;


  IF NOT FOUND AND reviewing THEN
   PERFORM 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=org AND g.worksite_id=site_id
    AND g.membership_id=mem.id AND g.state='active' AND g.valid_from<=clock_timestamp()
    AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp() AND ends<=g.valid_until) FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Active assignment required' USING ERRCODE='42501'; END IF;
  ELSIF NOT FOUND THEN
   IF p_action<>'create' THEN RAISE EXCEPTION 'Active assignment required' USING ERRCODE='42501'; END IF;
   PERFORM 1 FROM timeax_core.worksite_membership_grants g
   WHERE g.organization_id=org AND g.worksite_id=site_id AND g.membership_id=mem.id AND g.state='active'
    AND g.valid_from<=clock_timestamp() AND g.valid_from>starts AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp() AND ends<=g.valid_until) FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Active assignment required' USING ERRCODE='42501'; END IF;
   IF NOT timeax_core.internal_worker_manual_entry(org,site_id,true) THEN RAISE EXCEPTION 'Internal manual entry is not enabled' USING ERRCODE='42501'; END IF;
   IF EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=site_id AND day BETWEEN c.date_from AND c.date_to)
    THEN RAISE EXCEPTION 'Period already archived' USING ERRCODE='P0001'; END IF;
   SELECT * INTO earlier FROM timeax_core.earlier_shift_requests q WHERE q.worker_id=mem.id AND q.operation_id=op;
   IF FOUND AND earlier.input IS DISTINCT FROM p_input THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='23505'; END IF;
   IF FOUND AND earlier.state='approved' THEN RETURN jsonb_build_object('id',earlier.shift_id,'revision',1,'saved',true); END IF;
   IF FOUND AND earlier.state='rejected' THEN RAISE EXCEPTION 'Request already decided' USING ERRCODE='23505'; END IF;
   IF NOT FOUND THEN
    INSERT INTO timeax_core.earlier_shift_requests(agency_id,worksite_id,worker_id,operation_id,input)
    VALUES(org,site_id,mem.id,op,p_input) RETURNING * INTO earlier;
   END IF;
   RETURN jsonb_build_object('id',earlier.id,'state','pending');
  END IF;


  IF NOT timeax_core.internal_worker_manual_entry(org,site_id,true) THEN RAISE EXCEPTION 'Internal manual entry is not enabled' USING ERRCODE='42501';END IF;
  SELECT * INTO prior FROM timeax_core.timecard_revisions WHERE actor_identity=principal AND operation_id=op;

  IF FOUND THEN

   IF prior.input IS DISTINCT FROM p_input THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='23505';END IF;

   RETURN jsonb_build_object('id',prior.shift_id,'revision',prior.revision,'saved',true);

  END IF;

$old$;
 new_block text:=$new$  IF NOT reviewing AND p_action='create' THEN
   PERFORM 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=org AND g.worksite_id=site_id AND g.membership_id=mem.id AND g.state='active'
    AND g.valid_from<=clock_timestamp() AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp() AND ends<=g.valid_until) FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Active assignment required' USING ERRCODE='42501'; END IF;
   IF NOT timeax_core.internal_worker_manual_entry(org,site_id,true) THEN RAISE EXCEPTION 'Internal manual entry is not enabled' USING ERRCODE='42501'; END IF;
   SELECT * INTO prior FROM timeax_core.timecard_revisions WHERE actor_identity=principal AND operation_id=op;
   IF FOUND THEN
    IF prior.input IS DISTINCT FROM p_input THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='23505'; END IF;
    RETURN jsonb_build_object('id',prior.shift_id,'revision',prior.revision,'saved',true);
   END IF;
   SELECT * INTO earlier FROM timeax_core.earlier_shift_requests q WHERE q.worker_id=mem.id AND q.operation_id=op;
   IF FOUND THEN
    IF earlier.input IS DISTINCT FROM p_input THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='23505'; END IF;
    IF earlier.state='approved' THEN RETURN jsonb_build_object('id',earlier.shift_id,'revision',1,'saved',true); END IF;
    IF earlier.state='rejected' THEN RAISE EXCEPTION 'Request already decided' USING ERRCODE='23505'; END IF;
    RETURN jsonb_build_object('id',earlier.id,'state','pending');
   END IF;
   IF day<>(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date THEN
    IF EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=site_id AND day BETWEEN c.date_from AND c.date_to)
     THEN RAISE EXCEPTION 'Period already archived' USING ERRCODE='P0001'; END IF;
    IF EXISTS(SELECT 1 FROM timeax_core.timecard_shifts s WHERE s.membership_id=mem.id AND s.start_at<ends AND s.end_at>starts)
     OR EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s WHERE s.membership_id=mem.id AND s.start_at<ends AND s.end_at>starts)
     THEN RAISE EXCEPTION 'Overlapping shift' USING ERRCODE='23505'; END IF;
    INSERT INTO timeax_core.earlier_shift_requests(agency_id,worksite_id,worker_id,operation_id,input)
    VALUES(org,site_id,mem.id,op,p_input) RETURNING * INTO earlier;
    RETURN jsonb_build_object('id',earlier.id,'state','pending');
   END IF;
  ELSE
   PERFORM 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=org AND g.worksite_id=site_id AND g.membership_id=mem.id AND g.state='active'
    AND g.valid_from<=clock_timestamp() AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp() AND ends<=g.valid_until)
    AND (reviewing OR g.valid_from<=starts) FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Active assignment required' USING ERRCODE='42501'; END IF;
  END IF;

  IF NOT timeax_core.internal_worker_manual_entry(org,site_id,true) THEN RAISE EXCEPTION 'Internal manual entry is not enabled' USING ERRCODE='42501';END IF;

$new$;
 old_time text:=$oldtime$OR ends>clock_timestamp()+interval '5 minutes'$oldtime$;
 new_time text:=$newtime$OR (ends>clock_timestamp()+interval '5 minutes' AND NOT (p_action='create' AND NOT reviewing))$newtime$;
 old_dispatch text:=$old_dispatch$ IF p_action IN ('backdated-list','backdated-read','earlier-list','earlier-approve','earlier-reject') THEN
  IF mem.role<>'agency_admin' THEN RAISE EXCEPTION 'Agency administrator required' USING ERRCODE='42501'; END IF;
  IF p_action IN ('backdated-list','backdated-read') THEN
   RETURN timeax_core.backdated_shift_notices(org,mem.id,CASE p_action WHEN 'backdated-list' THEN 'list' ELSE 'read' END,p_input->>'source',(p_input->>'id')::uuid);
  END IF;
  IF p_action='earlier-list' THEN
   RETURN (SELECT jsonb_build_object('pending',(SELECT count(*) FROM timeax_core.earlier_shift_requests r WHERE r.agency_id=org AND r.state='pending'),
    'entries',COALESCE(jsonb_agg(jsonb_build_object('id',q.id,'workerId',q.worker_id,'day',q.input->'data'->>'localDate',
    'startTime',q.input->'data'->>'startTime','endTime',q.input->'data'->>'endTime','submittedAt',q.submitted_at,
    'site',w.name,'state',q.state) ORDER BY (q.state='pending') DESC,q.submitted_at DESC,q.id),'[]'::jsonb))
    FROM (SELECT r.* FROM timeax_core.earlier_shift_requests r WHERE r.agency_id=org ORDER BY (r.state='pending') DESC,r.submitted_at DESC,r.id LIMIT 50) q
    JOIN timeax_core.worksites w ON w.id=q.worksite_id AND w.owner_organization_id=org);
  END IF;
  reviewer:=mem.id;
  SELECT * INTO earlier FROM timeax_core.earlier_shift_requests q WHERE q.agency_id=org AND q.id=(p_input->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request unavailable' USING ERRCODE='42501'; END IF;
  IF earlier.state<>'pending' THEN
   IF (earlier.state='approved' AND p_action='earlier-approve') OR (earlier.state='rejected' AND p_action='earlier-reject') THEN
    RETURN jsonb_build_object('state',earlier.state,'id',earlier.id);
   END IF;
   RAISE EXCEPTION 'Request already decided' USING ERRCODE='23505';
  END IF;
  IF p_action='earlier-reject' THEN
   UPDATE timeax_core.earlier_shift_requests SET state='rejected',reviewed_at=clock_timestamp(),reviewed_by=reviewer WHERE id=earlier.id;
   RETURN jsonb_build_object('state','rejected','id',earlier.id);
  END IF;
  SELECT m.* INTO mem FROM timeax_core.memberships m WHERE m.id=earlier.worker_id AND m.organization_id=org AND m.role='worker' AND m.state='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active worker required' USING ERRCODE='42501'; END IF;
  p_action:='create';
  p_input:=jsonb_set(earlier.input,'{operationId}',to_jsonb(earlier.id));
  reviewing:=true;
 END IF;
$old_dispatch$;
 new_dispatch text:=$new_dispatch$ IF p_action IN ('backdated-list','backdated-read','earlier-list','earlier-approve','earlier-reject','earlier-edit','earlier-accept','earlier-dispute') THEN
  IF p_action IN ('earlier-accept','earlier-dispute') THEN
   IF mem.role<>'worker' THEN RAISE EXCEPTION 'Worker required' USING ERRCODE='42501'; END IF;
  ELSIF mem.role<>'agency_admin' THEN RAISE EXCEPTION 'Agency administrator required' USING ERRCODE='42501'; END IF;
  IF p_action IN ('backdated-list','backdated-read') THEN
   RETURN timeax_core.backdated_shift_notices(org,mem.id,CASE p_action WHEN 'backdated-list' THEN 'list' ELSE 'read' END,p_input->>'source',(p_input->>'id')::uuid);
  END IF;
  IF p_action='earlier-list' THEN
   RETURN (SELECT jsonb_build_object('pending',(SELECT count(*) FROM timeax_core.earlier_shift_requests r WHERE r.agency_id=org AND r.state='pending'),
    'entries',COALESCE(jsonb_agg(jsonb_build_object('id',q.id,'workerId',q.worker_id,'day',q.input->'data'->>'localDate',
    'startTime',q.input->'data'->>'startTime','endTime',q.input->'data'->>'endTime','submittedAt',q.submitted_at,
    'site',w.name,'state',q.state,'original',q.input->'data','workerResponse',q.worker_response,'proposalRevision',q.proposal_revision,'proposal',q.proposal->'data','reviewComment',q.review_comment,'disputeComment',q.dispute_comment)
    ORDER BY (q.state='pending') DESC,q.submitted_at DESC,q.id),'[]'::jsonb))
    FROM (SELECT r.* FROM timeax_core.earlier_shift_requests r WHERE r.agency_id=org ORDER BY (r.state='pending') DESC,r.submitted_at DESC,r.id LIMIT 50) q
    JOIN timeax_core.worksites w ON w.id=q.worksite_id AND w.owner_organization_id=org);
  END IF;
  reviewer:=mem.id;
  SELECT * INTO earlier FROM timeax_core.earlier_shift_requests q
   WHERE q.agency_id=org AND q.id=(p_input->>'id')::uuid AND (mem.role='agency_admin' OR q.worker_id=mem.id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request unavailable' USING ERRCODE='42501'; END IF;
  IF earlier.state<>'pending' THEN
   IF (earlier.state='approved' AND (p_action='earlier-approve' OR p_action='earlier-accept' AND earlier.proposal_revision=(p_input->>'proposalRevision')::int AND earlier.worker_response='accepted')) OR (earlier.state='rejected' AND p_action='earlier-reject') THEN
    RETURN jsonb_build_object('state',earlier.state,'id',earlier.id);
   END IF;
   RAISE EXCEPTION 'Request already decided' USING ERRCODE='23505';
  END IF;
  IF p_action='earlier-reject' THEN
   UPDATE timeax_core.earlier_shift_requests SET state='rejected',reviewed_at=clock_timestamp(),reviewed_by=reviewer WHERE id=earlier.id;
   RETURN jsonb_build_object('state','rejected','id',earlier.id);
  END IF;
  IF p_action='earlier-edit' THEN
   IF (p_input->>'proposalRevision')::int IS DISTINCT FROM earlier.proposal_revision THEN RAISE EXCEPTION 'Revision conflict' USING ERRCODE='23505'; END IF;
   IF COALESCE(length(trim(p_input->>'reviewComment')),0) NOT BETWEEN 2 AND 500
    OR p_input->'data'->>'localDate' IS DISTINCT FROM earlier.input->'data'->>'localDate' THEN
    RAISE EXCEPTION 'Reason and same shift date required' USING ERRCODE='22023';
   END IF;
   UPDATE timeax_core.earlier_shift_requests
    SET proposal=jsonb_set(earlier.input,'{data}',p_input->'data'),proposal_revision=proposal_revision+1,
     review_comment=trim(p_input->>'reviewComment'),worker_response='waiting',dispute_comment=NULL,proposed_by=reviewer
    WHERE id=earlier.id;
   RETURN jsonb_build_object('state','waiting','id',earlier.id);
  END IF;
  IF p_action IN ('earlier-accept','earlier-dispute') THEN
   IF earlier.proposal_revision IS DISTINCT FROM (p_input->>'proposalRevision')::int OR earlier.proposal IS NULL OR earlier.worker_response NOT IN ('waiting','disputed') THEN
    RAISE EXCEPTION 'Revision conflict' USING ERRCODE='23505';
   END IF;
   IF p_action='earlier-dispute' THEN
    IF COALESCE(length(trim(p_input->>'disputeComment')),0) NOT BETWEEN 2 AND 500 THEN RAISE EXCEPTION 'Dispute reason required' USING ERRCODE='22023'; END IF;
    IF earlier.worker_response='disputed' THEN
     IF earlier.dispute_comment IS DISTINCT FROM trim(p_input->>'disputeComment') THEN RAISE EXCEPTION 'Revision conflict' USING ERRCODE='23505'; END IF;
    ELSE
     UPDATE timeax_core.earlier_shift_requests SET worker_response='disputed',dispute_comment=trim(p_input->>'disputeComment') WHERE id=earlier.id;
    END IF;
    RETURN jsonb_build_object('state','disputed','id',earlier.id);
   END IF;
   IF earlier.worker_response<>'waiting' THEN RAISE EXCEPTION 'Dispute awaiting agency' USING ERRCODE='23505'; END IF;
   UPDATE timeax_core.earlier_shift_requests SET worker_response='accepted' WHERE id=earlier.id;
   reviewer:=earlier.proposed_by;
   PERFORM 1 FROM timeax_core.memberships q WHERE q.id=reviewer AND q.organization_id=org AND q.state='active' AND q.role='agency_admin' FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Active agency reviewer required' USING ERRCODE='42501'; END IF;
  ELSIF earlier.worker_response='waiting' THEN
   RAISE EXCEPTION 'Worker decision required' USING ERRCODE='23505';
  END IF;
  SELECT m.* INTO mem FROM timeax_core.memberships m WHERE m.id=earlier.worker_id AND m.organization_id=org AND m.role='worker' AND m.state='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active worker required' USING ERRCODE='42501'; END IF;
  IF p_action='earlier-accept' THEN
   p_input:=jsonb_set(earlier.proposal,'{operationId}',to_jsonb(earlier.id));
  ELSE
   p_input:=jsonb_set(earlier.input,'{operationId}',to_jsonb(earlier.id));
  END IF;
  p_action:='create';
  reviewing:=true;
 END IF;
$new_dispatch$;
 new_projection text:=$projection$   'reviewRequests',CASE WHEN mem.role='worker' THEN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id',r.id,'day',r.input->'data'->>'localDate','startTime',r.input->'data'->>'startTime','endTime',r.input->'data'->>'endTime',
     'submittedAt',r.submitted_at,'site',w.name,'state',r.state,'workerResponse',r.worker_response,'proposalRevision',r.proposal_revision,
     'proposal',r.proposal->'data','reviewComment',r.review_comment,'disputeComment',r.dispute_comment) ORDER BY r.submitted_at DESC,r.id)
    FROM (SELECT x.* FROM timeax_core.earlier_shift_requests x WHERE x.agency_id=org AND x.worker_id=mem.id AND x.state IN ('pending','rejected') ORDER BY x.submitted_at DESC,x.id LIMIT 150) r
    JOIN timeax_core.worksites w ON w.id=r.worksite_id AND w.owner_organization_id=org),'[]') ELSE '[]'::jsonb END,

$projection$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>owner_role
 OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'4029f751f4ab0d6920b578a38485455d7ef5b3f351bc3d445e0b4fb53bbe78e3'
 OR strpos(d,old_block)=0 OR strpos(d,old_time)=0 OR strpos(d,old_dispatch)=0 OR strpos(d,'   ''worksites'',COALESCE')=0 THEN RAISE EXCEPTION 'Unexpected internal timecards definition'; END IF;
 d:=replace(replace(replace(replace(d,old_block,new_block),old_time,new_time),old_dispatch,new_dispatch),'   ''worksites'',COALESCE',new_projection||'   ''worksites'',COALESCE');
 IF NOT had_usage THEN EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE',owner_role,actor); END IF;
 EXECUTE d;
 IF NOT had_usage THEN EXECUTE format('GRANT %I TO %I WITH INHERIT FALSE, SET %s',owner_role,actor,CASE WHEN had_set THEN 'TRUE' ELSE 'FALSE' END); END IF;
END
$patch$;
SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_api.timecards(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex') AS timecards_sha256;
COMMIT;
