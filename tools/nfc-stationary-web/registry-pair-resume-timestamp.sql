-- Resume already validates the original agency administrator, site and browser.
-- Its expiry query also reads the envelope creation timestamp. Grant only that field.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $pre$
BEGIN
 IF current_user<>'postgres'
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'f31895b321f7fe7e2a94dd125aa8564bdd812cd0160567b503640ea284bf2d40'
 THEN RAISE EXCEPTION 'Unexpected stationary pairing definition';END IF;
END $pre$;
GRANT SELECT (created_at) ON timeax_core.nfc_stationary_key_envelopes TO timeax_stationary_registry_owner;
COMMIT;
