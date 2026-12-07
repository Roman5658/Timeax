-- Optional operator privileges for the agency stationary-card registry.
-- The roles start NOLOGIN; passwords are provisioned separately. No live
-- card, organization preference or shift is added/modified by this file.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE ROLE timeax_stationary_registry_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
GRANT USAGE ON SCHEMA timeax_core TO timeax_stationary_registry_owner;
GRANT SELECT (id,issuer,subject,active), UPDATE(id) ON timeax_core.identities TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.identities FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_lock ON timeax_core.identities FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
CREATE POLICY stationary_registry_no_update ON timeax_core.identities AS RESTRICTIVE FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
GRANT SELECT (issuer,active), UPDATE(issuer) ON timeax_core.identity_issuers TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.identity_issuers FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_lock ON timeax_core.identity_issuers FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
CREATE POLICY stationary_registry_no_update ON timeax_core.identity_issuers AS RESTRICTIVE FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
GRANT SELECT (token_digest,subject,expires_at), UPDATE(token_digest) ON timeax_core.web_sessions TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.web_sessions FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_lock ON timeax_core.web_sessions FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
CREATE POLICY stationary_registry_no_update ON timeax_core.web_sessions AS RESTRICTIVE FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
GRANT SELECT (id,organization_id,identity_id,role,state), UPDATE(id) ON timeax_core.memberships TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.memberships FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_lock ON timeax_core.memberships FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
CREATE POLICY stationary_registry_no_update ON timeax_core.memberships AS RESTRICTIVE FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
GRANT SELECT (id,kind,state), UPDATE(id) ON timeax_core.organizations TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.organizations FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_lock ON timeax_core.organizations FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
CREATE POLICY stationary_registry_no_update ON timeax_core.organizations AS RESTRICTIVE FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
GRANT SELECT (id,owner_organization_id,active), UPDATE(id) ON timeax_core.worksites TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.worksites FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_lock ON timeax_core.worksites FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);
CREATE POLICY stationary_registry_no_update ON timeax_core.worksites AS RESTRICTIVE FOR UPDATE TO timeax_stationary_registry_owner USING (true) WITH CHECK (false);

GRANT SELECT (organization_id,worksite_id,planned_time_mode),
 INSERT (organization_id,worksite_id,planned_time_mode),UPDATE(planned_time_mode)
 ON timeax_core.agency_worksite_preferences TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.agency_worksite_preferences FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_insert ON timeax_core.agency_worksite_preferences FOR INSERT TO timeax_stationary_registry_owner WITH CHECK (planned_time_mode='nfc_stationary');
CREATE POLICY stationary_registry_update ON timeax_core.agency_worksite_preferences FOR UPDATE TO timeax_stationary_registry_owner USING (true)
 WITH CHECK (planned_time_mode IN ('nfc_stationary','manual','leader'));

GRANT SELECT (id,organization_id,worksite_id,active,direct_calendar,verified_at), INSERT(id,organization_id,worksite_id),
 UPDATE(active,direct_calendar,verified_at,last_counter) ON timeax_core.nfc_calendar_cards TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.nfc_calendar_cards FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_insert ON timeax_core.nfc_calendar_cards FOR INSERT TO timeax_stationary_registry_owner WITH CHECK (NOT active AND NOT direct_calendar AND verified_at IS NULL);
CREATE POLICY stationary_registry_update ON timeax_core.nfc_calendar_cards FOR UPDATE TO timeax_stationary_registry_owner USING (true)
 WITH CHECK (NOT active OR direct_calendar AND verified_at IS NOT NULL);
GRANT SELECT (card_id) ON timeax_core.nfc_calendar_open TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.nfc_calendar_open FOR SELECT TO timeax_stationary_registry_owner USING (true);
GRANT SELECT (binding,card_id,profile,sealed), INSERT (binding,card_id,profile,sealed)
 ON timeax_core.nfc_stationary_key_envelopes TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.nfc_stationary_key_envelopes FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_insert ON timeax_core.nfc_stationary_key_envelopes FOR INSERT TO timeax_stationary_registry_owner WITH CHECK (true);
GRANT SELECT, INSERT (card_id,token_digest,owner_identity_id,session_digest,expires_at), UPDATE(first_counter,final_counter,consumed_at)
 ON timeax_core.nfc_stationary_enrollment TO timeax_stationary_registry_owner;
CREATE POLICY stationary_registry_read ON timeax_core.nfc_stationary_enrollment FOR SELECT TO timeax_stationary_registry_owner USING (true);
CREATE POLICY stationary_registry_insert ON timeax_core.nfc_stationary_enrollment FOR INSERT TO timeax_stationary_registry_owner
 WITH CHECK (expires_at>clock_timestamp() AND expires_at<=clock_timestamp()+interval '10 minutes' AND consumed_at IS NULL);
CREATE POLICY stationary_registry_update ON timeax_core.nfc_stationary_enrollment FOR UPDATE TO timeax_stationary_registry_owner
 USING (consumed_at IS NULL AND expires_at>clock_timestamp()) WITH CHECK (expires_at>clock_timestamp());

GRANT timeax_stationary_registry_owner TO postgres;
GRANT USAGE,CREATE ON SCHEMA timeax_api TO timeax_stationary_registry_owner;
CREATE ROLE timeax_stationary_settings_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION CONNECTION LIMIT 4;
GRANT USAGE ON SCHEMA timeax_api TO timeax_stationary_settings_login;
GRANT EXECUTE ON FUNCTION timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb) TO timeax_stationary_settings_login;
ALTER FUNCTION timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb) OWNER TO timeax_stationary_registry_owner;
CREATE ROLE timeax_stationary_pair_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION CONNECTION LIMIT 4;
GRANT USAGE ON SCHEMA timeax_api TO timeax_stationary_pair_login;
GRANT EXECUTE ON FUNCTION timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb) TO timeax_stationary_pair_login;
ALTER FUNCTION timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb) OWNER TO timeax_stationary_registry_owner;
CREATE ROLE timeax_stationary_read_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION CONNECTION LIMIT 4;
GRANT USAGE ON SCHEMA timeax_api TO timeax_stationary_read_login;
GRANT EXECUTE ON FUNCTION timeax_api.stationary_active_envelope(text) TO timeax_stationary_read_login;
ALTER FUNCTION timeax_api.stationary_active_envelope(text) OWNER TO timeax_stationary_registry_owner;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_stationary_registry_owner;
REVOKE timeax_stationary_registry_owner FROM postgres;
COMMIT;
