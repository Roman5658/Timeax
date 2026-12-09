-- PREPARED ONLY. Do not apply without supervised operation approval.
-- No live account/site/card identifiers or keys are part of this migration.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE TABLE timeax_core.nfc_owned_recovery_authorizations (
 id uuid PRIMARY KEY,
 subject uuid NOT NULL,
 organization_id uuid NOT NULL,
 worksite_id uuid NOT NULL,
 card_id uuid NOT NULL UNIQUE,
 binding text NOT NULL CHECK(binding ~ '^[0-9a-f]{32}$' AND binding !~ '^0+$'),
 starts_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 claimed_at timestamptz,
 CHECK (expires_at>starts_at AND expires_at<=starts_at+interval '60 minutes'),
 CHECK (claimed_at IS NULL OR claimed_at>=starts_at AND claimed_at<=expires_at)
);
ALTER TABLE timeax_core.nfc_owned_recovery_authorizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.nfc_owned_recovery_authorizations FROM PUBLIC,anon,authenticated,service_role,timeax_timecards_login,timeax_stationary_pair_login;
GRANT SELECT, UPDATE (claimed_at) ON timeax_core.nfc_owned_recovery_authorizations TO timeax_stationary_registry_owner;
CREATE POLICY nfc_recovery_owner ON timeax_core.nfc_owned_recovery_authorizations TO timeax_stationary_registry_owner USING(true) WITH CHECK(true);

DO $migration$
DECLARE
 fn constant regprocedure:='timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 owner_role constant text:='timeax_stationary_registry_owner';
 actor_name constant text:=current_user;
 can_use boolean:=pg_has_role(current_user,owner_role,'USAGE');
 can_set boolean:=pg_has_role(current_user,owner_role,'SET');
 mark constant text:=$mark$ IF p_action='prepare' THEN$mark$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>owner_role
    OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'029e2af347a0effed0d0104af3a7095d28f614090538ee2a0a4be44823406eab'
    OR cardinality(string_to_array(def,mark))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary pairing definition; recovery not installed'; END IF;
 def:=replace(def,mark,$branch$ IF p_action='evidence' AND p_input ? 'recoveryId' THEN
  -- Same verified cookie, active agency membership and exact owned site checks
  -- already passed above. This command never returns any card key material.
  IF NOT(p_input ?& ARRAY['tokenDigest','recoveryId','cardId','binding','counter'])
     OR (p_input-ARRAY['tokenDigest','recoveryId','cardId','binding','counter'])<>'{}'::jsonb
     OR coalesce(p_input->>'recoveryId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     OR coalesce(p_input->>'cardId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     OR coalesce(p_input->>'binding','') !~ '^[0-9a-f]{32}$'
     OR jsonb_typeof(p_input->'counter') IS DISTINCT FROM 'number'
     OR coalesce(p_input->>'counter','') !~ '^[1-9][0-9]{0,7}$'
     OR tok<>encode(sha256(convert_to('timeax:owner-nfc-recovery:v1:'||(p_input->>'recoveryId'),'UTF8')),'hex')
  THEN RETURN NULL; END IF;
  card_id_value:=(p_input->>'cardId')::uuid;
  counter_value:=(p_input->>'counter')::int;
  IF counter_value>16777215 THEN RETURN NULL; END IF;
  -- Guard against the last application-consumed tap. This doesn't assert
  -- physical location/time: SDM authenticates only the card and counter.
  PERFORM 1 FROM timeax_core.nfc_calendar_cards c
   JOIN timeax_core.nfc_stationary_key_envelopes k ON k.card_id=c.id AND k.binding=p_input->>'binding'
   WHERE c.id=card_id_value AND c.organization_id=p_org AND c.worksite_id=p_site
     AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL AND c.last_counter<counter_value
   FOR SHARE OF c;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE timeax_core.nfc_owned_recovery_authorizations a
   SET claimed_at=statement_timestamp()
   WHERE a.id=(p_input->>'recoveryId')::uuid AND a.subject=p_subject AND a.organization_id=p_org
     AND a.worksite_id=p_site AND a.card_id=card_id_value AND a.binding=p_input->>'binding'
     AND a.starts_at<=statement_timestamp() AND a.expires_at>statement_timestamp() AND a.claimed_at IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('state','claimed','cardId',card_id_value);
 END IF;
$branch$||mark);
 IF NOT can_use THEN EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE',owner_role,actor_name); END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'8d0f339d070077d588a45df2c855d401af61e2bd052fc263100e138e32c37300' THEN
  RAISE EXCEPTION 'Unexpected owned recovery definition; nothing changed';
 END IF;
 IF NOT can_use THEN
  EXECUTE format('GRANT %I TO %I WITH INHERIT FALSE, SET %s',owner_role,actor_name,CASE WHEN can_set THEN 'TRUE' ELSE 'FALSE' END);
 END IF;
END $migration$;
COMMIT;
