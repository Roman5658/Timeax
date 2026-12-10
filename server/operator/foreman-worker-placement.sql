-- Confirmed foreman operations are limited to that foreman's own active worker/site.
-- Preserve old placement IDs and timecards; a new placement can reuse a revoked grant.
-- Apply only after the backend accepts both reviewed function fingerprints.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='40s';

ALTER TABLE timeax_core.factory_worker_placements
 DROP CONSTRAINT factory_worker_placements_agency_id_worksite_id_membership__key;
CREATE UNIQUE INDEX factory_worker_placements_one_current
 ON timeax_core.factory_worker_placements(agency_id,worksite_id,membership_id) WHERE state<>'revoked';

GRANT UPDATE (valid_from) ON timeax_core.worksite_membership_grants TO timeax_factory_timecards_owner;
GRANT SELECT (worksite_id,worker_id),DELETE ON timeax_core.leader_team_assignments TO timeax_factory_timecards_owner;
CREATE POLICY leader_team_end_placement_select ON timeax_core.leader_team_assignments FOR SELECT
 TO timeax_factory_timecards_owner USING (true);
CREATE POLICY leader_team_end_placement_delete ON timeax_core.leader_team_assignments FOR DELETE
 TO timeax_factory_timecards_owner USING (true);

-- Inspect only whether there is an unfinished NFC shift at the released site.
-- Never let the timecards lane read credentials, signed data, or alter NFC records.
GRANT SELECT (membership_id,card_id) ON timeax_core.nfc_calendar_open TO timeax_factory_timecards_owner;
GRANT SELECT (id,worksite_id) ON timeax_core.nfc_calendar_cards TO timeax_factory_timecards_owner;
CREATE POLICY nfc_open_placement_guard ON timeax_core.nfc_calendar_open FOR SELECT
 TO timeax_factory_timecards_owner USING (true);
CREATE POLICY nfc_card_placement_guard ON timeax_core.nfc_calendar_cards FOR SELECT
 TO timeax_factory_timecards_owner USING (true);

