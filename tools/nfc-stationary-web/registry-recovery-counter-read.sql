-- The private recovery function compares the signed tap against this counter.
-- The owner is NOLOGIN. The managed NFC login receives no table privilege.
BEGIN;
DO $guard$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='timeax_stationary_registry_owner' AND NOT rolcanlogin AND NOT rolbypassrls)
    OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex') <> '8d0f339d070077d588a45df2c855d401af61e2bd052fc263100e138e32c37300'
 THEN RAISE EXCEPTION 'Unexpected private NFC recovery permission context'; END IF;
END $guard$;
GRANT SELECT(last_counter) ON timeax_core.nfc_calendar_cards TO timeax_stationary_registry_owner;
COMMIT;