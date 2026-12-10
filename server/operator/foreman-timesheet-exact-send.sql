-- Allow an explicitly previewed subset of workers to be sent to one agency.
-- Compare the exact visible IDs/revisions under the existing locked write.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='40s';
DO $rewrite$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_timecards_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd'
  THEN RAISE EXCEPTION 'Unreviewed factory timecards function'; END IF;
 IF length(def)-length(replace(def,$from0$ effective_mode text; team_mode_revision integer; mode_owner uuid; proposed_start timestamptz;$from0$,''))<>length($from0$ effective_mode text; team_mode_revision integer; mode_owner uuid; proposed_start timestamptz;$from0$)
  THEN RAISE EXCEPTION 'Unexpected exact send anchor 0'; END IF;
 def:=replace(def,$from0$ effective_mode text; team_mode_revision integer; mode_owner uuid; proposed_start timestamptz;$from0$,$to0$ effective_mode text; team_mode_revision integer; mode_owner uuid; proposed_start timestamptz; selection_workers uuid[]; actual_digest text;$to0$);
 IF length(def)-length(replace(def,$from1$ ELSIF p_action='send' THEN

  IF NOT leader THEN RAISE EXCEPTION 'Assigned leader required' USING ERRCODE='42501';END IF;

  agency=(p_input->>'agencyId')::uuid;firstday=(p_input->>'dateFrom')::date;lastday=(p_input->>'dateTo')::date;

  IF firstday IS NULL OR lastday IS NULL OR firstday>lastday OR lastday-firstday>=366 OR lastday>(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Period required' USING ERRCODE='22023';END IF;

  PERFORM 1 FROM timeax_core.worksite_organization_grants g JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE g.worksite_id=site_id AND g.organization_id=agency AND g.state='active' AND a.state='active' FOR SHARE OF g,a;

  IF NOT FOUND THEN RAISE EXCEPTION 'Active connection required' USING ERRCODE='42501';END IF;

  -- The site lock taken above serializes send, new shifts, and team changes.
  -- Multiple leaders may send overlapping calendar dates, never the same shift.
  IF EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s
    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id)
    AND (s.state<>'ready' OR s.end_at>clock_timestamp() OR s.data->'provisional'='true'::jsonb)) THEN RAISE EXCEPTION 'Unresolved shifts' USING ERRCODE='P0002';END IF;

  SELECT jsonb_agg(jsonb_build_object('id',s.id,'membershipId',s.membership_id,'revision',s.revision,'source',s.source,'state',s.state,'data',s.data)
    ORDER BY s.local_date,s.start_at,s.id) INTO rows_json FROM timeax_core.factory_timecard_shifts s
    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday AND s.state='ready'
    AND s.end_at<=clock_timestamp() AND s.data->'provisional' IS DISTINCT FROM 'true'::jsonb
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id);

  IF rows_json IS NULL THEN RAISE EXCEPTION 'No unsent shifts in own team' USING ERRCODE='22023';END IF;

  INSERT INTO timeax_core.received_factory_timecards(worksite_id,agency_id,date_from,date_to,created_by,snapshot,leader_membership_id)
   VALUES(site_id,agency,firstday,lastday,principal,jsonb_build_object('version',1,'source','connected-factory','status','received','organizationId',agency,'factoryId',site.owner_organization_id,'factoryName',(SELECT name FROM timeax_core.organizations WHERE id=site.owner_organization_id),'agencyName',(SELECT name FROM timeax_core.organizations WHERE id=agency),'worksiteId',site_id,'worksiteName',site.name,'dateFrom',firstday,'dateTo',lastday,'timeZone','Europe/Warsaw','rows',rows_json,'paidMinutes',(SELECT sum((r->'data'->>'paidMinutes')::int) FROM jsonb_array_elements(rows_json) r),'grossMinutes',(SELECT sum((r->'data'->>'grossMinutes')::int) FROM jsonb_array_elements(rows_json) r)),mem.id) RETURNING * INTO sheet;

  result=jsonb_build_object('id',sheet.id,'state','received');
