-- Run only after compatibility application + nfc-offline-v1.sql verified.
-- No data edits to existing cards, hours, pay, or employees. Atomic baseline.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $activate$ DECLARE picked record;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'78d346f7c079592925c38fd5b03ce10af7ee19f6493b867f79c8b5b87616e842' OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'5202c5692b9fed03e5ab4942feab836811d4eec7cfde118d7c3b96530d7da824' THEN RAISE EXCEPTION 'Unexpected offline activation predecessor';END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.nfc_offline_control WHERE enabled) OR EXISTS(SELECT 1 FROM timeax_core.nfc_offline_pending) OR EXISTS(SELECT 1 FROM timeax_core.nfc_offline_epochs) THEN RAISE EXCEPTION 'Offline activation already attempted; inspect';END IF;
 UPDATE timeax_core.nfc_offline_control SET enabled=true WHERE singleton AND NOT enabled;
 IF NOT FOUND THEN RAISE EXCEPTION 'Offline activation control missing';END IF;
 FOR picked IN SELECT id FROM timeax_core.nfc_calendar_cards WHERE active AND direct_calendar AND verified_at IS NOT NULL ORDER BY id FOR UPDATE LOOP
  IF NOT timeax_core.nfc_offline_enable_epoch(picked.id) THEN RAISE EXCEPTION 'Unable to enable current card';END IF;
 END LOOP;
END $activate$;
COMMIT;
