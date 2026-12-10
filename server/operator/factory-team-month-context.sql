-- Only the new verified factory-team HTTP projection may request this narrowed context.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='20s';
DO $team_month$
DECLARE fn constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(fn); owner_name constant text:='timeax_factory_timecards_owner';
 old_text constant text:=$a$IF NOT (mem.role='agency_admin' AND mem.organization_kind='agency' OR mem.role='team_leader' AND mem.organization_kind='factory')
    THEN RAISE EXCEPTION 'Monthly report unavailable'$a$;
 new_text constant text:=$b$IF NOT (mem.role='agency_admin' AND mem.organization_kind='agency' OR mem.role IN ('team_leader','factory_admin') AND mem.organization_kind='factory')
    THEN RAISE EXCEPTION 'Monthly report unavailable'$b$;
 prior record;
BEGIN
 IF current_user<>'postgres' OR (SELECT proowner FROM pg_proc WHERE oid=fn)<>owner_name::regrole
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'ab71e94e81b21d3f78f514af95185bc070363c761d233c3cb72de35e52fc39bf'
  OR length(d)-length(replace(d,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Factory team month baseline changed'; END IF;
 SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
  ON m.roleid=owner_name::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
 GRANT timeax_factory_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres;
 EXECUTE replace(d,old_text,new_text);
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'977ff5cea712fc6dfa9cf5d0a74e4a7ffddc86bd8370a3ffd4b359f5823cf225'
  THEN RAISE EXCEPTION 'Unexpected factory team month fingerprint';END IF;
 IF prior.admin_option IS NULL THEN
  REVOKE timeax_factory_timecards_owner FROM postgres GRANTED BY postgres;
 ELSE
  EXECUTE format('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $team_month$;
COMMIT;
