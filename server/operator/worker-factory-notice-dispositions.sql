-- Per-worker disposition of completed factory attendance decisions only.
-- Does not change a shift, receipt, payroll, or another membership's notification.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $worker_inbox$
DECLARE
 fn constant regprocedure:='timeax_api.inbox(text,text,text,jsonb)'::regprocedure;
 original text:=pg_get_functiondef(fn);
 def text:=replace(original,chr(13)||chr(10),chr(10));
 old_context constant text:=$a$  RETURN jsonb_build_object('membershipId',m.id,
   'states'$a$;
 new_context constant text:=$b$  RETURN jsonb_build_object('membershipId',m.id,
   'factoryPresenceActions',m.role='worker' AND m.organization_kind='agency',
   'states'$b$;
 old_allowed constant text:=$a$  WHEN k IN ('team-message','team-notice') THEN EXISTS($a$;
 new_allowed constant text:=$b$  WHEN k='factory-presence' AND m.role='worker' AND m.organization_kind='agency' THEN EXISTS(
   SELECT 1 FROM timeax_core.factory_timecard_events e
   WHERE e.id=entry AND e.after_record->>'membership_id'=m.id::text AND e.after_record->>'agency_id'=org::text
    AND e.created_at>=statement_timestamp()-interval '30 days'
    AND (e.action IN ('presence-cancel','presence-restore','presence-correct','review-request-confirm','review-request-correct','review-request-reject')
      OR (e.action IN ('presence-select-nfc','presence-select-foreman') AND e.result->'hoursChanged'='true'::jsonb)))
  WHEN k IN ('team-message','team-notice') THEN EXISTS($b$;
BEGIN
 IF current_user<>'postgres' OR (SELECT proowner FROM pg_proc WHERE oid=fn)<>'postgres'::regrole
  -- The installed requests block has mixed CRLF; accept only the two exact reviewed forms.
  OR encode(sha256(convert_to(original,'UTF8')),'hex') NOT IN (
     '9e69b5a6d99a7feec166205950b28ea70a1f2063bcfd0cc55529fde14a36db50',
     '22dece66b9ca28a0afcc34761ff171114ec0e3ee261cf0211392df0adf7ee650')
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'22dece66b9ca28a0afcc34761ff171114ec0e3ee261cf0211392df0adf7ee650'
  OR cardinality(string_to_array(def,old_context))<>2 OR cardinality(string_to_array(def,old_allowed))<>2
 THEN RAISE EXCEPTION 'Unexpected inbox definition; no worker notification change'; END IF;
 EXECUTE replace(replace(def,old_context,new_context),old_allowed,new_allowed);
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'fc9b452130e42612e9dc5d5434db9fa534dcb62e5f99f66cf742283940659a3c'
 THEN RAISE EXCEPTION 'Unexpected worker inbox definition; no changes'; END IF;
END $worker_inbox$;
ALTER TABLE timeax_core.inbox_dispositions
 DROP CONSTRAINT inbox_dispositions_kind_check,
 ADD CONSTRAINT inbox_dispositions_kind_check CHECK(kind IN (
  'team-message','team-notice','agency-join','backdated-internal','backdated-factory','factory-receipt','factory-presence'));
COMMIT;