$from1$,''))<>length($from1$ ELSIF p_action='send' THEN

  IF NOT leader THEN RAISE EXCEPTION 'Assigned leader required' USING ERRCODE='42501';END IF;

  agency=(p_input->>'agencyId')::uuid;firstday=(p_input->>'dateFrom')::date;lastday=(p_input->>'dateTo')::date;

  IF firstday IS NULL OR lastday IS NULL OR firstday>lastday OR lastday-firstday>=366 OR lastday>(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Period required' USING ERRCODE='22023';END IF;

  PERFORM 1 FROM timeax_core.worksite_organization_grants g JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE g.worksite_id=site_id AND g.organization_id=agency AND g.state='active' AND a.state='active' FOR SHARE OF g,a;

  IF NOT FOUND THEN RAISE EXCEPTION 'Active connection required' USING ERRCODE='42501';END IF;

  -- The site lock taken above serializes send, new shifts, and team changes.
  -- Multiple leaders may send overlapping calendar dates, never the same shift.
  IF EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s
    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id)
    AND (s.state<>'ready' OR s.end_at>clock_timestamp() OR s.data->'provisional'='true'::jsonb)) THEN RAISE EXCEPTION 'Unresolved shifts' USING ERRCODE='P0002';END IF;

  SELECT jsonb_agg(jsonb_build_object('id',s.id,'membershipId',s.membership_id,'revision',s.revision,'source',s.source,'state',s.state,'data',s.data)
    ORDER BY s.local_date,s.start_at,s.id) INTO rows_json FROM timeax_core.factory_timecard_shifts s
    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday AND s.state='ready'
    AND s.end_at<=clock_timestamp() AND s.data->'provisional' IS DISTINCT FROM 'true'::jsonb
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id);

  IF rows_json IS NULL THEN RAISE EXCEPTION 'No unsent shifts in own team' USING ERRCODE='22023';END IF;

  INSERT INTO timeax_core.received_factory_timecards(worksite_id,agency_id,date_from,date_to,created_by,snapshot,leader_membership_id)
   VALUES(site_id,agency,firstday,lastday,principal,jsonb_build_object('version',1,'source','connected-factory','status','received','organizationId',agency,'factoryId',site.owner_organization_id,'factoryName',(SELECT name FROM timeax_core.organizations WHERE id=site.owner_organization_id),'agencyName',(SELECT name FROM timeax_core.organizations WHERE id=agency),'worksiteId',site_id,'worksiteName',site.name,'dateFrom',firstday,'dateTo',lastday,'timeZone','Europe/Warsaw','rows',rows_json,'paidMinutes',(SELECT sum((r->'data'->>'paidMinutes')::int) FROM jsonb_array_elements(rows_json) r),'grossMinutes',(SELECT sum((r->'data'->>'grossMinutes')::int) FROM jsonb_array_elements(rows_json) r)),mem.id) RETURNING * INTO sheet;

  result=jsonb_build_object('id',sheet.id,'state','received');
