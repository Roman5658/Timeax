-- Ordinary foreman corrections were visible in the worker's bell but never queued a device push.
-- The authorized RPC already writes this immutable event atomically with the shift.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $prerequisite$
BEGIN
 IF current_user<>'postgres'
  OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('timeax_push.enqueue_notification(uuid)') AND proowner='postgres'::regrole)
 THEN RAISE EXCEPTION 'Verified notification-center queue required'; END IF;
END $prerequisite$;
CREATE FUNCTION timeax_core.capture_foreman_correction_push() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $push$
DECLARE recipient uuid;
BEGIN
 IF TG_OP<>'INSERT' OR TG_TABLE_SCHEMA<>'timeax_core' OR TG_TABLE_NAME<>'factory_timecard_events'
    OR NEW.action IS DISTINCT FROM 'correct' THEN RETURN NEW; END IF;
 BEGIN
   SELECT m.id INTO recipient
   FROM timeax_core.factory_timecard_shifts sh
   JOIN timeax_core.memberships m ON m.id=sh.membership_id AND m.organization_id=sh.agency_id
     AND m.role='worker' AND m.state='active'
   JOIN timeax_core.worksites site ON site.id=sh.worksite_id
   JOIN timeax_core.organizations employer ON employer.id=site.owner_organization_id
     AND employer.kind='factory' AND employer.state='active'
   JOIN timeax_core.memberships lead ON lead.identity_id=NEW.actor_identity
     AND lead.organization_id=employer.id AND lead.role='team_leader' AND lead.state='active'
   JOIN timeax_core.identities actor ON actor.id=lead.identity_id AND actor.active
   JOIN timeax_core.identity_issuers issuer ON issuer.issuer=actor.issuer AND issuer.active
   WHERE sh.id=NEW.shift_id AND sh.worksite_id=NEW.worksite_id AND sh.cancelled_at IS NULL
     AND sh.state='needs-confirmation' AND lead.identity_id<>m.identity_id
     AND NEW.after_record=to_jsonb(sh)
     AND NEW.result->>'id'=sh.id::text AND NEW.result->>'revision'=sh.revision::text
     AND NEW.result->>'state'=sh.state
     AND NEW.before_record->>'id'=sh.id::text AND NEW.before_record->>'worksite_id'=sh.worksite_id::text
     AND NEW.before_record->>'agency_id'=sh.agency_id::text AND NEW.before_record->>'membership_id'=m.id::text
     AND NEW.before_record->>'revision'=(sh.revision-1)::text;
   IF recipient IS NOT NULL THEN PERFORM timeax_push.enqueue_notification(recipient); END IF;
 EXCEPTION WHEN OTHERS THEN
   -- Device delivery is optional. Do not lose the saved correction if the queue fails.
   RAISE LOG 'Timeax foreman correction push unavailable (SQLSTATE %)',SQLSTATE;
 END;
 RETURN NEW;
END $push$;
REVOKE ALL ON FUNCTION timeax_core.capture_foreman_correction_push()
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_web_push_login;
CREATE TRIGGER factory_foreman_correction_push AFTER INSERT ON timeax_core.factory_timecard_events
 FOR EACH ROW WHEN (NEW.action='correct')
 EXECUTE FUNCTION timeax_core.capture_foreman_correction_push();
COMMIT;
