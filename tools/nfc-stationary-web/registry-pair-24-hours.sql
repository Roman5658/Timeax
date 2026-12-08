BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF (SELECT with_check FROM pg_catalog.pg_policies
     WHERE schemaname='timeax_core' AND tablename='nfc_stationary_enrollment'
       AND policyname='stationary_registry_insert')
 IS DISTINCT FROM '((expires_at > clock_timestamp()) AND (expires_at <= (clock_timestamp() + ''01:00:00''::interval)) AND (consumed_at IS NULL))'
 THEN RAISE EXCEPTION 'Unexpected stationary pairing policy'; END IF;
END
$guard$;
ALTER POLICY stationary_registry_insert ON timeax_core.nfc_stationary_enrollment
 WITH CHECK (expires_at>clock_timestamp() AND expires_at<=clock_timestamp()+interval '24 hours' AND consumed_at IS NULL);
GRANT timeax_stationary_registry_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_stationary_registry_owner;
SET LOCAL ROLE timeax_stationary_registry_owner;
DO $change$
DECLARE def text:=pg_catalog.pg_get_functiondef('timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure);
 former text:=$old$cut:=clock_timestamp()+interval '60 minutes';$old$;
BEGIN
 IF pg_catalog.length(def)-pg_catalog.length(pg_catalog.replace(def,former,''))<>pg_catalog.length(former)
 THEN RAISE EXCEPTION 'Unexpected stationary pairing definition'; END IF;
 EXECUTE pg_catalog.replace(pg_catalog.replace(def,former,$new$cut:=clock_timestamp()+interval '24 hours';$new$),
   'Recover only a verified-session draft minted under the new one-hour setup.',
   'Recover only a verified-session draft minted after the original ten-minute setup.');
END
$change$;
RESET ROLE;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_stationary_registry_owner;
REVOKE timeax_stationary_registry_owner FROM postgres GRANTED BY postgres;
COMMIT;