DO $rewrite$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_timecards_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63'
  THEN RAISE EXCEPTION 'Unreviewed factory timecards function'; END IF;
 IF length(def)-length(replace(def,$from0$ effective_mode text; team_mode_revision integer; mode_owner uuid;$from0$,''))<>1*length($from0$ effective_mode text; team_mode_revision integer; mode_owner uuid;$from0$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 0'; END IF;
 def:=replace(def,$from0$ effective_mode text; team_mode_revision integer; mode_owner uuid;$from0$,$to0$ effective_mode text; team_mode_revision integer; mode_owner uuid; proposed_start timestamptz;$to0$);
 IF length(def)-length(replace(def,$from1$  'placements',CASE WHEN mem.role IN ('agency_admin','factory_admin') THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'worksiteId',p.worksite_id,'membershipId',p.membership_id,'agencyId',p.agency_id,'startsAt',p.starts_at,'state',p.state)) FROM timeax_core.factory_worker_placements p JOIN timeax_core.worksites w ON w.id=p.worksite_id WHERE (mem.role='agency_admin' AND p.agency_id=org) OR (mem.role='factory_admin' AND w.owner_organization_id=org)),'[]') ELSE '[]'::jsonb END,$from1$,''))<>1*length($from1$  'placements',CASE WHEN mem.role IN ('agency_admin','factory_admin') THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'worksiteId',p.worksite_id,'membershipId',p.membership_id,'agencyId',p.agency_id,'startsAt',p.starts_at,'state',p.state)) FROM timeax_core.factory_worker_placements p JOIN timeax_core.worksites w ON w.id=p.worksite_id WHERE (mem.role='agency_admin' AND p.agency_id=org) OR (mem.role='factory_admin' AND w.owner_organization_id=org)),'[]') ELSE '[]'::jsonb END,$from1$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 1'; END IF;
 def:=replace(def,$from1$  'placements',CASE WHEN mem.role IN ('agency_admin','factory_admin') THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'worksiteId',p.worksite_id,'membershipId',p.membership_id,'agencyId',p.agency_id,'startsAt',p.starts_at,'state',p.state)) FROM timeax_core.factory_worker_placements p JOIN timeax_core.worksites w ON w.id=p.worksite_id WHERE (mem.role='agency_admin' AND p.agency_id=org) OR (mem.role='factory_admin' AND w.owner_organization_id=org)),'[]') ELSE '[]'::jsonb END,$from1$,$to1$  'placements',CASE WHEN mem.role IN ('agency_admin','factory_admin','team_leader') THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'worksiteId',p.worksite_id,'membershipId',p.membership_id,'agencyId',p.agency_id,'startsAt',p.starts_at,'state',p.state)) FROM timeax_core.factory_worker_placements p JOIN timeax_core.worksites w ON w.id=p.worksite_id WHERE (mem.role='agency_admin' AND p.agency_id=org) OR (mem.role='factory_admin' AND w.owner_organization_id=org) OR (mem.role='team_leader' AND w.owner_organization_id=org AND p.state='approved' AND timeax_core.leader_team_has_worker(mem.id,p.membership_id,p.worksite_id))),'[]') ELSE '[]'::jsonb END,$to1$);
 IF length(def)-length(replace(def,$from2$  'archive',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'worksiteId',c.worksite_id,'agencyId',c.agency_id,'dateFrom',c.date_from,'dateTo',c.date_to,'createdAt',c.created_at,'snapshot',c.snapshot) ORDER BY c.created_at DESC) FROM timeax_core.received_factory_timecards c$from2$,''))<>1*length($from2$  'archive',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'worksiteId',c.worksite_id,'agencyId',c.agency_id,'dateFrom',c.date_from,'dateTo',c.date_to,'createdAt',c.created_at,'snapshot',c.snapshot) ORDER BY c.created_at DESC) FROM timeax_core.received_factory_timecards c$from2$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 2'; END IF;
 def:=replace(def,$from2$  'archive',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'worksiteId',c.worksite_id,'agencyId',c.agency_id,'dateFrom',c.date_from,'dateTo',c.date_to,'createdAt',c.created_at,'snapshot',c.snapshot) ORDER BY c.created_at DESC) FROM timeax_core.received_factory_timecards c$from2$,$to2$  'archive',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'worksiteId',c.worksite_id,'agencyId',c.agency_id,'dateFrom',c.date_from,'dateTo',c.date_to,'createdAt',c.created_at,'snapshot',c.snapshot,'leaderMembershipId',CASE WHEN mem.role='team_leader' THEN c.leader_membership_id END) ORDER BY c.created_at DESC) FROM timeax_core.received_factory_timecards c$to2$);
 IF length(def)-length(replace(def,$from3$    'workerCanCorrect',mem.role='worker' AND mem.id=s.membership_id AND s.source='self' AND s.state='needs-review'$from3$,''))<>1*length($from3$    'workerCanCorrect',mem.role='worker' AND mem.id=s.membership_id AND s.source='self' AND s.state='needs-review'$from3$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 3'; END IF;
 def:=replace(def,$from3$    'workerCanCorrect',mem.role='worker' AND mem.id=s.membership_id AND s.source='self' AND s.state='needs-review'$from3$,$to3$    'leaderCanCorrect',mem.role='team_leader' AND NOT timeax_core.factory_receipt_locks_shift(s.worksite_id,s.agency_id,s.local_date,s.id)
       AND NOT timeax_core.factory_manual_shift_in_payroll(s.agency_id,s.membership_id,s.id)
       AND (s.source='attendance' OR (s.data ? 'nfcTaps') AND timeax_core.connected_nfc_is_enabled(s.worksite_id,s.agency_id)
            OR s.source='self' AND NOT (s.data ? 'nfcTaps') AND s.end_at<=statement_timestamp()),
    'workerCanCorrect',mem.role='worker' AND mem.id=s.membership_id AND s.source='self' AND s.state='needs-review'$to3$);
 IF length(def)-length(replace(def,$from4$       AND s.start_at>=greatest(assignment.starts_at,member_grant.valid_from)$from4$,''))<>2*length($from4$       AND s.start_at>=greatest(assignment.starts_at,member_grant.valid_from)$from4$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 4'; END IF;
 def:=replace(def,$from4$       AND s.start_at>=greatest(assignment.starts_at,member_grant.valid_from)$from4$,$to4$       AND s.start_at>=CASE WHEN assignment.state='revoked' AND member_grant.valid_from>assignment.starts_at
         THEN assignment.starts_at ELSE greatest(assignment.starts_at,member_grant.valid_from) END$to4$);
 IF length(def)-length(replace(def,$from5$       AND entry.start_at>=greatest(assignment.starts_at,member_grant.valid_from)$from5$,''))<>1*length($from5$       AND entry.start_at>=greatest(assignment.starts_at,member_grant.valid_from)$from5$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 5'; END IF;
 def:=replace(def,$from5$       AND entry.start_at>=greatest(assignment.starts_at,member_grant.valid_from)$from5$,$to5$       AND entry.start_at>=CASE WHEN assignment.state='revoked' AND member_grant.valid_from>assignment.starts_at
         THEN assignment.starts_at ELSE greatest(assignment.starts_at,member_grant.valid_from) END$to5$);
 IF length(def)-length(replace(def,$from6$   INSERT INTO timeax_core.factory_worker_placements(agency_id,worksite_id,membership_id,starts_at,requested_by) VALUES(org,site_id,worker.id,(p_input->>'startsAt')::timestamptz,principal) ON CONFLICT DO NOTHING;

   SELECT * INTO placement FROM timeax_core.factory_worker_placements WHERE agency_id=org AND worksite_id=site_id AND membership_id=worker.id;

   IF placement.starts_at<>(p_input->>'startsAt')::timestamptz THEN RAISE EXCEPTION 'Placement differs' USING ERRCODE='23505';END IF;$from6$,''))<>1*length($from6$   INSERT INTO timeax_core.factory_worker_placements(agency_id,worksite_id,membership_id,starts_at,requested_by) VALUES(org,site_id,worker.id,(p_input->>'startsAt')::timestamptz,principal) ON CONFLICT DO NOTHING;

   SELECT * INTO placement FROM timeax_core.factory_worker_placements WHERE agency_id=org AND worksite_id=site_id AND membership_id=worker.id;

   IF placement.starts_at<>(p_input->>'startsAt')::timestamptz THEN RAISE EXCEPTION 'Placement differs' USING ERRCODE='23505';END IF;$from6$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 6'; END IF;
 def:=replace(def,$from6$   INSERT INTO timeax_core.factory_worker_placements(agency_id,worksite_id,membership_id,starts_at,requested_by) VALUES(org,site_id,worker.id,(p_input->>'startsAt')::timestamptz,principal) ON CONFLICT DO NOTHING;

   SELECT * INTO placement FROM timeax_core.factory_worker_placements WHERE agency_id=org AND worksite_id=site_id AND membership_id=worker.id;

   IF placement.starts_at<>(p_input->>'startsAt')::timestamptz THEN RAISE EXCEPTION 'Placement differs' USING ERRCODE='23505';END IF;$from6$,$to6$   -- A new placement never overwrites the previous placement or its history.
   SELECT greatest((p_input->>'startsAt')::timestamptz,max(removal.created_at)) INTO proposed_start
   FROM timeax_core.factory_worker_placements previous
   JOIN timeax_core.factory_timecard_events removal ON removal.worksite_id=previous.worksite_id
    AND removal.action='revoke-placement' AND removal.result->>'id'=previous.id::text
   WHERE previous.agency_id=org AND previous.worksite_id=site_id AND previous.membership_id=worker.id AND previous.state='revoked';

   INSERT INTO timeax_core.factory_worker_placements(agency_id,worksite_id,membership_id,starts_at,requested_by)
    VALUES(org,site_id,worker.id,proposed_start,principal)
    ON CONFLICT(agency_id,worksite_id,membership_id) WHERE state<>'revoked' DO NOTHING;

   SELECT * INTO placement FROM timeax_core.factory_worker_placements WHERE agency_id=org AND worksite_id=site_id
    AND membership_id=worker.id AND state<>'revoked';

   IF NOT FOUND OR placement.starts_at<>proposed_start THEN RAISE EXCEPTION 'Placement differs' USING ERRCODE='23505';END IF;$to6$);
 IF length(def)-length(replace(def,$from7$    INSERT INTO timeax_core.worksite_membership_grants(organization_id,worksite_id,membership_id,valid_from) VALUES(placement.agency_id,site_id,placement.membership_id,placement.starts_at) ON CONFLICT DO NOTHING;$from7$,''))<>1*length($from7$    INSERT INTO timeax_core.worksite_membership_grants(organization_id,worksite_id,membership_id,valid_from) VALUES(placement.agency_id,site_id,placement.membership_id,placement.starts_at) ON CONFLICT DO NOTHING;$from7$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 7'; END IF;
 def:=replace(def,$from7$    INSERT INTO timeax_core.worksite_membership_grants(organization_id,worksite_id,membership_id,valid_from) VALUES(placement.agency_id,site_id,placement.membership_id,placement.starts_at) ON CONFLICT DO NOTHING;$from7$,$to7$    INSERT INTO timeax_core.worksite_membership_grants(organization_id,worksite_id,membership_id,valid_from) VALUES(placement.agency_id,site_id,placement.membership_id,placement.starts_at) ON CONFLICT(organization_id,worksite_id,membership_id) DO UPDATE SET state='active',valid_from=EXCLUDED.valid_from
     WHERE worksite_membership_grants.state='revoked' AND worksite_membership_grants.valid_until IS NULL;$to7$);
 IF length(def)-length(replace(def,$from8$    IF NOT (mem.role='factory_admin' AND org=site.owner_organization_id OR mem.role='agency_admin' AND org=placement.agency_id) THEN RAISE EXCEPTION 'Own placement required' USING ERRCODE='42501';END IF;$from8$,''))<>1*length($from8$    IF NOT (mem.role='factory_admin' AND org=site.owner_organization_id OR mem.role='agency_admin' AND org=placement.agency_id) THEN RAISE EXCEPTION 'Own placement required' USING ERRCODE='42501';END IF;$from8$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 8'; END IF;
 def:=replace(def,$from8$    IF NOT (mem.role='factory_admin' AND org=site.owner_organization_id OR mem.role='agency_admin' AND org=placement.agency_id) THEN RAISE EXCEPTION 'Own placement required' USING ERRCODE='42501';END IF;$from8$,$to8$    IF NOT (mem.role='factory_admin' AND org=site.owner_organization_id OR mem.role='agency_admin' AND org=placement.agency_id
      OR leader AND placement.state='approved' AND p_input->'confirmed' IS NOT DISTINCT FROM 'true'::jsonb
       AND timeax_core.leader_team_has_worker(mem.id,placement.membership_id,site_id))
      THEN RAISE EXCEPTION 'Own placement required' USING ERRCODE='42501';END IF;

    IF placement.state='revoked' THEN RAISE EXCEPTION 'Placement already ended' USING ERRCODE='23505';END IF;
    IF placement.state='approved' THEN
     IF EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_open running JOIN timeax_core.nfc_calendar_cards card ON card.id=running.card_id
          WHERE running.membership_id=placement.membership_id AND card.worksite_id=site_id)
       THEN RAISE EXCEPTION 'Open NFC shift at this site' USING ERRCODE='P0002';END IF;
     DELETE FROM timeax_core.leader_team_assignments WHERE worker_id=placement.membership_id AND worksite_id=site_id;
    END IF;$to8$);
 IF length(def)-length(replace(def,$from9$     leader AND (entry.source='attendance' OR (entry.data ? 'nfcTaps') AND timeax_core.connected_nfc_is_enabled(site_id,entry.agency_id)))$from9$,''))<>1*length($from9$     leader AND (entry.source='attendance' OR (entry.data ? 'nfcTaps') AND timeax_core.connected_nfc_is_enabled(site_id,entry.agency_id)))$from9$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 9'; END IF;
 def:=replace(def,$from9$     leader AND (entry.source='attendance' OR (entry.data ? 'nfcTaps') AND timeax_core.connected_nfc_is_enabled(site_id,entry.agency_id)))$from9$,$to9$     leader AND (entry.source='attendance' OR (entry.data ? 'nfcTaps') AND timeax_core.connected_nfc_is_enabled(site_id,entry.agency_id)
      OR entry.source='self' AND NOT (entry.data ? 'nfcTaps') AND entry.end_at<=clock_timestamp()))$to9$);
 IF length(def)-length(replace(def,$from10$   IF p_action='correct' AND ((p_input->>'membershipId')::uuid<>worker.id OR length(btrim(p_input->>'reason')) NOT BETWEEN 2 AND 500) THEN RAISE EXCEPTION 'Correction reason required' USING ERRCODE='22023';END IF;$from10$,''))<>1*length($from10$   IF p_action='correct' AND ((p_input->>'membershipId')::uuid<>worker.id OR length(btrim(p_input->>'reason')) NOT BETWEEN 2 AND 500) THEN RAISE EXCEPTION 'Correction reason required' USING ERRCODE='22023';END IF;$from10$)
  THEN RAISE EXCEPTION 'Unexpected foreman anchor 10'; END IF;
 def:=replace(def,$from10$   IF p_action='correct' AND ((p_input->>'membershipId')::uuid<>worker.id OR length(btrim(p_input->>'reason')) NOT BETWEEN 2 AND 500) THEN RAISE EXCEPTION 'Correction reason required' USING ERRCODE='22023';END IF;$from10$,$to10$   IF p_action='correct' AND ((p_input->>'membershipId')::uuid<>worker.id OR length(btrim(p_input->>'reason')) NOT BETWEEN 2 AND 500) THEN RAISE EXCEPTION 'Correction reason required' USING ERRCODE='22023';END IF;
   IF p_action='correct' AND leader AND timeax_core.factory_manual_shift_in_payroll(entry.agency_id,worker.id,entry.id)
      THEN RAISE EXCEPTION 'Shift used for payroll' USING ERRCODE='P0001';END IF;$to10$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47'
  THEN RAISE EXCEPTION 'Unreviewed foreman placement result'; END IF;
 SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
   EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
   borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47'
  THEN RAISE EXCEPTION 'Unexpected persisted foreman placement result'; END IF;
 IF NOT borrowed THEN RETURN; END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $rewrite$;
COMMIT;
