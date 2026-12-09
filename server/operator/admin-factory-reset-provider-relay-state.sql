-- Recognize the provider-owned relay state deleted by the already scoped
-- auth.flow_state cleanup. No account or company rows are changed here.
BEGIN;
DO $patch$
DECLARE fn constant regprocedure:='timeax_core.admin_test_factory_reset(uuid,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 old_guard constant text:=$old$        SELECT 1 FROM (VALUES
    ('timeax_core.admin_test_agency_resets'$old$;
 new_guard constant text:=$new$        SELECT 1 FROM (VALUES
    ('auth.saml_relay_states','FOREIGN KEY (flow_state_id) REFERENCES auth.flow_state(id) ON DELETE CASCADE'),
    ('timeax_core.admin_test_agency_resets'$new$;
BEGIN
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'f1273cf0457b9e1ed09ccb54d638c522c5e3000c3c899651eca3ffd0a5fefbc4'
   OR (SELECT proowner FROM pg_proc WHERE oid=fn)<>'postgres'::regrole
   OR (length(def)-length(replace(def,old_guard,'')))<>length(old_guard)
 THEN RAISE EXCEPTION 'Unexpected factory reset definition'; END IF;
 EXECUTE replace(def,old_guard,new_guard);
END $patch$;
COMMIT;
