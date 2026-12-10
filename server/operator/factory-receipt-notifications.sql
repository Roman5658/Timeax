-- Agency-only receipt notifications. Does not accept, change, or archive receipts.
-- Uses the existing generic workspace Web Push job. No old receipts are pushed.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $guard$
DECLARE
 fn constant regprocedure:='timeax_api.inbox(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 old_states constant text:=$a$   'states',COALESCE((SELECT jsonb_object_agg(d.kind||'-'||d.entry_id,d.state) FROM timeax_core.inbox_dispositions d WHERE d.membership_id=m.id),'{}'),$a$;
 new_states constant text:=$b$   'states',COALESCE((SELECT jsonb_object_agg(d.kind||'-'||d.entry_id,d.state) FROM timeax_core.inbox_dispositions d WHERE d.membership_id=m.id AND d.kind<>'factory-receipt'),'{}'),
   'factoryReceipts',CASE WHEN m.role='agency_admin' AND m.organization_kind='agency' THEN COALESCE((
     SELECT jsonb_agg(jsonb_build_object('id',r.id,'receivedAt',r.created_at,'site',COALESCE(r.snapshot->>'worksiteName',''),
       'from',r.date_from,'to',r.date_to,'read',mark.entry_id IS NOT NULL) ORDER BY r.created_at DESC,r.id)
     FROM (SELECT c.id,c.created_at,c.date_from,c.date_to,c.snapshot FROM timeax_core.received_factory_timecards c
       WHERE c.agency_id=org AND c.leader_membership_id IS NOT NULL AND c.snapshot->>'organizationId'=org::text
         AND c.created_at>=statement_timestamp()-interval '90 days'
       ORDER BY c.created_at DESC,c.id LIMIT 100) r
     LEFT JOIN timeax_core.inbox_dispositions mark ON mark.membership_id=m.id AND mark.kind='factory-receipt'
       AND mark.entry_id=r.id AND mark.state='read'
   ),'[]') ELSE '[]' END,$b$;
 old_set constant text:=$a$ k:=$4->>'kind'; entry:=($4->>'id')::uuid; status:=$4->>'state';$a$;
 new_set constant text:=$b$ k:=$4->>'kind'; entry:=($4->>'id')::uuid; status:=$4->>'state';
 IF k='factory-receipt' THEN
  IF $3<>'set' OR status IS DISTINCT FROM 'read' OR entry IS NULL THEN
   RAISE EXCEPTION 'Invalid timesheet notice update' USING ERRCODE='22023';
  END IF;
  IF m.role<>'agency_admin' OR m.organization_kind<>'agency' OR NOT EXISTS(
   SELECT 1 FROM timeax_core.received_factory_timecards c WHERE c.id=entry AND c.agency_id=org
     AND c.leader_membership_id IS NOT NULL AND c.snapshot->>'organizationId'=org::text)
  THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
  INSERT INTO timeax_core.inbox_dispositions(membership_id,kind,entry_id,state)
  VALUES(m.id,k,entry,'read') ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('state','read');
 END IF;$b$;
BEGIN
 IF current_user<>'postgres' OR (SELECT proowner FROM pg_proc WHERE oid=fn)<>'postgres'::regrole
    OR encode(sha256(convert_to(def,'UTF8')),'hex') <> '1d3cf474b619e7205682c6211313d43c998068f9da7cf4f322a27c6dcbdd4923'
    OR cardinality(string_to_array(def,old_states))<>2
    OR cardinality(string_to_array(def,old_set))<>2 THEN
  RAISE EXCEPTION 'Unexpected inbox definition; factory receipt notification not installed';
 END IF;
 EXECUTE replace(replace(def,old_states,new_states),old_set,new_set);
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'9e69b5a6d99a7feec166205950b28ea70a1f2063bcfd0cc55529fde14a36db50' THEN
  RAISE EXCEPTION 'Unexpected receipt inbox definition; nothing changed';
 END IF;
END $guard$;
ALTER TABLE timeax_core.inbox_dispositions
 DROP CONSTRAINT inbox_dispositions_kind_check,
 DROP CONSTRAINT inbox_dispositions_state_check,
 ADD CONSTRAINT inbox_dispositions_kind_check CHECK(kind IN ('team-message','team-notice','agency-join','backdated-internal','backdated-factory','factory-receipt')),
 ADD CONSTRAINT inbox_dispositions_state_check CHECK(
   CASE WHEN kind='factory-receipt' THEN state='read' ELSE state IN ('archived','deleted') END);
