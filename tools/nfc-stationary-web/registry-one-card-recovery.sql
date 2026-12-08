BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
GRANT timeax_stationary_registry_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_stationary_registry_owner;
SET LOCAL ROLE timeax_stationary_registry_owner;
DO $rollout$
DECLARE def text:=pg_catalog.pg_get_functiondef('timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure);
 mark text:=$mark$ -- Recover only a verified-session draft minted after the original ten-minute setup.$mark$;
BEGIN
 IF pg_catalog.length(def)-pg_catalog.length(pg_catalog.replace(def,mark,''))<>pg_catalog.length(mark)
   OR position('p_input ? ''recover''' in def)>0 THEN RAISE EXCEPTION 'Unexpected pairing source'; END IF;
 EXECUTE pg_catalog.replace(def,mark,$change$ IF p_action='pending' AND p_input ? 'recover' THEN
  IF p_input<>jsonb_build_object('tokenDigest',tok,'recover',true)
    OR p_site<>'8e36f44c-3509-4542-bb71-8da503472f4e'::uuid THEN RETURN NULL; END IF;
  RETURN (SELECT pg_catalog.jsonb_build_object(
   'previous',pg_catalog.jsonb_build_object('organizationId',p_org,'worksiteId',p_site,'cardId',pc.id,'binding',pk.binding,'profile',pk.profile,'sealed',pk.sealed),
   'current',pg_catalog.jsonb_build_object('organizationId',p_org,'worksiteId',p_site,'cardId',nc.id,'binding',nk.binding,'profile',nk.profile,'sealed',nk.sealed))
   FROM timeax_core.nfc_stationary_key_envelopes pk
   JOIN timeax_core.nfc_calendar_cards pc ON pc.id=pk.card_id
   JOIN timeax_core.nfc_stationary_enrollment pe ON pe.card_id=pc.id
   JOIN timeax_core.nfc_stationary_key_envelopes nk ON nk.binding='3470950571fa4c05a4128933db62fa49'
   JOIN timeax_core.nfc_calendar_cards nc ON nc.id=nk.card_id
   JOIN timeax_core.nfc_stationary_enrollment ne ON ne.card_id=nc.id
   WHERE pk.binding='7e64588473ccf3f09a08d5ff57e284b2'
    AND pc.organization_id=p_org AND pc.worksite_id=p_site AND nc.organization_id=p_org AND nc.worksite_id=p_site
    AND NOT pc.active AND pc.verified_at IS NULL AND NOT nc.active AND nc.verified_at IS NULL
    AND pe.owner_identity_id=actor AND ne.owner_identity_id=actor
    AND pe.session_digest=p_session AND ne.session_digest=p_session
    AND pe.consumed_at IS NULL AND ne.consumed_at IS NULL
    AND pe.expires_at<=clock_timestamp() AND ne.expires_at>clock_timestamp());
 END IF;
$change$||mark);
END
$rollout$;
RESET ROLE;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_stationary_registry_owner;
REVOKE timeax_stationary_registry_owner FROM postgres GRANTED BY postgres;
COMMIT;
