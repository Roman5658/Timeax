-- Apply only after the expiry migration and scheduler verification.
-- Enable Supabase Cron separately if pg_cron is not installed.
BEGIN;
DO $job$
BEGIN
 IF current_user<>'postgres'
  OR NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron')
  OR to_regprocedure('timeax_core.nfc_archive_expired_open(uuid,integer)') IS NULL
 THEN RAISE EXCEPTION 'NFC expiry or scheduler is unavailable'; END IF;
 EXECUTE 'SELECT cron.schedule($1,$2,$3)' USING 'timeax-nfc-missing-end','* * * * *',
   'SELECT timeax_core.nfc_archive_expired_open(NULL,200)';
END
$job$;
COMMIT;
