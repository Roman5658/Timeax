-- Worker-specific monthly history; only ten row bodies (and their permissions) are read/projected per request.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='45s';
CREATE INDEX factory_timecard_events_worker_page_lookup
 ON timeax_core.factory_timecard_events(shift_id,worksite_id,created_at DESC,id)
 WHERE action IN ('create','worker-request-review','review-request-correct','review-request-reject');
CREATE FUNCTION timeax_core.read_worker_shift_page(p_issuer text,p_subject text,p_org uuid,p_member uuid,p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $body$
DECLARE person uuid; first_day date; next_month date; wanted integer; focus_id uuid; focus_day date;
        from_at timestamptz; until_at timestamptz; include_internal boolean; include_factory boolean;
BEGIN
 IF session_user<>'timeax_factory_timecards_login' THEN RAISE EXCEPTION 'Worker history unavailable' USING ERRCODE='42501'; END IF;
 SELECT i.id INTO person FROM timeax_core.memberships m
 JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.kind='agency' AND o.state='active'
 JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
 JOIN timeax_core.identity_issuers issuer ON issuer.issuer=i.issuer AND issuer.active
 WHERE m.id=p_member AND m.organization_id=p_org AND m.role='worker' AND m.state='active'
   AND i.issuer=p_issuer AND i.subject=p_subject;
 IF NOT FOUND THEN RAISE EXCEPTION 'Worker history unavailable' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object'
    OR NOT(p_input ?& ARRAY['organizationId','month','page','includeInternal','includeFactory'])
    OR (p_input-ARRAY['organizationId','month','page','includeInternal','includeFactory','focusShift','focusDay'])<>'{}'::jsonb
    OR p_input->>'organizationId' IS DISTINCT FROM p_org::text
    OR p_input->>'month' !~ '^(19[0-9]{2}|20[0-9]{2}|21[0-9]{2})-(0[1-9]|1[0-2])$'
    OR jsonb_typeof(p_input->'month') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_input->'page') IS DISTINCT FROM 'number' OR p_input->>'page' !~ '^[1-9][0-9]{0,3}$'
    OR jsonb_typeof(p_input->'includeInternal') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(p_input->'includeFactory') IS DISTINCT FROM 'boolean'
    OR p_input ? 'focusShift' AND (jsonb_typeof(p_input->'focusShift') IS DISTINCT FROM 'string'
       OR p_input->>'focusShift' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
    OR p_input ? 'focusDay' AND (jsonb_typeof(p_input->'focusDay') IS DISTINCT FROM 'string'
       OR p_input->>'focusDay' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
 THEN RAISE EXCEPTION 'Invalid worker history page' USING ERRCODE='22023'; END IF;
 first_day=((p_input->>'month')||'-01')::date; next_month=(first_day+interval '1 month')::date;
 from_at=first_day::timestamp AT TIME ZONE 'Europe/Warsaw'; until_at=next_month::timestamp AT TIME ZONE 'Europe/Warsaw';
 wanted=(p_input->>'page')::integer; focus_id=(p_input->>'focusShift')::uuid; focus_day=(p_input->>'focusDay')::date;
 include_internal=(p_input->>'includeInternal')::boolean; include_factory=(p_input->>'includeFactory')::boolean;
 IF focus_day < first_day OR focus_day >= next_month OR NOT (include_internal OR include_factory)
 THEN RAISE EXCEPTION 'Invalid worker history page' USING ERRCODE='22023'; END IF;
 RETURN (
 WITH scope_sites AS MATERIALIZED(SELECT x.worksite_id FROM timeax_api.my_worksites(p_issuer,p_subject,p_org) x),
 month_keys AS MATERIALIZED(
  SELECT 'internal'::text kind,s.id,s.local_date,s.start_at,s.end_at,(s.data->>'paidMinutes')::integer minutes,
         true confirmed,false requested,false forecast
  FROM timeax_core.timecard_shifts s
  WHERE include_internal AND s.membership_id=p_member AND s.organization_id=p_org AND s.cancelled_at IS NULL
    AND s.start_at>=from_at AND s.start_at<until_at AND s.local_date>=first_day AND s.local_date<next_month
  UNION ALL
  SELECT 'factory',s.id,s.local_date,s.start_at,s.end_at,(s.data->>'paidMinutes')::integer,
         s.state='ready',
         s.source='self' AND s.state='needs-review' AND s.data->>'nfcPresence' IS DISTINCT FROM 'pending',
         COALESCE(s.data->'provisional'='true'::jsonb,false)
             OR (s.end_at>statement_timestamp() AND s.data->'foremanRecorded' IS DISTINCT FROM 'true'::jsonb)
  FROM timeax_core.factory_timecard_shifts s
  WHERE include_factory AND s.membership_id=p_member AND s.agency_id=p_org AND s.cancelled_at IS NULL
    AND s.start_at>=from_at AND s.start_at<until_at AND s.local_date>=first_day AND s.local_date<next_month
    AND EXISTS(SELECT 1 FROM scope_sites w WHERE w.worksite_id=s.worksite_id)
    AND EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants c
      WHERE c.worksite_id=s.worksite_id AND c.organization_id=p_org AND c.state='active')
 ),
 totals AS(
  SELECT count(*) n,COALESCE(sum(minutes) FILTER(WHERE confirmed),0) confirmed,
    COALESCE(sum(minutes) FILTER(WHERE confirmed OR requested),0) recorded,
    COALESCE(sum(minutes) FILTER(WHERE requested AND forecast),0) estimated FROM month_keys
 ),
 ranked AS MATERIALIZED(
  SELECT k.*,row_number() OVER(ORDER BY local_date DESC,start_at,id,kind) rn,
    count(*) OVER(PARTITION BY local_date) daily_total,row_number() OVER(PARTITION BY local_date ORDER BY start_at,end_at,kind,id) daily_index
  FROM month_keys k
 ),
 selected_page AS(
  SELECT LEAST(GREATEST(1,CEIL(t.n/10.0)::integer),COALESCE(
   (SELECT ((min(r.rn)-1)/10+1)::integer FROM ranked r WHERE focus_id IS NOT NULL AND r.kind='factory' AND r.id=focus_id),
   (SELECT ((min(r.rn)-1)/10+1)::integer FROM ranked r WHERE focus_day IS NOT NULL AND r.local_date=focus_day),
   wanted)) p FROM totals t
 ),
 visible AS MATERIALIZED(
  SELECT r.* FROM ranked r CROSS JOIN selected_page p WHERE r.rn>(p.p-1)*10 ORDER BY r.rn LIMIT 10
 ),
 page_rows AS(
  SELECT k.rn,jsonb_build_object('id',s.id,'site',w.name,'data',s.data,'status',CASE WHEN closed.id IS NOT NULL THEN 'archived' ELSE 'recorded' END,
    'source','internal','revision',s.revision,'worksiteId',s.worksite_id,
    'editable',closed.id IS NULL AND EXISTS(SELECT 1 FROM scope_sites q WHERE q.worksite_id=s.worksite_id)
         AND timeax_core.internal_worker_manual_entry(p_org,s.worksite_id,false),
    'cancellable',closed.id IS NULL AND s.revision=1 AND w.owner_organization_id=p_org AND w.active
       AND s.local_date<=(statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
       AND EXISTS(SELECT 1 FROM timeax_core.timecard_revisions r WHERE r.shift_id=s.id AND r.revision=1 AND r.actor_identity=person
        AND(r.reason='created' OR r.reason='created through stationary NFC' AND r.input->>'source'='nfc-stationary-web'))
       AND EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=p_org AND g.worksite_id=s.worksite_id
        AND g.membership_id=p_member AND g.state='active' AND g.valid_from<=clock_timestamp()
        AND(g.valid_until IS NULL OR g.valid_until>clock_timestamp() AND s.end_at<=g.valid_until))
       AND NOT EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.organization_id=p_org AND c.worksite_id=s.worksite_id
        AND c.date_from<=((s.end_at-interval '1 microsecond') AT TIME ZONE 'Europe/Warsaw')::date AND c.date_to>=s.local_date)
       AND NOT timeax_core.worker_shift_in_payroll(p_org,p_member,s.id)
       AND NOT EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q WHERE q.agency_id=p_org AND q.worker_id=p_member
        AND(q.state='pending' AND q.input->>'id'=s.id::text OR q.state='approved' AND q.shift_id=s.id)),
    'pendingCorrection',EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q WHERE q.agency_id=p_org AND q.worker_id=p_member
       AND q.state='pending' AND q.input->>'id'=s.id::text)
  ) AS body
  FROM visible k JOIN timeax_core.timecard_shifts s ON k.kind='internal' AND s.id=k.id
  JOIN timeax_core.worksites w ON w.id=s.worksite_id
  LEFT JOIN LATERAL(SELECT c.id FROM timeax_core.internal_timecards c WHERE c.organization_id=p_org AND c.worksite_id=s.worksite_id
    AND s.local_date BETWEEN c.date_from AND c.date_to LIMIT 1) closed ON true
  UNION ALL
  SELECT k.rn,jsonb_build_object('id',s.id,'site',w.name,'data',s.data-'nfcForemanProposal',
    'status',CASE WHEN flags.sent THEN 'sent' ELSE s.state END,'source','factory','revision',s.revision,'worksiteId',s.worksite_id,
    'pendingNfcPresence',flags.presence,'provisional',k.requested AND k.forecast AND NOT flags.sent,
    'selfRecorded',k.requested AND NOT flags.sent,
    'editable',k.requested AND NOT flags.sent AND NOT (s.data ? 'nfcTaps') AND grant_row.worksite_id IS NOT NULL,
    'validFrom',grant_row.valid_from,'validUntil',grant_row.valid_until,
    'cancellable',k.requested AND NOT flags.sent AND NOT (s.data ? 'nfcTaps')
      AND grant_row.worksite_id IS NOT NULL AND COALESCE(create_event.input->>'source','')<>'nfc-stationary-web' AND create_event.id IS NOT NULL AND NOT flags.payroll,
    'reviewRequest',CASE WHEN s.state='needs-review' AND NOT flags.sent
     THEN CASE rr.action WHEN 'worker-request-review' THEN rr.input->>'reason' WHEN 'review-request-correct' THEN rr.result->>'workerReason' END END,
    'canRequestReview',s.source='self' AND s.state IN ('ready','needs-review') AND s.end_at<=statement_timestamp()
     AND s.data->'provisional' IS DISTINCT FROM 'true'::jsonb AND NOT flags.presence AND NOT flags.sent
     AND NOT flags.payroll AND NOT(s.data ? 'nfcForemanProposal') AND grant_row.worksite_id IS NOT NULL
     AND create_event.id IS NOT NULL AND ((s.data ? 'nfcTaps') AND create_event.input->>'source'='nfc-stationary-web'
       OR NOT(s.data ? 'nfcTaps') AND create_event.input->>'source' IS DISTINCT FROM 'nfc-stationary-web')
     AND rr.action IS DISTINCT FROM 'worker-request-review',
    'reviewUnavailable',CASE WHEN s.source<>'self' THEN NULL
      WHEN rr.action IN ('worker-request-review','review-request-correct') AND s.state='needs-review' AND NOT flags.sent THEN 'requested'
      WHEN flags.sent THEN 'closed' WHEN flags.presence THEN 'attendance'
      WHEN k.requested AND k.forecast THEN 'unfinished' WHEN s.state='needs-confirmation' THEN 'confirmation' ELSE 'unavailable' END
  ) AS body
  FROM visible k JOIN timeax_core.factory_timecard_shifts s ON k.kind='factory' AND s.id=k.id
  JOIN timeax_core.worksites w ON w.id=s.worksite_id
  -- Same receipt lock as factory_receipt_locks_shift; keep the private helper's ACL closed.
  CROSS JOIN LATERAL(SELECT EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards c
    WHERE c.worksite_id=s.worksite_id AND c.agency_id=p_org AND s.local_date BETWEEN c.date_from AND c.date_to
     AND(c.leader_membership_id IS NULL OR c.snapshot->'rows' @> jsonb_build_array(jsonb_build_object('id',s.id)))) sent,
    COALESCE(s.data->>'nfcPresence'='pending',false) presence, timeax_core.factory_manual_shift_in_payroll(p_org,p_member,s.id) payroll) flags
  -- Match the active factory_shift_worker predicate (no interval arguments on this permission display).
  LEFT JOIN LATERAL(SELECT g.worksite_id,g.valid_from,g.valid_until FROM timeax_core.worksite_membership_grants g
    JOIN timeax_core.memberships m ON m.id=g.membership_id AND m.organization_id=g.organization_id
    JOIN timeax_core.identities i ON i.id=m.identity_id JOIN timeax_core.identity_issuers ss ON ss.issuer=i.issuer
    JOIN timeax_core.organizations a ON a.id=m.organization_id
    JOIN timeax_core.worksite_organization_grants c ON c.worksite_id=g.worksite_id AND c.organization_id=g.organization_id
    JOIN timeax_core.worksites ws ON ws.id=g.worksite_id JOIN timeax_core.organizations f ON f.id=ws.owner_organization_id
    WHERE g.organization_id=p_org AND g.membership_id=p_member AND g.worksite_id=s.worksite_id
      AND m.role='worker' AND m.organization_kind='agency' AND m.state='active' AND i.active AND ss.active AND a.state='active'
      AND ws.active AND f.state='active' AND f.kind='factory' AND c.state='active' AND g.state='active'
      AND g.valid_from<=statement_timestamp() AND(g.valid_until IS NULL OR g.valid_until>statement_timestamp())
    LIMIT 1) grant_row ON true
  LEFT JOIN LATERAL(SELECT e.id,e.input FROM timeax_core.factory_timecard_events e
    WHERE e.shift_id=s.id AND e.worksite_id=s.worksite_id AND e.action='create' AND e.actor_identity=person ORDER BY e.created_at,e.id LIMIT 1) create_event ON true
  LEFT JOIN LATERAL(SELECT e.action,e.input,e.result FROM timeax_core.factory_timecard_events e
    WHERE e.shift_id=s.id AND e.worksite_id=s.worksite_id AND e.action IN ('worker-request-review','review-request-correct','review-request-reject')
      AND e.result->>'revision'=s.revision::text ORDER BY e.created_at DESC,e.id LIMIT 1) rr ON true
 )
 SELECT jsonb_build_object('organizationId',p_org,'membershipId',p_member,'month',p_input->>'month',
   'page',sp.p,'pageCount',GREATEST(1,CEIL(t.n/10.0)::integer),'total',t.n,
   'totals',jsonb_build_object('recorded',t.recorded,'confirmed',t.confirmed,'estimated',t.estimated),
   'shifts',COALESCE((SELECT jsonb_agg((CASE WHEN pr.body->'canRequestReview'='true'::jsonb THEN pr.body-'reviewUnavailable' ELSE pr.body END)||CASE WHEN k.daily_total<2 THEN '{}'::jsonb ELSE jsonb_build_object('dayMark',jsonb_build_object(
       'index',k.daily_index,'total',k.daily_total,'kind',CASE WHEN EXISTS(SELECT 1 FROM month_keys o WHERE o.local_date=k.local_date
         AND(o.kind<>k.kind OR o.id<>k.id) AND o.start_at=k.start_at AND o.end_at=k.end_at) THEN 'duplicate'
       WHEN EXISTS(SELECT 1 FROM month_keys o WHERE o.local_date=k.local_date AND(o.kind<>k.kind OR o.id<>k.id)
         AND o.start_at<k.end_at AND k.start_at<o.end_at) THEN 'overlap' ELSE 'check' END)) END ORDER BY pr.rn)
     FROM page_rows pr JOIN visible k ON k.rn=pr.rn),'[]'::jsonb),
   'reviewRequests',CASE WHEN include_internal THEN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id',r.id,'day',r.input->'data'->>'localDate','startTime',r.input->'data'->>'startTime','endTime',r.input->'data'->>'endTime',
     'submittedAt',r.submitted_at,'site',w.name,'state',r.state,'targetShiftId',r.input->>'id','workerResponse',r.worker_response,'proposalRevision',r.proposal_revision,
     'proposal',r.proposal->'data','reviewComment',r.review_comment,'disputeComment',r.dispute_comment) ORDER BY r.submitted_at DESC,r.id)
    FROM (SELECT x.* FROM timeax_core.earlier_shift_requests x WHERE x.agency_id=p_org AND x.worker_id=p_member AND x.state IN ('pending','rejected')
      AND x.input->'data'->>'localDate' BETWEEN first_day::text AND (next_month-1)::text ORDER BY x.submitted_at DESC,x.id LIMIT 150) r
    JOIN timeax_core.worksites w ON w.id=r.worksite_id AND w.owner_organization_id=p_org),'[]'::jsonb) ELSE '[]'::jsonb END)
 FROM totals t CROSS JOIN selected_page sp);
END $body$;
REVOKE ALL ON FUNCTION timeax_core.read_worker_shift_page(text,text,uuid,uuid,jsonb)
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login;
GRANT EXECUTE ON FUNCTION timeax_core.read_worker_shift_page(text,text,uuid,uuid,jsonb) TO timeax_factory_timecards_owner;
COMMIT;
