-- Scope new connected-factory receipts to the sending foreman's own shifted workers.
-- Prerequisites: leader_team_has_worker and connected_nfc_is_enabled helpers.
-- Releases must pin the reviewed function transition: 30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f -> c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951.
BEGIN;
CREATE TEMP TABLE foreman_timecards_lease ON COMMIT DROP AS
SELECT has_schema_privilege('timeax_factory_timecards_owner','timeax_core','CREATE') AS had_create,
 m.admin_option,m.inherit_option,m.set_option
FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Expected Timeax migration operator'; END IF;
 EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 IF NOT (SELECT had_create FROM pg_temp.foreman_timecards_lease) THEN
  EXECUTE 'GRANT CREATE ON SCHEMA timeax_core TO timeax_factory_timecards_owner';
 END IF;
END $lease$;

ALTER TABLE timeax_core.received_factory_timecards ADD COLUMN leader_membership_id uuid;
-- Old receipts retain their whole-period semantics and uniqueness. New receipts
-- are immutable and may share periods, but the site-wide transaction lock
-- and per-shift lookup below prevent duplicate inclusion.
ALTER TABLE timeax_core.received_factory_timecards
 DROP CONSTRAINT received_factory_timecards_worksite_id_agency_id_date_from__key;
CREATE UNIQUE INDEX received_factory_timecards_legacy_period
 ON timeax_core.received_factory_timecards(worksite_id,agency_id,date_from,date_to)
 WHERE leader_membership_id IS NULL;
CREATE INDEX received_factory_timecards_scope_period
 ON timeax_core.received_factory_timecards(worksite_id,agency_id,date_from,date_to);

CREATE FUNCTION timeax_core.factory_receipt_locks_shift(p_site uuid,p_agency uuid,p_day date,p_shift uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $lock$
 SELECT EXISTS(
  SELECT 1 FROM timeax_core.received_factory_timecards c
  WHERE c.worksite_id=p_site AND c.agency_id=p_agency AND p_day BETWEEN c.date_from AND c.date_to
    AND (c.leader_membership_id IS NULL OR p_shift IS NOT NULL AND
       c.snapshot->'rows' @> jsonb_build_array(jsonb_build_object('id',p_shift)))
 );
$lock$;
ALTER FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid) OWNER TO timeax_factory_timecards_owner;
REVOKE ALL ON FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid) TO timeax_nfc_calendar_owner;

CREATE TABLE timeax_core.factory_foreman_timecard_modes(
 worksite_id uuid NOT NULL,
 leader_membership_id uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('self','attendance')),
 revision integer NOT NULL CHECK(revision>0),
 PRIMARY KEY(worksite_id,leader_membership_id)
);
ALTER TABLE timeax_core.factory_foreman_timecard_modes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.factory_foreman_timecard_modes FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login;
GRANT SELECT,INSERT,UPDATE ON timeax_core.factory_foreman_timecard_modes TO timeax_factory_timecards_owner;
CREATE POLICY factory_foreman_mode_private ON timeax_core.factory_foreman_timecard_modes
 TO timeax_factory_timecards_owner USING(true) WITH CHECK(true);