$from1$)
  THEN RAISE EXCEPTION 'Unexpected exact send anchor 1'; END IF;
 def:=replace(def,$from1$ ELSIF p_action='send' THEN

  IF NOT leader THEN RAISE EXCEPTION 'Assigned leader required' USING ERRCODE='42501';END IF;

  agency=(p_input->>'agencyId')::uuid;firstday=(p_input->>'dateFrom')::date;lastday=(p_input->>'dateTo')::date;

  IF firstday IS NULL OR lastday IS NULL OR firstday>lastday OR lastday-firstday>=366 OR lastday>(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Period required' USING ERRCODE='22023';END IF;

  PERFORM 1 FROM timeax_core.worksite_organization_grants g JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE g.worksite_id=site_id AND g.organization_id=agency AND g.state='active' AND a.state='active' FOR SHARE OF g,a;

  IF NOT FOUND THEN RAISE EXCEPTION 'Active connection required' USING ERRCODE='42501';END IF;

  -- The site lock taken above serializes send, new shifts, and team changes.
  -- Multiple leaders may send overlapping calendar dates, never the same shift.
  IF EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s
    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id)
    AND (s.state<>'ready' OR s.end_at>clock_timestamp() OR s.data->'provisional'='true'::jsonb)) THEN RAISE EXCEPTION 'Unresolved shifts' USING ERRCODE='P0002';END IF;

  SELECT jsonb_agg(jsonb_build_object('id',s.id,'membershipId',s.membership_id,'revision',s.revision,'source',s.source,'state',s.state,'data',s.data)
    ORDER BY s.local_date,s.start_at,s.id) INTO rows_json FROM timeax_core.factory_timecard_shifts s
    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday AND s.state='ready'
    AND s.end_at<=clock_timestamp() AND s.data->'provisional' IS DISTINCT FROM 'true'::jsonb
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id);

  IF rows_json IS NULL THEN RAISE EXCEPTION 'No unsent shifts in own team' USING ERRCODE='22023';END IF;

  INSERT INTO timeax_core.received_factory_timecards(worksite_id,agency_id,date_from,date_to,created_by,snapshot,leader_membership_id)
   VALUES(site_id,agency,firstday,lastday,principal,jsonb_build_object('version',1,'source','connected-factory','status','received','organizationId',agency,'factoryId',site.owner_organization_id,'factoryName',(SELECT name FROM timeax_core.organizations WHERE id=site.owner_organization_id),'agencyName',(SELECT name FROM timeax_core.organizations WHERE id=agency),'worksiteId',site_id,'worksiteName',site.name,'dateFrom',firstday,'dateTo',lastday,'timeZone','Europe/Warsaw','rows',rows_json,'paidMinutes',(SELECT sum((r->'data'->>'paidMinutes')::int) FROM jsonb_array_elements(rows_json) r),'grossMinutes',(SELECT sum((r->'data'->>'grossMinutes')::int) FROM jsonb_array_elements(rows_json) r)),mem.id) RETURNING * INTO sheet;

  result=jsonb_build_object('id',sheet.id,'state','received');
