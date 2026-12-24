-- NFC-only rollout: allow seven days of signed capture and up to fourteen
-- days for delivery. HTTP verifies each signed ticket's actual expiry.
BEGIN;
SET LOCAL lock_timeout='2s';SET LOCAL statement_timeout='60s';
DO $check$ BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid='timeax_nfc_calendar_owner'::regrole AND m.member='postgres'::regrole)<>1 OR NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid='timeax_nfc_calendar_owner'::regrole AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option) OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') THEN RAISE EXCEPTION 'Unexpected owner grant';END IF;
END $check$;
DO $ledger$
DECLARE f regprocedure:='timeax_core.nfc_offline_enqueue_verified(uuid,uuid,integer,uuid,uuid,uuid,uuid,text,text,timestamptz,timestamptz)'::regprocedure;d text:=pg_get_functiondef(f);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'postgres' OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'9513111b62f7ff25cb26972b6c67f5dc52dcc29aacf89b654291d114ed2bed55' OR cardinality(string_to_array(d,'p_issued+interval ''3 days'''))<>2 OR cardinality(string_to_array(d,'p_observed<t-interval ''7 days'''))<>2 THEN RAISE EXCEPTION 'Unexpected offline ledger predecessor';END IF;
 EXECUTE replace(replace(d,'p_issued+interval ''3 days''','p_issued+interval ''7 days'''),'p_observed<t-interval ''7 days''','p_observed<t-interval ''14 days''');
END $ledger$;
GRANT timeax_nfc_calendar_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner;
SET LOCAL ROLE timeax_nfc_calendar_owner;
DO $ingress$
DECLARE f regprocedure:='timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb)'::regprocedure;d text:=pg_get_functiondef(f);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'timeax_nfc_calendar_owner' OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'517f227c1b11ac2f75a68d93c631015b1f84bc9014f857c36ce81a9c7d60a50b' OR cardinality(string_to_array(d,'observed<at_time-interval ''7 days'''))<>2 THEN RAISE EXCEPTION 'Unexpected offline ingress predecessor';END IF;
 EXECUTE replace(d,'observed<at_time-interval ''7 days''','observed<at_time-interval ''14 days''');
END $ingress$;
RESET ROLE;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner;
REVOKE timeax_nfc_calendar_owner FROM postgres GRANTED BY postgres;
DO $check$ BEGIN
 IF (SELECT count(*) FROM pg_auth_members m WHERE m.roleid='timeax_nfc_calendar_owner'::regrole AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)<>1 OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') OR has_function_privilege('authenticated','timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb)','EXECUTE') OR has_function_privilege('timeax_timecards_login','timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected post-migration grant';END IF;
END $check$;
COMMIT;