DO $migration$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 current_def text:=pg_get_functiondef(target);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_timecards_owner'
 OR encode(sha256(convert_to(current_def,'UTF8')),'hex')<>'30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f'
 THEN RAISE EXCEPTION 'Unexpected factory timecards procedure; re-review before installing';END IF;
 current_def:=replace(current_def,$from0$  'agencies',CASE WHEN mem.role='team_leader' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('worksiteId',g.worksite_id,'id',g.organization_id,'name',a.name)) FROM timeax_core.worksite_organization_grants g JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE g.state='active' AND a.state='active' AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w WHERE w.worksite_id=g.worksite_id)),'[]') ELSE '[]'::jsonb END,$from0$,$to0$  'agencies',CASE WHEN mem.role='team_leader' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('worksiteId',g.worksite_id,'id',g.organization_id,'name',a.name)) FROM timeax_core.worksite_organization_grants g JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE g.state='active' AND a.state='active' AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w WHERE w.worksite_id=g.worksite_id) AND EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants aw WHERE aw.worksite_id=g.worksite_id AND aw.organization_id=a.id AND timeax_core.leader_team_has_worker(mem.id,aw.membership_id,g.worksite_id))),'[]') ELSE '[]'::jsonb END,$to0$);
 current_def:=replace(current_def,$from1$  'assignments',CASE WHEN mem.role IN ('team_leader','worker','factory_admin') THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('worksiteId',g.worksite_id,'membershipId',m.id,'agencyId',m.organization_id,'agencyName',a.name))$from1$,$to1$  'assignments',CASE WHEN mem.role IN ('team_leader','worker','factory_admin') THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('worksiteId',g.worksite_id,'membershipId',m.id,'agencyId',m.organization_id,'agencyName',a.name,'validFrom',CASE WHEN mem.role='worker' THEN g.valid_from ELSE NULL END,'validUntil',CASE WHEN mem.role='worker' THEN g.valid_until ELSE NULL END,'nfc',timeax_core.connected_nfc_is_enabled(g.worksite_id,m.organization_id)))$to1$);
 current_def:=replace(current_def,$from2$   AND (mem.role='team_leader' OR mem.role='worker' AND m.id=mem.id OR mem.role='factory_admin' AND EXISTS($from2$,$to2$   AND (mem.role='team_leader' AND timeax_core.leader_team_has_worker(mem.id,m.id,g.worksite_id) OR mem.role='worker' AND m.id=mem.id OR mem.role='factory_admin' AND EXISTS($to2$);
 current_def:=replace(current_def,$from3$        AND NOT EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards archived
                        WHERE archived.worksite_id=s.worksite_id AND archived.agency_id=org
                          AND s.local_date BETWEEN archived.date_from AND archived.date_to)$from3$,$to3$        AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,org,s.local_date,s.id)$to3$);
 current_def:=replace(current_def,$from4$  'shifts',CASE WHEN mem.role IN ('team_leader','worker','factory_admin') THEN COALESCE((SELECT jsonb_agg(to_jsonb(s)||jsonb_build_object('sent',EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards c WHERE c.worksite_id=s.worksite_id AND c.agency_id=s.agency_id AND s.local_date BETWEEN c.date_from AND c.date_to)) ORDER BY s.local_date,s.start_at,s.id)$from4$,$to4$  'shifts',CASE WHEN mem.role IN ('team_leader','worker','factory_admin') THEN COALESCE((SELECT jsonb_agg(to_jsonb(s)||jsonb_build_object('sent',timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id),
    'needsConfirmationAt',CASE WHEN mem.role='worker' AND s.state='needs-confirmation' THEN
      COALESCE((SELECT max(e.created_at) FROM timeax_core.factory_timecard_events e WHERE e.worksite_id=s.worksite_id AND e.shift_id=s.id AND e.action IN ('create','correct')),s.created_at) ELSE NULL END) ORDER BY s.local_date,s.start_at,s.id)$to4$);
 current_def:=replace(current_def,$from5$   AND (mem.role='team_leader' OR mem.role='worker' AND s.membership_id=mem.id OR mem.role='factory_admin' AND ($from5$,$to5$   AND (mem.role='team_leader' AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,s.worksite_id) OR mem.role='worker' AND s.membership_id=mem.id OR mem.role='factory_admin' AND ($to5$);
 current_def:=replace(current_def,$from6$ ) OR mem.role='agency_admin' AND c.agency_id=org OR mem.role='team_leader' AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.worksite_id JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE w.worksite_id=c.worksite_id AND g.organization_id=c.agency_id AND g.state='active' AND a.state='active')),'[]'));$from6$,$to6$ ) OR mem.role='agency_admin' AND c.agency_id=org OR mem.role='team_leader' AND c.leader_membership_id=mem.id AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.worksite_id JOIN timeax_core.organizations a ON a.id=g.organization_id WHERE w.worksite_id=c.worksite_id AND g.organization_id=c.agency_id AND g.state='active' AND a.state='active')),'[]'));$to6$);
 current_def:=replace(current_def,$from7$ ) OR mem.role='agency_admin' AND sheet.agency_id=org OR mem.role='team_leader' AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.worksite_id WHERE w.worksite_id=sheet.worksite_id AND g.organization_id=sheet.agency_id AND g.state='active')) THEN RAISE EXCEPTION 'Own archive required' USING ERRCODE='42501';END IF;$from7$,$to7$ ) OR mem.role='agency_admin' AND sheet.agency_id=org OR mem.role='team_leader' AND sheet.leader_membership_id=mem.id AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) w JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=w.worksite_id WHERE w.worksite_id=sheet.worksite_id AND g.organization_id=sheet.agency_id AND g.state='active')) THEN RAISE EXCEPTION 'Own archive required' USING ERRCODE='42501';END IF;$to7$);
 current_def:=replace(current_def,$from8$  IF NOT FOUND OR NOT (leader OR mem.role='worker' AND entry.membership_id=mem.id) OR NOT EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants WHERE worksite_id=site_id AND organization_id=entry.agency_id AND state='active') THEN RAISE EXCEPTION 'Own shift required' USING ERRCODE='42501';END IF;$from8$,$to8$  IF NOT FOUND OR NOT (leader AND timeax_core.leader_team_has_worker(mem.id,entry.membership_id,site_id) OR mem.role='worker' AND entry.membership_id=mem.id) OR NOT EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants WHERE worksite_id=site_id AND organization_id=entry.agency_id AND state='active') THEN RAISE EXCEPTION 'Own shift required' USING ERRCODE='42501';END IF;$to8$);
 current_def:=replace(current_def,$from9$  SELECT * INTO sheet FROM timeax_core.received_factory_timecards WHERE worksite_id=site_id AND agency_id=agency AND date_from=firstday AND date_to=lastday;

  IF FOUND THEN RETURN jsonb_build_object('id',sheet.id,'state','received');END IF;

  IF EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards WHERE worksite_id=site_id AND agency_id=agency AND date_from<=lastday AND date_to>=firstday) THEN RAISE EXCEPTION 'Period sent' USING ERRCODE='P0001';END IF;

  IF EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts WHERE worksite_id=site_id AND agency_id=agency AND local_date BETWEEN firstday AND lastday AND state<>'ready') THEN RAISE EXCEPTION 'Unresolved shifts' USING ERRCODE='P0002';END IF;

  SELECT jsonb_agg(jsonb_build_object('id',s.id,'membershipId',s.membership_id,'revision',s.revision,'source',s.source,'state',s.state,'data',s.data) ORDER BY s.local_date,s.start_at,s.id) INTO rows_json FROM timeax_core.factory_timecard_shifts s WHERE s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday;

  IF rows_json IS NULL THEN RAISE EXCEPTION 'Empty period' USING ERRCODE='22023';END IF;

  INSERT INTO timeax_core.received_factory_timecards(worksite_id,agency_id,date_from,date_to,created_by,snapshot)

   VALUES(site_id,agency,firstday,lastday,principal,jsonb_build_object('version',1,'source','connected-factory','status','received','organizationId',agency,'factoryId',site.owner_organization_id,'factoryName',(SELECT name FROM timeax_core.organizations WHERE id=site.owner_organization_id),'agencyName',(SELECT name FROM timeax_core.organizations WHERE id=agency),'worksiteId',site_id,'worksiteName',site.name,'dateFrom',firstday,'dateTo',lastday,'timeZone','Europe/Warsaw','rows',rows_json,'paidMinutes',(SELECT sum((r->'data'->>'paidMinutes')::int) FROM jsonb_array_elements(rows_json) r),'grossMinutes',(SELECT sum((r->'data'->>'grossMinutes')::int) FROM jsonb_array_elements(rows_json) r))) RETURNING * INTO sheet;$from9$,$to9$  -- The site lock taken above serializes send, new shifts, and team changes.
  -- Multiple leaders may send overlapping calendar dates, never the same shift.
  IF EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts s
    WHERE s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id)
    AND s.state<>'ready') THEN RAISE EXCEPTION 'Unresolved shifts' USING ERRCODE='P0002';END IF;

  SELECT jsonb_agg(jsonb_build_object('id',s.id,'membershipId',s.membership_id,'revision',s.revision,'source',s.source,'state',s.state,'data',s.data)
    ORDER BY s.local_date,s.start_at,s.id) INTO rows_json FROM timeax_core.factory_timecard_shifts s
    WHERE s.worksite_id=site_id AND s.agency_id=agency AND s.local_date BETWEEN firstday AND lastday AND s.state='ready'
    AND timeax_core.leader_team_has_worker(mem.id,s.membership_id,site_id)
    AND NOT timeax_core.factory_receipt_locks_shift(site_id,agency,s.local_date,s.id);

  IF rows_json IS NULL THEN RAISE EXCEPTION 'No unsent shifts in own team' USING ERRCODE='22023';END IF;

  INSERT INTO timeax_core.received_factory_timecards(worksite_id,agency_id,date_from,date_to,created_by,snapshot,leader_membership_id)
   VALUES(site_id,agency,firstday,lastday,principal,jsonb_build_object('version',1,'source','connected-factory','status','received','organizationId',agency,'factoryId',site.owner_organization_id,'factoryName',(SELECT name FROM timeax_core.organizations WHERE id=site.owner_organization_id),'agencyName',(SELECT name FROM timeax_core.organizations WHERE id=agency),'worksiteId',site_id,'worksiteName',site.name,'dateFrom',firstday,'dateTo',lastday,'timeZone','Europe/Warsaw','rows',rows_json,'paidMinutes',(SELECT sum((r->'data'->>'paidMinutes')::int) FROM jsonb_array_elements(rows_json) r),'grossMinutes',(SELECT sum((r->'data'->>'grossMinutes')::int) FROM jsonb_array_elements(rows_json) r)),mem.id) RETURNING * INTO sheet;$to9$);
 current_def:=replace(current_def,$from10$   IF NOT FOUND OR NOT (mode_row.mode='self' AND mem.role='worker' AND worker.id=mem.id OR mode_row.mode='attendance' AND leader) THEN RAISE EXCEPTION 'Entry mode does not permit actor' USING ERRCODE='42501';END IF;$from10$,$to10$   IF NOT FOUND OR NOT (effective_mode='self' AND mem.role='worker' AND worker.id=mem.id OR effective_mode='attendance' AND leader) THEN RAISE EXCEPTION 'Entry mode does not permit actor' USING ERRCODE='42501';END IF;
   IF timeax_core.connected_nfc_is_enabled(site_id,worker.organization_id) THEN RAISE EXCEPTION 'NFC time entry is enabled' USING ERRCODE='42501';END IF;$to10$);
 current_def:=replace(current_def,$from11$   IF EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards c WHERE c.worksite_id=site_id AND c.agency_id=entry.agency_id AND entry.local_date BETWEEN c.date_from AND c.date_to) THEN RAISE EXCEPTION 'Period sent' USING ERRCODE='P0001';END IF;$from11$,$to11$   IF timeax_core.factory_receipt_locks_shift(site_id,entry.agency_id,entry.local_date,entry.id) THEN RAISE EXCEPTION 'Shift sent' USING ERRCODE='P0001';END IF;$to11$);
 current_def:=replace(current_def,$from12$  IF NOT timeax_core.factory_shift_worker(site_id,worker.id) THEN RAISE EXCEPTION 'Active worker assignment required' USING ERRCODE='42501';END IF;$from12$,$to12$  IF NOT timeax_core.factory_shift_worker(site_id,worker.id) THEN RAISE EXCEPTION 'Active worker assignment required' USING ERRCODE='42501';END IF;
  IF leader AND NOT timeax_core.leader_team_has_worker(mem.id,worker.id,site_id) THEN RAISE EXCEPTION 'Own team worker required' USING ERRCODE='42501';END IF;$to12$);
 current_def:=replace(current_def,$from13$   IF p_action='correct' AND NOT (entry.source='self' AND mem.id=worker.id OR entry.source='attendance' AND leader) THEN RAISE EXCEPTION 'Correct through original entry path' USING ERRCODE='42501';END IF;$from13$,$to13$   IF p_action='correct' AND NOT (entry.source='self' AND mem.id=worker.id AND NOT (entry.data ? 'nfcTaps') OR
     leader AND (entry.source='attendance' OR (entry.data ? 'nfcTaps') AND timeax_core.connected_nfc_is_enabled(site_id,entry.agency_id)))
    THEN RAISE EXCEPTION 'Correct through original entry path' USING ERRCODE='42501';END IF;$to13$);
 current_def:=replace(current_def,$from14$   data_json=p_input->'data';starts=(data_json->>'startAt')::timestamptz;ends=(data_json->>'endAt')::timestamptz;day=(data_json->>'localDate')::date;$from14$,$to14$   data_json=p_input->'data';starts=(data_json->>'startAt')::timestamptz;ends=(data_json->>'endAt')::timestamptz;day=(data_json->>'localDate')::date;
   IF p_action='correct' AND entry.data ? 'nfcTaps' THEN
    data_json=data_json||jsonb_build_object('nfcTaps',entry.data->'nfcTaps');
    IF entry.data ? 'nfcPlanProposal' THEN data_json=data_json||jsonb_build_object('nfcPlanProposal',entry.data->'nfcPlanProposal');END IF;
   END IF;$to14$);
 current_def:=replace(current_def,$from15$   IF EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards c WHERE c.worksite_id=site_id AND c.agency_id=worker.organization_id AND day BETWEEN c.date_from AND c.date_to) THEN RAISE EXCEPTION 'Period sent' USING ERRCODE='P0001';END IF;$from15$,$to15$   IF timeax_core.factory_receipt_locks_shift(site_id,worker.organization_id,day,entry.id) THEN RAISE EXCEPTION 'Period sent' USING ERRCODE='P0001';END IF;$to15$);
 current_def:=replace(current_def,$from16$    UPDATE timeax_core.factory_timecard_shifts SET local_date=day,start_at=starts,end_at=ends,data=data_json,revision=revision+1,state=CASE source WHEN 'self' THEN 'needs-review' ELSE 'needs-confirmation' END WHERE id=entry.id RETURNING * INTO entry;$from16$,$to16$    UPDATE timeax_core.factory_timecard_shifts SET local_date=day,start_at=starts,end_at=ends,data=data_json,revision=revision+1,state=CASE WHEN leader THEN 'needs-confirmation' ELSE 'needs-review' END WHERE id=entry.id RETURNING * INTO entry;$to16$);
 current_def:=replace(current_def,$from17$   IF p_action='review' AND NOT (leader AND entry.source='self' AND entry.state='needs-review') OR p_action IN ('confirm','dispute') AND NOT (mem.role='worker' AND mem.id=entry.membership_id AND entry.source='attendance' AND entry.state='needs-confirmation') THEN RAISE EXCEPTION 'Decision unavailable' USING ERRCODE='42501';END IF;$from17$,$to17$   IF p_action='review' AND NOT (leader AND entry.source='self' AND entry.state='needs-review') OR p_action IN ('confirm','dispute') AND NOT (mem.role='worker' AND mem.id=entry.membership_id AND entry.state='needs-confirmation') THEN RAISE EXCEPTION 'Decision unavailable' USING ERRCODE='42501';END IF;$to17$);
 current_def:=replace(current_def,$from18$ starts timestamptz;ends timestamptz;day date;firstday date;lastday date;leader boolean;$from18$,$to18$ starts timestamptz;ends timestamptz;day date;firstday date;lastday date;leader boolean;
 effective_mode text; team_mode_revision integer; mode_owner uuid;$to18$);
 current_def:=replace(current_def,$from19$  'sites',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'factoryId',w.owner_organization_id,'mode',m.mode,'modeRevision',COALESCE(m.revision,0)))$from19$,$to19$  'sites',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'factoryId',w.owner_organization_id,'mode',COALESCE(lm.mode,m.mode),'modeRevision',CASE WHEN mem.role='team_leader' THEN COALESCE(lm.revision,0) ELSE COALESCE(lm.revision,m.revision,0) END))$to19$);
 current_def:=replace(current_def,$from20$   LEFT JOIN timeax_core.factory_timecard_modes m ON m.worksite_id=w.id WHERE f.kind='factory' AND (mem.role<>'worker' OR mem.organization_kind='agency')),'[]'),$from20$,$to20$   LEFT JOIN timeax_core.factory_timecard_modes m ON m.worksite_id=w.id
   LEFT JOIN timeax_core.factory_foreman_timecard_modes lm ON lm.worksite_id=w.id AND lm.leader_membership_id=
     CASE WHEN mem.role='team_leader' THEN mem.id WHEN mem.role='worker' THEN timeax_core.leader_team_for_worker(mem.id,w.id) ELSE NULL END
   WHERE f.kind='factory' AND (mem.role<>'worker' OR mem.organization_kind='agency')),'[]'),$to20$);
 current_def:=replace(current_def,$from21$  SELECT * INTO mode_row FROM timeax_core.factory_timecard_modes WHERE worksite_id=site_id;

  IF COALESCE(mode_row.revision,0)<>(p_input->>'revision')::int THEN RAISE EXCEPTION 'Refresh mode' USING ERRCODE='23505';END IF;

  IF p_input->>'mode' NOT IN ('self','attendance') THEN RAISE EXCEPTION 'Invalid mode' USING ERRCODE='22023';END IF;

  before_json=to_jsonb(mode_row);

  INSERT INTO timeax_core.factory_timecard_modes(worksite_id,mode,revision) VALUES(site_id,p_input->>'mode',1) ON CONFLICT(worksite_id) DO UPDATE SET mode=EXCLUDED.mode,revision=timeax_core.factory_timecard_modes.revision+1 RETURNING * INTO mode_row;

  after_json=to_jsonb(mode_row);result=after_json;$from21$,$to21$  SELECT mode, revision INTO effective_mode,team_mode_revision FROM timeax_core.factory_foreman_timecard_modes
   WHERE worksite_id=site_id AND leader_membership_id=mem.id;
  IF COALESCE(team_mode_revision,0)<>(p_input->>'revision')::int THEN RAISE EXCEPTION 'Refresh mode' USING ERRCODE='23505';END IF;
  IF p_input->>'mode' NOT IN ('self','attendance') THEN RAISE EXCEPTION 'Invalid mode' USING ERRCODE='22023';END IF;

  before_json=CASE WHEN team_mode_revision IS NOT NULL THEN jsonb_build_object('worksite_id',site_id,'mode',effective_mode,'revision',team_mode_revision) ELSE NULL END;

  INSERT INTO timeax_core.factory_foreman_timecard_modes(worksite_id,leader_membership_id,mode,revision)
  VALUES(site_id,mem.id,p_input->>'mode',1)
  ON CONFLICT(worksite_id,leader_membership_id) DO UPDATE SET mode=EXCLUDED.mode,revision=timeax_core.factory_foreman_timecard_modes.revision+1
  RETURNING mode,revision INTO effective_mode,team_mode_revision;
  after_json=jsonb_build_object('worksite_id',site_id,'mode',effective_mode,'revision',team_mode_revision);result=after_json;$to21$);
 current_def:=replace(current_def,$from22$   SELECT * INTO mode_row FROM timeax_core.factory_timecard_modes WHERE worksite_id=site_id;

   IF NOT FOUND THEN RAISE EXCEPTION 'Leader must select mode' USING ERRCODE='42501';END IF;$from22$,$to22$   -- The worker inherits their assigned foreman's mode without seeing the
   -- foreman's identity, falling back only when no team override exists.
   mode_owner=CASE WHEN leader THEN mem.id WHEN mem.role='worker' THEN timeax_core.leader_team_for_worker(mem.id,site_id) ELSE NULL END;
   SELECT mode INTO effective_mode FROM timeax_core.factory_foreman_timecard_modes WHERE worksite_id=site_id AND leader_membership_id=mode_owner;
   IF NOT FOUND THEN SELECT mode INTO effective_mode FROM timeax_core.factory_timecard_modes WHERE worksite_id=site_id;END IF;
   IF effective_mode IS NULL THEN RAISE EXCEPTION 'Leader must select mode' USING ERRCODE='42501';END IF;$to22$);
 current_def:=replace(current_def,$from23$    INSERT INTO timeax_core.factory_timecard_shifts(worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision) VALUES(site_id,worker.organization_id,worker.id,day,starts,ends,data_json,mode_row.mode,CASE mode_row.mode WHEN 'self' THEN 'needs-review' ELSE 'needs-confirmation' END,1) RETURNING * INTO entry;$from23$,$to23$    INSERT INTO timeax_core.factory_timecard_shifts(worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision) VALUES(site_id,worker.organization_id,worker.id,day,starts,ends,data_json,effective_mode,CASE effective_mode WHEN 'self' THEN 'needs-review' ELSE 'needs-confirmation' END,1) RETURNING * INTO entry;$to23$);
 current_def:=replace(current_def,$from24$'state',s.state,'sent',false,'data',s.data$from24$,$to24$'state',s.state,'sent',false,'tentative',COALESCE(s.data->'provisional'='true'::jsonb,false) OR s.end_at>statement_timestamp(),'data',s.data$to24$);
 current_def:=replace(current_def,$from25$    'needsConfirmationAt',CASE WHEN$from25$,$to25$    'tentative',COALESCE(s.data->'provisional'='true'::jsonb,false) OR s.end_at>statement_timestamp(),
    'workerCanCorrect',mem.role='worker' AND mem.id=s.membership_id AND s.source='self' AND s.state='needs-review'
       AND NOT (s.data ? 'nfcTaps') AND timeax_core.factory_shift_worker(s.worksite_id,s.membership_id)
       AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id),
    'needsConfirmationAt',CASE WHEN$to25$);
 current_def:=replace(current_def,$from26$    AND s.state<>'ready') THEN RAISE EXCEPTION 'Unresolved shifts'$from26$,$to26$    AND (s.state<>'ready' OR s.end_at>clock_timestamp() OR s.data->'provisional'='true'::jsonb)) THEN RAISE EXCEPTION 'Unresolved shifts'$to26$);
 current_def:=replace(current_def,$from27$AND s.local_date BETWEEN firstday AND lastday AND s.state='ready'
    AND timeax_core.leader_team_has_worker$from27$,$to27$AND s.local_date BETWEEN firstday AND lastday AND s.state='ready'
    AND s.end_at<=clock_timestamp() AND s.data->'provisional' IS DISTINCT FROM 'true'::jsonb
    AND timeax_core.leader_team_has_worker$to27$);
 current_def:=replace(current_def,$from28$entry.source='self' AND mem.id=worker.id AND NOT (entry.data ? 'nfcTaps')$from28$,$to28$entry.source='self' AND mem.role='worker' AND mem.id=worker.id AND entry.state='needs-review' AND NOT (entry.data ? 'nfcTaps')$to28$);
 current_def:=replace(current_def,$from29$   IF starts IS NULL OR ends IS NULL OR day IS NULL OR ends<=starts OR ends>clock_timestamp()+interval '5 minutes' OR ends-starts>interval '24 hours'$from29$,$to29$   IF starts IS NULL OR ends IS NULL OR day IS NULL OR ends<=starts OR starts>clock_timestamp() OR ends-starts>interval '24 hours'
    OR ends>clock_timestamp()+interval '5 minutes' AND mem.role<>'worker'$to29$);
 current_def:=replace(current_def,$from30$   IF NOT timeax_core.factory_shift_worker(site_id,worker.id,starts,ends) THEN$from30$,$to30$   -- A manually entered future end is a forecast, never a reviewed or payable shift.
   -- The verified person can correct the actual end; the foreman can confirm it
   -- explicitly once elapsed. Do not trust a client-supplied provisional flag.
   data_json=data_json-'provisional';
   IF mem.role='worker' AND ends>clock_timestamp() THEN data_json=data_json||jsonb_build_object('provisional',true);END IF;
   IF NOT timeax_core.factory_shift_worker(site_id,worker.id,starts,ends) THEN$to30$);
 current_def:=replace(current_def,$from31$   IF p_action='dispute' AND$from31$,$to31$   IF p_action IN ('review','confirm') AND entry.end_at>clock_timestamp() THEN RAISE EXCEPTION 'Shift is not finished' USING ERRCODE='P0002';END IF;
   IF p_action='review' AND entry.data->'provisional'='true'::jsonb AND p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
    THEN RAISE EXCEPTION 'Confirm actual shift end' USING ERRCODE='P0002';END IF;
   IF p_action='dispute' AND$to31$);
 current_def:=replace(current_def,$from32$   UPDATE timeax_core.factory_timecard_shifts SET state=CASE p_action WHEN 'dispute' THEN 'disputed' ELSE 'ready' END,revision=revision+1$from32$,$to32$   UPDATE timeax_core.factory_timecard_shifts SET state=CASE p_action WHEN 'dispute' THEN 'disputed' ELSE 'ready' END,
    data=CASE WHEN p_action='review' THEN data-'provisional' ELSE data END,revision=revision+1$to32$);
 IF encode(sha256(convert_to(current_def,'UTF8')),'hex')<>'c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951'
 THEN RAISE EXCEPTION 'Unexpected foreman timesheets procedure; re-review before installing';END IF;
 EXECUTE current_def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951'
 THEN RAISE EXCEPTION 'Unexpected persisted foreman timesheets procedure';END IF;
END $migration$;
DO $restore$
DECLARE prior record;
BEGIN
 SELECT * INTO STRICT prior FROM pg_temp.foreman_timecards_lease;
 IF NOT prior.had_create THEN
  EXECUTE 'REVOKE CREATE ON SCHEMA timeax_core FROM timeax_factory_timecards_owner';
 END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $restore$;
COMMIT;