$from1$,$to1$ ELSIF p_action='send' THEN

  IF NOT leader THEN RAISE EXCEPTION 'Assigned leader required' USING ERRCODE='42501';END IF;

  agency=(p_input->>'agencyId')::uuid;firstday=(p_input->>'dateFrom')::date;lastday=(p_input->>'dateTo')::date;
  IF p_input ? 'expectedDigest' AND (jsonb_typeof(p_input->'expectedDigest') IS DISTINCT FROM 'string'
      OR p_input->>'expectedDigest' !~ '^[a-f0-9]{64}$')
   THEN RAISE EXCEPTION 'Exact selection required' USING ERRCODE='22023';END IF;
  IF p_input ? 'workerIds' THEN
   IF NOT (p_input ? 'expectedDigest') OR jsonb_typeof(p_input->'workerIds') IS DISTINCT FROM 'array'
    THEN RAISE EXCEPTION 'Exact workers required' USING ERRCODE='22023';END IF;
   IF jsonb_array_length(p_input->'workerIds') NOT BETWEEN 1 AND 100
    THEN RAISE EXCEPTION 'Invalid worker selection' USING ERRCODE='22023';END IF;
   SELECT array_agg(DISTINCT selected.value::uuid) INTO selection_workers
    FROM jsonb_array_elements_text(p_input->'workerIds') selected(value) WHERE selected.value IS NOT NULL;
   IF COALESCE(cardinality(selection_workers),0)<>jsonb_array_length(p_input->'workerIds')
    THEN RAISE EXCEPTION 'Invalid worker selection' USING ERRCODE='22023';END IF;
  END IF;

  IF firstday IS NULL OR lastday IS NULL OR firstday>lastday OR lastday-firstday>=366 OR lastday>(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Period required' USING ERRCODE='22023';END IF;

  PERFORM 1 FROM timeax_core.worksite_organization_grants g JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE g.worksite_id=site_id AND g.organization_id=agency AND g.state='active' AND a.state='active' FOR SHARE OF g,a;

  IF NOT FOUND THEN RAISE EXCEPTION 'Active connection required' USING ERRCODE='42501';END IF;

  -- The site lock taken above serializes send, new shifts, and team changes.
  -- Multiple leaders may send overlapping calendar dates, never the same shift.
  IF EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s
    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday
    AND (selection_workers IS NULL OR s.membership_id=ANY(selection_workers))
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id)
    AND (s.state<>'ready' OR s.end_at>clock_timestamp() OR s.data->'provisional'='true'::jsonb)) THEN RAISE EXCEPTION 'Unresolved shifts' USING ERRCODE='P0002';END IF;

  SELECT jsonb_agg(jsonb_build_object('id',s.id,'membershipId',s.membership_id,'revision',s.revision,'source',s.source,'state',s.state,'data',s.data)
    ORDER BY s.local_date,s.start_at,s.id) INTO rows_json FROM timeax_core.factory_timecard_shifts s
    WHERE s.cancelled_at IS NULL AND s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday AND s.state='ready'
    AND s.end_at<=clock_timestamp() AND s.data->'provisional' IS DISTINCT FROM 'true'::jsonb
    AND (selection_workers IS NULL OR s.membership_id=ANY(selection_workers))
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id);

  IF rows_json IS NULL THEN RAISE EXCEPTION 'No unsent shifts in own team' USING ERRCODE='22023';END IF;

  IF p_input ? 'expectedDigest' THEN
   SELECT encode(sha256(convert_to(string_agg((r->>'id')||':'||(r->>'revision'),',' ORDER BY (r->>'id') COLLATE "C"),'UTF8')),'hex')
    INTO actual_digest FROM jsonb_array_elements(rows_json) r;
   IF actual_digest IS DISTINCT FROM p_input->>'expectedDigest'
    THEN RAISE EXCEPTION 'Timesheet preview changed' USING ERRCODE='23505';END IF;
  END IF;

  INSERT INTO timeax_core.received_factory_timecards(worksite_id,agency_id,date_from,date_to,created_by,snapshot,leader_membership_id)
   VALUES(site_id,agency,firstday,lastday,principal,jsonb_build_object('version',1,'source','connected-factory','status','received','organizationId',agency,'factoryId',site.owner_organization_id,'factoryName',(SELECT name FROM timeax_core.organizations WHERE id=site.owner_organization_id),'agencyName',(SELECT name FROM timeax_core.organizations WHERE id=agency),'worksiteId',site_id,'worksiteName',site.name,'dateFrom',firstday,'dateTo',lastday,'timeZone','Europe/Warsaw','rows',rows_json,'paidMinutes',(SELECT sum((r->'data'->>'paidMinutes')::int) FROM jsonb_array_elements(rows_json) r),'grossMinutes',(SELECT sum((r->'data'->>'grossMinutes')::int) FROM jsonb_array_elements(rows_json) r)),mem.id) RETURNING * INTO sheet;

  result=jsonb_build_object('id',sheet.id,'state','received')||CASE WHEN p_input ? 'expectedDigest'
    THEN jsonb_build_object('rowsCount',jsonb_array_length(rows_json)) ELSE '{}'::jsonb END;
$to1$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4'
  THEN RAISE EXCEPTION 'Unreviewed exact timesheet send result'; END IF;
 SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
   EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
   borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4'
  THEN RAISE EXCEPTION 'Unexpected persisted exact timesheet send result'; END IF;
 IF NOT borrowed THEN RETURN; END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $rewrite$;
COMMIT;
