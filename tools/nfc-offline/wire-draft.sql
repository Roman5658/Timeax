-- DRAFT ONLY. Requires reviewed production migration transaction, actual
-- scoped role/RLS grants, epoch lifecycle, review decisions/status and test.
-- The online hook is intentionally narrow. Current live fingerprints read
-- 2026-12-24; stop on drift; never overwrite another deployment's changes.
DO $nfc_patch$
DECLARE f regprocedure:='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 a constant text:=$old$  IF v_counter<=card.last_counter THEN RETURN NULL; END IF;
  UPDATE timeax_core.nfc_calendar_cards c SET last_counter=v_counter WHERE c.id=card.id;$old$;
 b constant text:=$new$  IF (SELECT p.action='start' OR running.id IS NOT NULL FROM timeax_core.nfc_offline_pending p
    WHERE p.card_id=card.id AND p.generation=card.verified_at AND p.membership_id=member_id AND p.state='pending_review'
    ORDER BY p.observed_at DESC,p.id DESC LIMIT 1) THEN RETURN jsonb_build_object('state','offline-review-required'); END IF;
  IF v_counter<=card.last_counter THEN RETURN NULL; END IF;
  IF NOT timeax_core.nfc_offline_consume_online_counter(card.id,v_counter,member_id,actor_id,next_action,v_digest) THEN RETURN NULL; END IF;
  UPDATE timeax_core.nfc_calendar_cards c SET last_counter=v_counter WHERE c.id=card.id;$new$;
 a2 constant text:=$a2$  offer.expected_open IS DISTINCT FROM running.id THEN RETURN NULL; END IF;$a2$;
 b2 constant text:=$b2$  offer.expected_open IS DISTINCT FROM running.id THEN RETURN NULL; END IF;
 IF NOT timeax_core.nfc_offline_online_can_record(card.id,member_id,actor_id,v_digest) THEN RETURN NULL;END IF;$b2$;
 a3 constant text:=$a3$   VALUES(member_id,card.id,at_time,offer.observed_at);
  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','started');$a3$;
 b3 constant text:=$b3$   VALUES(member_id,card.id,at_time,offer.observed_at) RETURNING id INTO shift_id;
  PERFORM timeax_core.nfc_offline_online_committed(card.id,member_id,actor_id,v_digest,shift_id);
  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','started');$b3$;
 a4 constant text:=$a4$  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);$a4$;
 b4 constant text:=$b4$  PERFORM timeax_core.nfc_offline_online_committed(card.id,member_id,actor_id,v_digest,shift_id);
  DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
  RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);$b4$;
 a5 constant text:=$a5$ DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
 RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);$a5$;
 b5 constant text:=$b5$ PERFORM timeax_core.nfc_offline_online_committed(card.id,member_id,actor_id,v_digest,shift_id);
 DELETE FROM timeax_core.nfc_calendar_offers o WHERE o.digest=v_digest;
 RETURN jsonb_build_object('state','ended','canonicalShiftId',shift_id);$b5$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'timeax_nfc_calendar_owner' OR
    encode(sha256(convert_to(d,'UTF8')),'hex')<>'81f2a81d7a6f3e44542489350c419c5f92e2409891c4ce9a94666c56498005c6' OR
    cardinality(string_to_array(d,a))<>2 OR cardinality(string_to_array(d,a2))<>2 OR cardinality(string_to_array(d,a3))<>2 OR cardinality(string_to_array(d,a4))<>2 OR cardinality(string_to_array(d,a5))<>2 THEN RAISE EXCEPTION 'Unexpected reviewed online NFC predecessor'; END IF;
 EXECUTE replace(replace(replace(replace(replace(d,a,b),a2,b2),a3,b3),a4,b4),a5,b5);
END $nfc_patch$;
DO $bridge_patch$
DECLARE f regprocedure:='timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 a constant text:=$old$ CASE kind
  WHEN 'missing-end' THEN$old$;
 b constant text:=$new$ CASE kind
  WHEN 'offline' THEN
   IF org IS NOT NULL OR site IS NOT NULL OR command IS NULL OR command NOT IN ('prepare','submit','status') THEN RETURN NULL; END IF;
   IF command='status' THEN RETURN timeax_api.nfc_offline_status(issuer,subject,digest,payload);END IF;
   RETURN timeax_api.nfc_offline_ingress(issuer,subject,digest,command,payload);
  WHEN 'offline-review' THEN
   IF org IS NULL OR site IS NOT NULL OR command IS NULL OR command NOT IN ('list','approve','reject') THEN RETURN NULL; END IF;
   IF command='list' THEN RETURN timeax_api.nfc_offline_review_list(issuer,subject,digest,org,payload);END IF;
   RETURN timeax_api.nfc_offline_decide(issuer,subject,digest,org,command,payload);
  WHEN 'missing-end' THEN$new$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'timeax_nfc_bridge_owner' OR
    encode(sha256(convert_to(d,'UTF8')),'hex')<>'13e1acff6d53de2dc59aa8d7f36964bb54fceea972c916b160819cf73f70014e' OR
    cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unexpected reviewed NFC bridge predecessor'; END IF;
 EXECUTE replace(d,a,b);
END $bridge_patch$;
-- Do NOT initialize epochs until BOTH hooks are verified in the final
-- transaction and the reviewer path is ready. New/retired cards need a
-- generation lifecycle policy. The existing pinned bridge hash will change;
-- compatibility/deploy sequence must keep the original NFC route usable.
