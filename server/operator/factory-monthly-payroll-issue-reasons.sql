-- Preserve issue safeguards without calling a helper private to the factory role.
BEGIN;
SET LOCAL lock_timeout='4s';
DO $check$
BEGIN
 IF current_user<>'postgres'
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_core.guard_factory_monthly_publication()'::regprocedure),'UTF8')),'hex')<>'0774c5c2ba091078e6b3f627b352c50c030b9bc018eca246297c80e8e71d36d8'
 THEN RAISE EXCEPTION 'Unexpected factory payroll issuance guard';END IF;
END $check$;

CREATE OR REPLACE FUNCTION timeax_core.guard_factory_monthly_publication() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $guard$
DECLARE d jsonb:=NEW.document->'source';new_org uuid;new_member uuid; first_day date;last_day date;
BEGIN
 IF d->>'kind' IS DISTINCT FROM 'factory' THEN RETURN NEW;END IF;
 IF d->'factoryMonthly' IS DISTINCT FROM 'true'::jsonb THEN
  RAISE EXCEPTION 'Use the monthly factory payroll source' USING ERRCODE='23505';END IF;
 new_org=(d->>'agencyId')::uuid;new_member=(d->>'workerKey')::uuid;
 first_day=(d->>'dateFrom')::date;last_day=(d->>'dateTo')::date;
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-monthly-payroll/'||new_org,0));
 IF NOT EXISTS(SELECT 1 FROM timeax_core.payroll_sources s
   WHERE s.kind='factory' AND s.agency_id=new_org AND s.member_id=new_member AND s.source_id=(d->>'sourceId')::uuid AND s.payload=d) THEN
  RAISE EXCEPTION 'Monthly factory hours changed' USING ERRCODE='23505';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(d->'rows') r WHERE (r#>>'{data,endAt}')::timestamptz>clock_timestamp()) THEN
  RAISE EXCEPTION 'A monthly factory shift has not ended' USING ERRCODE='23505';END IF;
 IF EXISTS(
   SELECT 1 FROM timeax_core.factory_timecard_shifts s
   WHERE s.agency_id=new_org AND s.membership_id=new_member AND s.local_date BETWEEN first_day AND last_day
    AND s.cancelled_at IS NULL AND NOT EXISTS(
     SELECT 1 FROM timeax_core.received_factory_timecards c
     WHERE c.worksite_id=s.worksite_id AND c.agency_id=s.agency_id AND s.local_date BETWEEN c.date_from AND c.date_to
       AND (c.leader_membership_id IS NULL OR c.snapshot->'rows' @> jsonb_build_array(jsonb_build_object('id',s.id)))
    )
 ) THEN RAISE EXCEPTION 'Some monthly factory shifts have not been sent' USING ERRCODE='23505';END IF;
 IF EXISTS(
   SELECT 1 FROM timeax_core.received_factory_timecards r
   JOIN timeax_core.factory_receipt_agency_approvals a ON a.receipt_id=r.id AND a.agency_id=r.agency_id
   WHERE r.agency_id=new_org AND a.approved_at IS NULL AND r.date_from<=last_day AND r.date_to>=first_day
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(r.snapshot->'rows') j WHERE j->>'membershipId'=new_member::text
      AND (j#>>'{data,localDate}')::date BETWEEN first_day AND last_day)
 ) THEN RAISE EXCEPTION 'Some monthly factory deliveries have not been approved' USING ERRCODE='23505';END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.payroll_publications p JOIN timeax_core.payroll_drafts q ON q.id=p.id
   WHERE q.kind='factory' AND q.agency_id=new_org AND q.member_id=new_member
    AND (q.source->>'dateFrom')::date<=last_day AND (q.source->>'dateTo')::date>=first_day)
  THEN RAISE EXCEPTION 'Factory payroll already issued for this month; correction required' USING ERRCODE='23505';END IF;
 RETURN NEW;
END $guard$;
COMMIT;
