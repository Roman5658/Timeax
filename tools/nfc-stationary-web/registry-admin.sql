-- Card management for a single authorized agency worksite per call.
-- Apply after direct-calendar.sql and registry-storage.sql. No grants here.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE INDEX nfc_stationary_cards_site ON timeax_core.nfc_calendar_cards(organization_id,worksite_id)
 WHERE active AND direct_calendar AND verified_at IS NOT NULL;

CREATE FUNCTION timeax_api.stationary_site_settings(p_issuer text,p_subject uuid,p_session text,p_org uuid,p_site uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE actor uuid; v_card uuid; current_mode text; fallback text; ready boolean;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_stationary_settings_login'
   OR p_issuer IS NULL OR p_subject IS NULL OR p_org IS NULL OR p_site IS NULL
   OR p_session IS NULL OR p_session !~ '^[0-9a-f]{64}$'
   OR p_action IS NULL OR p_action NOT IN ('status','activate','disable')
   OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>192
 THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i
 JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session
 JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'
 JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'
 JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active AND j.active AND w.expires_at>clock_timestamp();
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_action='status' THEN
  IF p_input<>'{}'::jsonb THEN RETURN NULL; END IF;
 ELSE
  IF coalesce(p_input->>'cardId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  v_card:=(p_input->>'cardId')::uuid;
  -- Use the same card-before-site lock order as the recording operation.
  PERFORM 1 FROM timeax_core.nfc_calendar_cards c JOIN timeax_core.nfc_stationary_key_envelopes e ON e.card_id=c.id
   WHERE c.id=v_card AND c.organization_id=p_org AND c.worksite_id=p_site AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL
   FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||p_site,0));
  -- A session or worksite assignment can be revoked while the lock is pending.
  PERFORM 1 FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
   JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp()
   JOIN timeax_core.memberships m ON m.identity_id=i.id AND m.organization_id=p_org AND m.role='agency_admin' AND m.state='active'
   JOIN timeax_core.organizations o ON o.id=p_org AND o.kind='agency' AND o.state='active'
   JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active
   WHERE i.id=actor AND i.active FOR SHARE OF i,j,w,m,o,s;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p
   WHERE p.organization_id=p_org AND p.worksite_id=p_site FOR UPDATE;
  IF p_action='activate' THEN
   IF NOT(p_input ? 'cardId') OR (p_input-'cardId')<>'{}'::jsonb THEN RETURN NULL; END IF;
   INSERT INTO timeax_core.agency_worksite_preferences(organization_id,worksite_id,planned_time_mode) VALUES(p_org,p_site,'nfc_stationary')
    ON CONFLICT(organization_id,worksite_id) DO UPDATE SET planned_time_mode=excluded.planned_time_mode;
  ELSE
   IF NOT(p_input ?& ARRAY['cardId','fallback']) OR (p_input-ARRAY['cardId','fallback'])<>'{}'::jsonb THEN RETURN NULL; END IF;
   fallback:=p_input->>'fallback';
   IF fallback IS NOT NULL AND fallback NOT IN ('leader','manual') THEN RETURN NULL; END IF;
   IF EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_open x WHERE x.card_id=v_card)
    THEN RETURN jsonb_build_object('error','shift-open'); END IF;
   SELECT EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_cards c
     JOIN timeax_core.nfc_stationary_key_envelopes e ON e.card_id=c.id
    WHERE c.organization_id=p_org AND c.worksite_id=p_site AND c.id<>v_card AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL)
   INTO ready;
   IF current_mode='nfc_stationary' AND NOT ready THEN
    IF fallback IS NULL THEN RETURN jsonb_build_object('error','choose-fallback'); END IF;
    UPDATE timeax_core.agency_worksite_preferences
     SET planned_time_mode=fallback WHERE organization_id=p_org AND worksite_id=p_site AND planned_time_mode='nfc_stationary';
   ELSIF fallback IS NOT NULL THEN RETURN jsonb_build_object('error','changed');
   END IF;
   UPDATE timeax_core.nfc_calendar_cards SET active=false
    WHERE id=v_card AND organization_id=p_org AND worksite_id=p_site AND active;
  END IF;
 END IF;
 SELECT p.planned_time_mode INTO current_mode FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=p_org AND p.worksite_id=p_site;
 RETURN jsonb_build_object('organizationId',p_org,'worksiteId',p_site,'mode',current_mode,'cards',
  (SELECT coalesce(jsonb_agg(a.card ORDER BY a.verified DESC),'[]'::jsonb) FROM
   (SELECT jsonb_build_object('id',c.id,'verifiedAt',c.verified_at) AS card,c.verified_at AS verified
    FROM timeax_core.nfc_calendar_cards c JOIN timeax_core.nfc_stationary_key_envelopes e ON e.card_id=c.id
    WHERE c.organization_id=p_org AND c.worksite_id=p_site AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL
    ORDER BY c.verified_at DESC,c.id LIMIT 50) a));
END
$f$;
REVOKE ALL ON FUNCTION timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
