-- Install after web-push-payslips.sql and only after deploying the compatible server.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $guard$
BEGIN
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.web_push(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex')
    IS DISTINCT FROM 'c94ef33a0a9ecb9f1e2ff1bc1199b76d8f7b9ed97d66c2b1e54ab4e7f33b548c' THEN
  RAISE EXCEPTION 'Unexpected existing Web Push RPC fingerprint';
 END IF;
END;
$guard$;
ALTER TABLE timeax_push.jobs ADD COLUMN hours_reminder boolean NOT NULL DEFAULT false;
ALTER TABLE timeax_push.jobs DROP CONSTRAINT push_jobs_unique_destination;
ALTER TABLE timeax_push.jobs ADD CONSTRAINT push_jobs_unique_destination
 UNIQUE NULLS NOT DISTINCT(subscription_id,organization_id,payslip_id,hours_reminder);

CREATE OR REPLACE FUNCTION timeax_push.enqueue(p_member uuid) RETURNS void LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,pg_temp AS $f$
 INSERT INTO timeax_push.jobs(subscription_id,organization_id,last_recipient)
 SELECT s.id,m.organization_id,m.id FROM timeax_core.memberships m JOIN timeax_push.subscriptions s ON s.identity_id=m.identity_id
 WHERE m.id=p_member AND m.state='active' AND s.expires_at>clock_timestamp()
 ON CONFLICT(subscription_id,organization_id,payslip_id,hours_reminder) DO UPDATE SET queued_at=clock_timestamp(),last_recipient=excluded.last_recipient
$f$;
CREATE OR REPLACE FUNCTION timeax_push.enqueue_payslip(p_member uuid,p_publication uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $f$
 INSERT INTO timeax_push.jobs(subscription_id,organization_id,last_recipient,payslip_id)
 SELECT s.id,m.organization_id,m.id,n.publication_id
 FROM timeax_core.payroll_notifications n
 JOIN timeax_core.memberships m ON m.id=n.membership_id AND m.organization_id=n.organization_id
 JOIN timeax_push.subscriptions s ON s.identity_id=m.identity_id
 WHERE m.id=p_member AND n.publication_id=p_publication AND n.state='active'
  AND m.role='worker' AND m.state='active' AND s.expires_at>clock_timestamp()
 ON CONFLICT(subscription_id,organization_id,payslip_id,hours_reminder) DO UPDATE SET queued_at=clock_timestamp(),last_recipient=excluded.last_recipient
$f$;
CREATE OR REPLACE FUNCTION timeax_push.capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $f$
DECLARE target uuid; reminder boolean;
BEGIN
 IF TG_TABLE_SCHEMA='timeax_team' AND TG_TABLE_NAME='deliveries' THEN
  IF NEW.read_at IS NULL THEN
   -- Only a fixed, non-sensitive reminder from that worker's agency can get the dedicated push.
   SELECT EXISTS(SELECT 1 FROM timeax_team.entries e
    JOIN timeax_core.memberships sender ON sender.id=e.sender
    JOIN timeax_core.memberships receiver ON receiver.id=NEW.recipient AND receiver.organization_id=sender.organization_id
    WHERE e.id=NEW.entry_id AND e.kind='message' AND e.state='active' AND sender.role='agency_admin' AND sender.state='active'
     AND receiver.role='worker' AND receiver.state='active' AND COALESCE(e.payload->>'replyTo','')=''
     AND e.payload->>'text' IN (
      'Please enter your working hours in Timeax.',
      'Пожалуйста, внесите свои рабочие часы в Timeax.',
      'Wpisz swoje godziny pracy w Timeax.',
      'Будь ласка, внесіть свої робочі години в Timeax.'
     )) INTO reminder;
   IF reminder THEN
    INSERT INTO timeax_push.jobs(subscription_id,organization_id,last_recipient,hours_reminder)
    SELECT s.id,m.organization_id,m.id,true FROM timeax_core.memberships m
    JOIN timeax_push.subscriptions s ON s.identity_id=m.identity_id
    WHERE m.id=NEW.recipient AND m.state='active' AND s.expires_at>clock_timestamp()
    ON CONFLICT(subscription_id,organization_id,payslip_id,hours_reminder)
    DO UPDATE SET queued_at=clock_timestamp(),last_recipient=excluded.last_recipient;
   ELSE PERFORM timeax_push.enqueue(NEW.recipient);
   END IF;
  END IF;
 ELSE
  FOR target IN SELECT id FROM timeax_core.memberships WHERE organization_id=NEW.agency_id AND role='agency_admin' AND state='active'
  LOOP PERFORM timeax_push.enqueue(target); END LOOP;
 END IF;
 RETURN NEW;
END
$f$;

CREATE OR REPLACE FUNCTION timeax_api.web_push(p_issuer text,p_subject text,p_action text,p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $f$
DECLARE principal uuid; current_lease uuid; entry timeax_push.jobs%ROWTYPE; sub timeax_push.subscriptions%ROWTYPE;
 claimed jsonb; sess text; endpoint_value text; until_at timestamptz;
BEGIN
 IF session_user<>'timeax_web_push_login' THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 IF p_action='claim' AND p_issuer IS NULL AND p_subject IS NULL THEN
  current_lease:=(p_input->>'lease')::uuid;
  IF current_lease IS NULL THEN RAISE EXCEPTION 'Invalid lease' USING ERRCODE='22023'; END IF;
  DELETE FROM timeax_push.subscriptions WHERE expires_at<=clock_timestamp();
  DELETE FROM timeax_push.jobs WHERE queued_at<clock_timestamp()-interval '1 hour';
  WITH batch AS (
   SELECT j.id FROM timeax_push.jobs j JOIN timeax_push.subscriptions s ON s.id=j.subscription_id
   JOIN timeax_core.memberships m ON m.id=j.last_recipient AND m.identity_id=s.identity_id AND m.organization_id=j.organization_id
   JOIN timeax_core.organizations o ON o.id=j.organization_id
   JOIN timeax_core.identities i ON i.id=s.identity_id
   JOIN timeax_core.identity_issuers u ON u.issuer=i.issuer
   WHERE j.next_attempt<=clock_timestamp() AND (j.lease_until IS NULL OR j.lease_until<=clock_timestamp())
    AND m.state='active' AND o.state='active' AND i.active AND u.active AND s.expires_at>clock_timestamp()
    AND (j.payslip_id IS NULL OR (m.role='worker' AND EXISTS (
     SELECT 1 FROM timeax_core.payroll_notifications p WHERE p.publication_id=j.payslip_id
      AND p.organization_id=j.organization_id AND p.membership_id=j.last_recipient AND p.state='active'
    )))
   ORDER BY j.next_attempt,j.id LIMIT 12 FOR UPDATE OF j SKIP LOCKED
  ), leased AS (
   UPDATE timeax_push.jobs j SET lease=current_lease,lease_until=clock_timestamp()+interval '60 seconds',
    claim_started=clock_timestamp(),attempts=j.attempts+1 FROM batch b WHERE j.id=b.id RETURNING j.*
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',j.id,'organizationId',j.organization_id,'language',s.language,
   'subscription',jsonb_build_object('endpoint',s.endpoint,'keys',s.keys))
   || CASE WHEN j.payslip_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('payslipId',j.payslip_id) END
   || CASE WHEN j.hours_reminder THEN jsonb_build_object('hoursReminder',true) ELSE '{}'::jsonb END),'[]'::jsonb)
  INTO claimed FROM leased j JOIN timeax_push.subscriptions s ON s.id=j.subscription_id;
  RETURN claimed;
 END IF;
 IF p_action='finish' AND p_issuer IS NULL AND p_subject IS NULL THEN
  SELECT * INTO entry FROM timeax_push.jobs WHERE id=(p_input->>'id')::uuid AND lease=(p_input->>'lease')::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',true); END IF;
  IF p_input->>'outcome'='expired' THEN
   DELETE FROM timeax_push.subscriptions WHERE id=entry.subscription_id;
  ELSIF p_input->>'outcome'='retry' AND entry.attempts<5 THEN
   UPDATE timeax_push.jobs SET next_attempt=clock_timestamp()+make_interval(secs=>15*(2^entry.attempts)::int),lease=NULL,lease_until=NULL WHERE id=entry.id;
  ELSIF entry.queued_at>entry.claim_started THEN
   UPDATE timeax_push.jobs SET attempts=0,next_attempt=clock_timestamp(),lease=NULL,lease_until=NULL WHERE id=entry.id;
  ELSE DELETE FROM timeax_push.jobs WHERE id=entry.id; END IF;
  RETURN jsonb_build_object('ok',true);
 END IF;
 SELECT i.id INTO principal FROM timeax_core.identities i JOIN timeax_core.identity_issuers u ON u.issuer=i.issuer
 WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active AND u.active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 sess:=p_input->>'session'; endpoint_value:=p_input->>'endpoint';
 IF sess IS NULL OR sess !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid session' USING ERRCODE='22023'; END IF;
 IF p_action='logout' THEN
  DELETE FROM timeax_push.subscriptions WHERE identity_id=principal AND session_hash=sess;
  RETURN jsonb_build_object('enabled',false);
 END IF;
 IF p_action IN ('enable','status') THEN
  PERFORM 1 FROM timeax_core.web_sessions w WHERE w.token_digest=sess AND w.subject::text=p_subject AND w.expires_at>clock_timestamp() FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 END IF;
 IF p_action='disable' THEN
  DELETE FROM timeax_push.subscriptions WHERE identity_id=principal AND endpoint=endpoint_value;
  RETURN jsonb_build_object('enabled',false);
 END IF;
 IF p_action='status' THEN
  UPDATE timeax_push.subscriptions SET session_hash=sess,expires_at=clock_timestamp()+interval '90 days'
  WHERE identity_id=principal AND endpoint=endpoint_value AND expires_at>clock_timestamp();
  RETURN jsonb_build_object('enabled',FOUND);
 END IF;
 IF p_action='enable' THEN
  until_at:=clock_timestamp()+interval '90 days';
  IF until_at IS NULL OR until_at<=clock_timestamp() OR endpoint_value IS NULL OR p_input->'keys' IS NULL OR NOT EXISTS(
   SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id
   WHERE m.identity_id=principal AND m.state='active' AND o.state='active')
  THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('push-subscriptions/'||principal,0));
  SELECT * INTO sub FROM timeax_push.subscriptions WHERE endpoint=endpoint_value FOR UPDATE;
  IF sub.id IS NOT NULL AND sub.identity_id=principal AND sub.session_hash=sess AND sub.keys=p_input->'keys' THEN
   UPDATE timeax_push.subscriptions SET expires_at=until_at,language=p_input->>'language' WHERE id=sub.id;
  ELSE
   DELETE FROM timeax_push.subscriptions WHERE id=sub.id;
   DELETE FROM timeax_push.subscriptions WHERE identity_id=principal AND expires_at<=clock_timestamp();
   IF (SELECT count(*) FROM timeax_push.subscriptions WHERE identity_id=principal)>=8 THEN RAISE EXCEPTION 'Device limit' USING ERRCODE='22023'; END IF;
   INSERT INTO timeax_push.subscriptions(identity_id,endpoint,keys,session_hash,expires_at,language)
    VALUES(principal,endpoint_value,p_input->'keys',sess,until_at,p_input->>'language');
  END IF;
  RETURN jsonb_build_object('enabled',true);
 END IF;
 RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';
END
$f$;
DO $guard$
BEGIN
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.web_push(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex')
    IS DISTINCT FROM '9ad305c01ce277602f8ebf62aad5e2ff8611fc580f5ea0c64715cc1fc56b2fd5' THEN
  RAISE EXCEPTION 'Unexpected updated Web Push RPC fingerprint';
 END IF;
END;
$guard$;
COMMIT;
