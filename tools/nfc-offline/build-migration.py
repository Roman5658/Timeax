"""Generate the reviewed additive SQL from the local candidate files."""
from pathlib import Path
D=Path(__file__).parent
p=D.parents[1]/'server/operator/nfc-offline-v1.sql'
start="""-- NFC-only additive deployment. Compatibility release accepting the exact old and new bridge hashes must be live first.
-- This transaction does not activate offline epochs, change hours, change card keys, or change billing.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='60s';
DO $precheck$ BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'Unexpected migration role/version';END IF;
 IF to_regclass('timeax_core.nfc_offline_epochs') IS NOT NULL OR to_regprocedure('timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb)') IS NOT NULL THEN RAISE EXCEPTION 'Offline schema already exists; stop';END IF;
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'81f2a81d7a6f3e44542489350c419c5f92e2409891c4ce9a94666c56498005c6' OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'13e1acff6d53de2dc59aa8d7f36964bb54fceea972c916b160819cf73f70014e' THEN RAISE EXCEPTION 'Unexpected NFC predecessor';END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('timeax_nfc_calendar_owner','timeax_nfc_bridge_owner') AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication)) OR (SELECT count(*) FROM pg_roles WHERE rolname IN ('timeax_nfc_calendar_owner','timeax_nfc_bridge_owner'))<>2 THEN RAISE EXCEPTION 'Unexpected NFC owner role';END IF;
 IF (SELECT count(*) FROM pg_auth_members m WHERE m.roleid IN ('timeax_nfc_calendar_owner'::regrole,'timeax_nfc_bridge_owner'::regrole) AND m.member='postgres'::regrole)<>2 OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid IN ('timeax_nfc_calendar_owner'::regrole,'timeax_nfc_bridge_owner'::regrole) AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)<>2 OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') OR has_schema_privilege('timeax_nfc_bridge_owner','timeax_api','CREATE') THEN RAISE EXCEPTION 'Unexpected existing owner lease; stop';END IF;
END $precheck$;
GRANT timeax_nfc_calendar_owner,timeax_nfc_bridge_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner,timeax_nfc_bridge_owner;
"""
acl=(D/'acl-draft.sql').read_text();target='REVOKE ALL ON FUNCTION timeax_api.nfc_offline_ingress';acl=acl.replace(target,'SET LOCAL ROLE timeax_nfc_calendar_owner;\n'+target,1)+'\nRESET ROLE;\n'
wire=(D/'wire-draft.sql').read_text().replace('DO $nfc_patch$','SET LOCAL ROLE timeax_nfc_calendar_owner;\nDO $nfc_patch$',1).replace('DO $bridge_patch$','RESET ROLE;\nSET LOCAL ROLE timeax_nfc_bridge_owner;\nDO $bridge_patch$',1)+'\nRESET ROLE;\n'
end="""
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner,timeax_nfc_bridge_owner;
REVOKE timeax_nfc_calendar_owner,timeax_nfc_bridge_owner FROM postgres GRANTED BY postgres;
DO $postcheck$ BEGIN
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'78d346f7c079592925c38fd5b03ce10af7ee19f6493b867f79c8b5b87616e842' OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'5202c5692b9fed03e5ab4942feab836811d4eec7cfde118d7c3b96530d7da824' THEN RAISE EXCEPTION 'Unexpected new NFC fingerprint';END IF;
 IF (SELECT count(*) FROM pg_auth_members m WHERE m.roleid IN ('timeax_nfc_calendar_owner'::regrole,'timeax_nfc_bridge_owner'::regrole) AND m.member='postgres'::regrole)<>2 OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid IN ('timeax_nfc_calendar_owner'::regrole,'timeax_nfc_bridge_owner'::regrole) AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)<>2 OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') OR has_schema_privilege('timeax_nfc_bridge_owner','timeax_api','CREATE') THEN RAISE EXCEPTION 'Temporary lease not restored';END IF;
 IF has_function_privilege('timeax_timecards_login','timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb)','EXECUTE') OR has_function_privilege('anon','timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb)','EXECUTE') OR EXISTS(SELECT 1 FROM timeax_core.nfc_offline_control WHERE enabled) THEN RAISE EXCEPTION 'Unexpected offline authority/activation';END IF;
END $postcheck$;
COMMIT;
"""
p.write_text(start+'\n'.join((D/name).read_text() for name in ['ledger-draft.sql','ingress-draft.sql','decide-draft.sql','read-draft.sql'])+'\n'+acl+'\n'+wire+end)
print(p)
