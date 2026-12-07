-- Extends the stationary clock schema for self-service enrollment.
-- This migration is preparatory: no URLs, roles, keys, or sites are activated.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';

CREATE TABLE timeax_core.nfc_stationary_key_envelopes (
 binding text PRIMARY KEY CHECK(binding ~ '^[0-9a-f]{32}$' AND binding !~ '^0+$'),
 card_id uuid NOT NULL UNIQUE REFERENCES timeax_core.nfc_calendar_cards(id),
 profile text NOT NULL CHECK(profile='ntag424-aes-sdm-uid-cnt-empty-mac-v1'),
 sealed text NOT NULL CHECK(length(sealed) BETWEEN 98 AND 130 AND sealed ~ '^v1[.][A-Za-z0-9_.-]+$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE timeax_core.nfc_stationary_enrollment (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 card_id uuid NOT NULL UNIQUE REFERENCES timeax_core.nfc_calendar_cards(id),
 token_digest text NOT NULL UNIQUE CHECK(token_digest ~ '^[0-9a-f]{64}$'),
 owner_identity_id uuid NOT NULL REFERENCES timeax_core.identities(id),
 session_digest text NOT NULL CHECK(session_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 first_counter int CHECK(first_counter BETWEEN 1 AND 16777215),
 final_counter int CHECK(final_counter BETWEEN 1 AND 16777215),
 consumed_at timestamptz,
 CHECK(final_counter IS NULL OR first_counter IS NOT NULL AND final_counter>first_counter),
 CHECK(consumed_at IS NULL OR final_counter IS NOT NULL)
);
CREATE INDEX nfc_stationary_enrollment_expiry ON timeax_core.nfc_stationary_enrollment(expires_at) WHERE consumed_at IS NULL;
ALTER TABLE timeax_core.nfc_stationary_key_envelopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.nfc_stationary_enrollment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.nfc_stationary_key_envelopes,timeax_core.nfc_stationary_enrollment
 FROM PUBLIC,anon,authenticated,service_role;

-- Resolve only verified, enabled cards. The server opens each envelope under
-- authenticated associated data binding this exact organization/site/card.
-- No public or runtime-role permissions are issued by this migration.
CREATE FUNCTION timeax_api.stationary_active_envelope(p_binding text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
 SELECT jsonb_build_object('organizationId',c.organization_id,'worksiteId',c.worksite_id,'cardId',c.id,
  'binding',e.binding,'active',true,'verified',true,'profile',e.profile,'sealed',e.sealed)
 FROM timeax_core.nfc_stationary_key_envelopes e
 JOIN timeax_core.nfc_calendar_cards c ON c.id=e.card_id
 JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.owner_organization_id=c.organization_id AND w.active
 JOIN timeax_core.organizations o ON o.id=c.organization_id AND o.kind='agency' AND o.state='active'
 WHERE p_binding ~ '^[0-9a-f]{32}$' AND e.binding=p_binding
  AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL
$f$;
REVOKE ALL ON FUNCTION timeax_api.stationary_active_envelope(text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
