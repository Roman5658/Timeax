-- Run after direct-calendar.sql and before provisioning a single card.
-- No existing application identities are altered. No card is registered here.
-- Separate login remains NOLOGIN until independent password is provisioned.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
CREATE ROLE timeax_nfc_calendar_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
CREATE ROLE timeax_nfc_calendar_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION CONNECTION LIMIT 4;
GRANT USAGE ON SCHEMA timeax_core TO timeax_nfc_calendar_owner;
GRANT USAGE ON SCHEMA timeax_api TO timeax_nfc_calendar_login;
-- FOR SHARE requires at least one updatable column; these ACLs do not
-- authorize updates: FOR UPDATE/SHARE needs USING, with writes blocked by WITH CHECK.
GRANT SELECT (id,issuer,subject,active) ON timeax_core.identities TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.identities FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT UPDATE (id) ON timeax_core.identities TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.identities FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.identities AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (issuer,active) ON timeax_core.identity_issuers TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.identity_issuers FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT UPDATE (issuer) ON timeax_core.identity_issuers TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.identity_issuers FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.identity_issuers AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (token_digest,subject,expires_at) ON timeax_core.web_sessions TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.web_sessions FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT UPDATE (token_digest) ON timeax_core.web_sessions TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.web_sessions FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.web_sessions AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (user_id,document_version,document_sha256) ON timeax_core.worker_terms_receipts TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.worker_terms_receipts FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT UPDATE (user_id) ON timeax_core.worker_terms_receipts TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.worker_terms_receipts FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.worker_terms_receipts AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (id,organization_id,identity_id,role,state) ON timeax_core.memberships TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.memberships FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT UPDATE (id) ON timeax_core.memberships TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.memberships FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.memberships AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (id,kind,state) ON timeax_core.organizations TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.organizations FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT UPDATE (id) ON timeax_core.organizations TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.organizations FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.organizations AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (id,owner_organization_id,active) ON timeax_core.worksites TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.worksites FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT UPDATE (id) ON timeax_core.worksites TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.worksites FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.worksites AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (organization_id,worksite_id,membership_id,state,valid_from,valid_until) ON timeax_core.worksite_membership_grants TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.worksite_membership_grants FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT UPDATE (membership_id) ON timeax_core.worksite_membership_grants TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.worksite_membership_grants FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.worksite_membership_grants AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (id,worksite_id,organization_id,date_from,date_to) ON timeax_core.internal_timecards TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.internal_timecards FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT SELECT (membership_id,start_at,end_at) ON timeax_core.factory_timecard_shifts TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.factory_timecard_shifts FOR SELECT TO timeax_nfc_calendar_owner USING (true);
GRANT SELECT (worker_id,agency_id,state,input) ON timeax_core.earlier_shift_requests TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.earlier_shift_requests FOR SELECT TO timeax_nfc_calendar_owner USING (true);

GRANT SELECT (organization_id,worksite_id,planned_time_mode), UPDATE(worksite_id) ON timeax_core.agency_worksite_preferences TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_read ON timeax_core.agency_worksite_preferences FOR SELECT TO timeax_nfc_calendar_owner USING (true);
CREATE POLICY nfc_calendar_lock ON timeax_core.agency_worksite_preferences FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.agency_worksite_preferences AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (id,membership_id,start_at,end_at,cancelled_at) ON timeax_core.timecard_shifts TO timeax_nfc_calendar_owner;
GRANT INSERT (organization_id,worksite_id,membership_id,local_date,start_at,end_at,data) ON timeax_core.timecard_shifts TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_shift_read ON timeax_core.timecard_shifts FOR SELECT TO timeax_nfc_calendar_owner USING (true);
CREATE POLICY nfc_calendar_shift_insert ON timeax_core.timecard_shifts FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK (cancelled_at IS NULL AND revision=1);
GRANT INSERT (shift_id,revision,actor_identity,operation_id,input,data,reason) ON timeax_core.timecard_revisions TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_revision_insert ON timeax_core.timecard_revisions FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK (revision=1 AND input->>'source'='nfc-stationary-web');

GRANT SELECT, UPDATE(last_counter) ON timeax_core.nfc_calendar_cards TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_enabled_card_read ON timeax_core.nfc_calendar_cards FOR SELECT TO timeax_nfc_calendar_owner USING (active AND direct_calendar);
CREATE POLICY nfc_calendar_enabled_card_counter ON timeax_core.nfc_calendar_cards FOR UPDATE TO timeax_nfc_calendar_owner USING (active AND direct_calendar) WITH CHECK (active AND direct_calendar);
GRANT SELECT, INSERT, DELETE, UPDATE(id) ON timeax_core.nfc_calendar_open TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.nfc_calendar_open FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.nfc_calendar_open AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT, INSERT, DELETE, UPDATE(digest) ON timeax_core.nfc_calendar_offers TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_calendar_lock ON timeax_core.nfc_calendar_offers FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_no_update ON timeax_core.nfc_calendar_offers AS RESTRICTIVE FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
CREATE POLICY nfc_calendar_open_read ON timeax_core.nfc_calendar_open FOR SELECT TO timeax_nfc_calendar_owner USING (true);
CREATE POLICY nfc_calendar_open_insert ON timeax_core.nfc_calendar_open FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK (true);
CREATE POLICY nfc_calendar_open_delete ON timeax_core.nfc_calendar_open FOR DELETE TO timeax_nfc_calendar_owner USING (true);
CREATE POLICY nfc_calendar_offer_read ON timeax_core.nfc_calendar_offers FOR SELECT TO timeax_nfc_calendar_owner USING (true);
CREATE POLICY nfc_calendar_offer_insert ON timeax_core.nfc_calendar_offers FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK (true);
CREATE POLICY nfc_calendar_offer_delete ON timeax_core.nfc_calendar_offers FOR DELETE TO timeax_nfc_calendar_owner USING (true);

-- PostgreSQL requires the executor to be able to assume the new owner and
-- for the owner to have CREATE in the target schema during the transfer only.
GRANT timeax_nfc_calendar_owner TO postgres;
GRANT USAGE, CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner;
GRANT EXECUTE ON FUNCTION timeax_api.nfc_calendar(text,uuid,text,text,jsonb) TO timeax_nfc_calendar_login;
ALTER FUNCTION timeax_api.nfc_calendar(text,uuid,text,text,jsonb) OWNER TO timeax_nfc_calendar_owner;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner;
REVOKE timeax_nfc_calendar_owner FROM postgres;
COMMIT;