-- A generic notification tap opens the bell feed rather than Messages. Generic
-- messages keep their existing route, and payslip/reminder jobs are untouched.
ALTER TABLE timeax_push.jobs ADD COLUMN notification_only boolean NOT NULL DEFAULT false;
DO $push_guard$
DECLARE
 fn constant regprocedure:='timeax_api.web_push(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 old_claim constant text:=$a$   || CASE WHEN j.hours_reminder THEN jsonb_build_object('hoursReminder',true) ELSE '{}'::jsonb END),'[]'::jsonb)$a$;
 new_claim constant text:=$b$   || CASE WHEN j.hours_reminder THEN jsonb_build_object('hoursReminder',true) ELSE '{}'::jsonb END
   || CASE WHEN j.notification_only THEN jsonb_build_object('notificationOnly',true) ELSE '{}'::jsonb END),'[]'::jsonb)$b$;
BEGIN
 IF (SELECT proowner FROM pg_proc WHERE oid=fn)<>'postgres'::regrole
    OR encode(sha256(convert_to(def,'UTF8')),'hex') <> '9ad305c01ce277602f8ebf62aad5e2ff8611fc580f5ea0c64715cc1fc56b2fd5'
    OR cardinality(string_to_array(def,old_claim))<>2 THEN
  RAISE EXCEPTION 'Unexpected push definition; factory receipt notification not installed';
 END IF;
 EXECUTE replace(def,old_claim,new_claim);
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'616181a3ef8ae5087c43748ad3d4787b1a4f8d6cfda9f85505b4b6adda7925ee' THEN
  RAISE EXCEPTION 'Unexpected push definition after receipt notification change';
 END IF;
END $push_guard$;
CREATE FUNCTION timeax_push.enqueue_notification(p_member uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $body$
 INSERT INTO timeax_push.jobs(subscription_id,organization_id,last_recipient,notification_only)
 SELECT s.id,m.organization_id,m.id,true
 FROM timeax_core.memberships m
 JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.state='active'
 JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
 JOIN timeax_core.identity_issuers issuer ON issuer.issuer=i.issuer AND issuer.active
 JOIN timeax_push.subscriptions s ON s.identity_id=m.identity_id AND s.expires_at>clock_timestamp()
 WHERE m.id=p_member AND m.state='active'
 ON CONFLICT(subscription_id,organization_id,payslip_id,hours_reminder)
 DO UPDATE SET queued_at=clock_timestamp(),last_recipient=excluded.last_recipient,notification_only=true;
$body$;
REVOKE ALL ON FUNCTION timeax_push.enqueue_notification(uuid) FROM PUBLIC,anon,authenticated,service_role,timeax_inbox_login,timeax_web_push_login;
CREATE FUNCTION timeax_core.capture_factory_receipt_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $body$
DECLARE receiver uuid;
BEGIN
 IF TG_TABLE_SCHEMA<>'timeax_core' OR TG_TABLE_NAME<>'received_factory_timecards' OR TG_OP<>'INSERT'
   OR NEW.leader_membership_id IS NULL OR NEW.snapshot->>'organizationId' IS DISTINCT FROM NEW.agency_id::text
   OR to_regprocedure('timeax_push.enqueue_notification(uuid)') IS NULL THEN RETURN NEW; END IF;
 FOR receiver IN
   SELECT m.id FROM timeax_core.memberships m
   JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.kind='agency' AND o.state='active'
   JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
   JOIN timeax_core.identity_issuers s ON s.issuer=i.issuer AND s.active
   WHERE m.organization_id=NEW.agency_id AND m.organization_kind='agency' AND m.role='agency_admin' AND m.state='active'
 LOOP
   BEGIN
     PERFORM timeax_push.enqueue_notification(receiver);
   EXCEPTION WHEN OTHERS THEN
     -- Optional device delivery must not roll back an otherwise successful timesheet.
     RAISE LOG 'Timeax factory receipt push unavailable (SQLSTATE %)',SQLSTATE;
   END;
 END LOOP;
 RETURN NEW;
END $body$;
REVOKE ALL ON FUNCTION timeax_core.capture_factory_receipt_notice() FROM PUBLIC,anon,authenticated,service_role,timeax_inbox_login,timeax_web_push_login;
CREATE TRIGGER timeax_push_factory_receipt
 AFTER INSERT ON timeax_core.received_factory_timecards
 FOR EACH ROW WHEN (NEW.leader_membership_id IS NOT NULL)
 EXECUTE FUNCTION timeax_core.capture_factory_receipt_notice();
COMMIT;
