-- Allow workers to submit today or tomorrow's manual shift before it starts.
-- Future-end rows remain provisional; review and payroll guards are unchanged.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='40s';
DO $migration$
DECLARE
 target constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 old_guard constant text:='OR starts>clock_timestamp() OR ends-starts';
 new_guard constant text:=$guard$OR (starts>clock_timestamp() AND (mem.role<>'worker' OR day>(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date+1)) OR ends-starts$guard$;
 prior record;
 borrowed boolean:=false;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_timecards_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235'
  OR length(def)-length(replace(def,old_guard,''))<>length(old_guard)
  THEN RAISE EXCEPTION 'Unexpected factory timecards procedure; re-review before installing';END IF;
 def:=replace(def,old_guard,new_guard);
 IF length(def)-length(replace(def,$anchor$   data_json=data_json-'provisional';$anchor$,''))<>length($anchor$   data_json=data_json-'provisional';$anchor$)
  THEN RAISE EXCEPTION 'Unexpected factory entry annotation anchor';END IF;
 def:=replace(def,$anchor$   data_json=data_json-'provisional';$anchor$,$annotation$   data_json=data_json-'provisional'-'entryTiming';
   IF p_action='create' AND mem.role='worker' THEN
    IF day<(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date THEN data_json=data_json||jsonb_build_object('entryTiming','backdated');
    ELSIF day>(clock_timestamp() AT TIME ZONE 'Europe/Warsaw')::date THEN data_json=data_json||jsonb_build_object('entryTiming','advance');END IF;
   ELSIF p_action='correct' AND entry.data->>'entryTiming' IN ('backdated','advance')
    THEN data_json=data_json||jsonb_build_object('entryTiming',entry.data->>'entryTiming');END IF;$annotation$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63'
  THEN RAISE EXCEPTION 'Unexpected new factory timecards fingerprint %',encode(sha256(convert_to(def,'UTF8')),'hex');END IF;
 SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_timecards_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_timecards_owner','USAGE') THEN
   EXECUTE 'GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
   borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63'
  THEN RAISE EXCEPTION 'Unexpected persisted factory timecards fingerprint';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $migration$;
COMMIT;
