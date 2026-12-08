BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef('timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex') <> 'd79cf160bffe1f4354ce34d5ae73897b143b9e142546e85dae1c48c69728ec6c'
 OR (SELECT with_check FROM pg_catalog.pg_policies WHERE schemaname='timeax_core' AND tablename='nfc_stationary_enrollment' AND policyname='stationary_registry_insert')
 IS DISTINCT FROM '((expires_at > clock_timestamp()) AND (expires_at <= (clock_timestamp() + ''00:10:00''::interval)) AND (consumed_at IS NULL))'
 THEN RAISE EXCEPTION 'Unexpected stationary pairing baseline'; END IF;
END
$guard$;
ALTER POLICY stationary_registry_insert ON timeax_core.nfc_stationary_enrollment
 WITH CHECK (expires_at>clock_timestamp() AND expires_at<=clock_timestamp()+interval '60 minutes' AND consumed_at IS NULL);
GRANT UPDATE(token_digest) ON timeax_core.nfc_stationary_enrollment TO timeax_stationary_registry_owner;
GRANT timeax_stationary_registry_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_stationary_registry_owner;
SET LOCAL ROLE timeax_stationary_registry_owner;
CREATE OR REPLACE FUNCTION timeax_api.stationary_site_pair(p_issuer text, p_subject uuid, p_session text, p_org uuid, p_site uuid, p_action text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor uuid; row_id uuid; card_id_value uuid; tok text; bind text; box text; cut timestamptz;
 draft timeax_core.nfc_stationary_enrollment%ROWTYPE; counter_value int;
BEGIN
 IF session_user NOT IN ('timeax_stationary_pair_login','timeax_timecards_login')
  OR p_issuer IS NULL OR p_subject IS NULL OR p_org IS NULL OR p_site IS NULL
  OR p_session IS NULL OR p_session !~ '^[0-9a-f]{64}$'
  OR p_action IS NULL OR p_action NOT IN ('prepare','pending','evidence')
  OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>512
 THEN RETURN NULL; END IF;
 tok:=p_input->>'tokenDigest';
 IF tok IS NULL OR tok !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i
 JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session
 JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'
 JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'
 JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active AND j.active AND w.expires_at>clock_timestamp()
 FOR SHARE OF i,j,w,m,o,s;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_action='prepare' THEN
  IF NOT(p_input ?& ARRAY['tokenDigest','cardId','binding','sealed']) OR
   (p_input-ARRAY['tokenDigest','cardId','binding','sealed'])<>'{}'::jsonb OR
   coalesce(p_input->>'cardId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  card_id_value:=(p_input->>'cardId')::uuid; bind:=p_input->>'binding'; box:=p_input->>'sealed';
  IF bind IS NULL OR bind !~ '^[0-9a-f]{32}$' OR bind ~ '^0+$' OR box IS NULL
   OR length(box) NOT BETWEEN 98 AND 130 OR box !~ '^v1[.][A-Za-z0-9_.-]+$' THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('stationary-card-mint/'||actor,0));
  IF (SELECT count(*) FROM (SELECT 1 FROM timeax_core.nfc_stationary_enrollment e
       WHERE e.owner_identity_id=actor AND e.expires_at>clock_timestamp() LIMIT 8) x)>=8 THEN RETURN NULL; END IF;
  cut:=clock_timestamp()+interval '60 minutes';
  INSERT INTO timeax_core.nfc_calendar_cards(id,organization_id,worksite_id)
   VALUES(card_id_value,p_org,p_site);
  INSERT INTO timeax_core.nfc_stationary_key_envelopes(binding,card_id,profile,sealed)
   VALUES(bind,card_id_value,'ntag424-aes-sdm-uid-cnt-empty-mac-v1',box);
  INSERT INTO timeax_core.nfc_stationary_enrollment(card_id,token_digest,owner_identity_id,session_digest,expires_at)
   VALUES(card_id_value,tok,actor,p_session,cut);
  RETURN jsonb_build_object('cardId',card_id_value,'expiresAt',to_char(cut AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'));
 END IF;
 -- Recover only a verified-session draft minted under the new one-hour setup.
 -- Keep its original deadline and first scan, and never return key material.
 IF p_action='pending' AND p_input ? 'resume' THEN
  IF p_input<>jsonb_build_object('tokenDigest',tok,'resume',true) THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('stationary-card-mint/'||actor,0));
  SELECT e.id INTO row_id FROM timeax_core.nfc_stationary_enrollment e
   JOIN timeax_core.nfc_calendar_cards c ON c.id=e.card_id
   JOIN timeax_core.nfc_stationary_key_envelopes k ON k.card_id=e.card_id
   WHERE e.owner_identity_id=actor AND e.session_digest=p_session AND e.expires_at>clock_timestamp()
     AND e.consumed_at IS NULL AND e.expires_at-k.created_at>interval '50 minutes'
     AND c.organization_id=p_org AND c.worksite_id=p_site AND NOT c.active AND c.verified_at IS NULL
   ORDER BY k.created_at DESC LIMIT 1 FOR UPDATE OF e;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE timeax_core.nfc_stationary_enrollment
   SET token_digest=tok WHERE id=row_id AND expires_at>clock_timestamp() AND consumed_at IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('organizationId',p_org,'worksiteId',p_site,
     'binding',k.binding,'firstRead',e.first_counter IS NOT NULL,
     'expiresAt',to_char(e.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
   FROM timeax_core.nfc_stationary_enrollment e JOIN timeax_core.nfc_stationary_key_envelopes k ON k.card_id=e.card_id
   WHERE e.id=row_id);
 END IF;
 SELECT e.id INTO row_id FROM timeax_core.nfc_stationary_enrollment e
 JOIN timeax_core.nfc_calendar_cards c ON c.id=e.card_id
 WHERE e.token_digest=tok AND e.owner_identity_id=actor AND e.session_digest=p_session
  AND e.expires_at>clock_timestamp() AND e.consumed_at IS NULL
  AND c.organization_id=p_org AND c.worksite_id=p_site AND NOT c.active AND c.verified_at IS NULL;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_action='pending' THEN
  IF p_input<>jsonb_build_object('tokenDigest',tok) THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('organizationId',p_org,'worksiteId',p_site,'cardId',e.card_id,
      'binding',k.binding,'profile',k.profile,'sealed',k.sealed)
   FROM timeax_core.nfc_stationary_enrollment e JOIN timeax_core.nfc_stationary_key_envelopes k ON k.card_id=e.card_id
   WHERE e.id=row_id AND e.expires_at>clock_timestamp() AND e.consumed_at IS NULL);
 END IF;
 -- This integer is supplied only by the restricted provisioning runtime
 -- after it verifies the expected card cryptographically. Not a web input.
 IF NOT(p_input ?& ARRAY['tokenDigest','counter']) OR (p_input-ARRAY['tokenDigest','counter'])<>'{}'::jsonb
  OR jsonb_typeof(p_input->'counter') IS DISTINCT FROM 'number' OR p_input->>'counter' !~ '^[1-9][0-9]{0,7}$' THEN RETURN NULL; END IF;
 counter_value:=(p_input->>'counter')::int;
 IF counter_value>16777215 THEN RETURN NULL; END IF;
 SELECT * INTO draft FROM timeax_core.nfc_stationary_enrollment e
  WHERE e.id=row_id AND e.expires_at>clock_timestamp() AND e.consumed_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF draft.first_counter IS NULL THEN
  UPDATE timeax_core.nfc_stationary_enrollment SET first_counter=counter_value WHERE id=draft.id;
  RETURN jsonb_build_object('state','first-read');
 END IF;
 IF counter_value<=draft.first_counter THEN RETURN NULL; END IF;
 UPDATE timeax_core.nfc_calendar_cards SET active=true,direct_calendar=true,verified_at=clock_timestamp(),last_counter=counter_value
  WHERE id=draft.card_id AND organization_id=p_org AND worksite_id=p_site AND NOT active AND verified_at IS NULL;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE timeax_core.nfc_stationary_enrollment SET final_counter=counter_value,consumed_at=clock_timestamp() WHERE id=draft.id;
 RETURN jsonb_build_object('state','verified','cardId',draft.card_id);
END
$function$;
RESET ROLE;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_stationary_registry_owner;
REVOKE timeax_stationary_registry_owner FROM postgres GRANTED BY postgres;
COMMIT;
