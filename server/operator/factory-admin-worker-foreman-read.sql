-- Add the active foreman to each existing approved assignment, for the receiving production's admin only.
BEGIN;
DO $migration$
DECLARE
 fn constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 owner_name constant text:='timeax_factory_timecards_owner';
 old_part constant text:=$old$'nfc',timeax_core.connected_nfc_is_enabled(g.worksite_id,m.organization_id)))$old$;
 new_part constant text:=$new$'nfc',timeax_core.connected_nfc_is_enabled(g.worksite_id,m.organization_id)) || CASE WHEN mem.role='factory_admin' THEN jsonb_build_object('leaderId',timeax_core.leader_team_for_worker(m.id,g.worksite_id)) ELSE '{}'::jsonb END)$new$;
 base constant text:='0054f9f14a33ae81a57eabb4099f20f59e9cdd6430e90f554fa0c21448189e20';
 target constant text:='ab71e94e81b21d3f78f514af95185bc070363c761d233c3cb72de35e52fc39bf';
 ddl text:=pg_get_functiondef(fn);
 live_pin text:=encode(sha256(convert_to(ddl,'UTF8')),'hex');
 prior record;
 leased boolean:=NOT pg_has_role(current_user,owner_name,'USAGE');
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>owner_name
 OR NOT has_function_privilege(owner_name,'timeax_core.leader_team_for_worker(uuid,uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'Unexpected factory timecards owner or privileges';
 END IF;
 IF live_pin=target THEN RETURN; END IF;
 IF live_pin<>base OR cardinality(string_to_array(ddl,old_part))<>2
 OR encode(sha256(convert_to(replace(ddl,old_part,new_part),'UTF8')),'hex')<>target THEN
  RAISE EXCEPTION 'Unexpected factory timecards definition; roster not changed';
 END IF;
 IF leased THEN
  SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM pg_auth_members m
   WHERE m.roleid=owner_name::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
  GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres;
 END IF;
 EXECUTE replace(ddl,old_part,new_part);
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>target THEN
  RAISE EXCEPTION 'Unexpected roster projection';
 END IF;
 IF leased THEN
  IF prior.admin_option IS NULL THEN
   REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres;
  ELSE
   EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
  END IF;
 END IF;
END
$migration$;
COMMIT;
