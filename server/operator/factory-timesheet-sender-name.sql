-- Persist the server-verified sender name on newly delivered factory timesheets.
-- Historical documents, permission checks, reconciliation, and payout data stay intact.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='20s';
CREATE FUNCTION timeax_core.capture_timesheet_sender_name() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
DECLARE person uuid; printed_name text;
BEGIN
 IF TG_TABLE_SCHEMA<>'timeax_core' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='received_factory_timecards' THEN person:=NEW.leader_membership_id;
 ELSIF TG_TABLE_NAME='factory_own_staff_deliveries' THEN person:=NEW.leader_id;
 ELSE RETURN NEW; END IF;
 IF NEW.snapshot ? 'senderName' THEN
  NEW.snapshot:=NEW.snapshot-'senderName';
 END IF;
 IF person IS NOT NULL THEN
  SELECT concat_ws(' ',n.first_name,n.last_name) INTO printed_name
  FROM timeax_core.leader_display_names n
  JOIN timeax_core.memberships m ON m.id=n.membership_id AND m.organization_kind='factory' AND m.role='team_leader' AND m.state='active'
  JOIN timeax_core.worksites w ON w.id=NEW.worksite_id AND w.owner_organization_id=m.organization_id
  WHERE n.membership_id=person;
  IF printed_name IS NOT NULL AND length(printed_name) BETWEEN 1 AND 121 AND printed_name!~'[[:cntrl:]]' THEN
   NEW.snapshot:=NEW.snapshot||jsonb_build_object('senderName',printed_name);
  END IF;
 END IF;
 RETURN NEW;
END $body$;
REVOKE ALL ON FUNCTION timeax_core.capture_timesheet_sender_name() FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login;
CREATE TRIGGER received_factory_timesheet_sender BEFORE INSERT ON timeax_core.received_factory_timecards
 FOR EACH ROW EXECUTE FUNCTION timeax_core.capture_timesheet_sender_name();
CREATE TRIGGER direct_factory_timesheet_sender BEFORE INSERT ON timeax_core.factory_own_staff_deliveries
 FOR EACH ROW EXECUTE FUNCTION timeax_core.capture_timesheet_sender_name();
COMMIT;
