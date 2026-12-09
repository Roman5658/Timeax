-- Approved agency placements must be visible to the admin of the receiving site.
-- Read projection only; keep existing worker, leader and write policy unchanged.
BEGIN;
DO $migration$
DECLARE
 fn constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 ddl text:=pg_get_functiondef(fn);
 role_owner constant text:='timeax_factory_timecards_owner';
 actor_name constant text:=current_user;
 had_usage boolean:=pg_has_role(current_user,role_owner,'USAGE');
 had_set boolean:=pg_has_role(current_user,role_owner,'SET');
 old_roles constant text:=$old$'assignments',CASE WHEN mem.role IN ('team_leader','worker') THEN$old$;
 new_roles constant text:=$new$'assignments',CASE WHEN mem.role IN ('team_leader','worker','factory_admin') THEN$new$;
 old_filter constant text:=$old$AND (mem.role='team_leader' OR m.id=mem.id))$old$;
 new_filter constant text:=$new$AND (mem.role='team_leader' OR mem.role='worker' AND m.id=mem.id OR mem.role='factory_admin' AND EXISTS(
     SELECT 1 FROM timeax_core.factory_worker_placements approved
     JOIN timeax_core.worksites own ON own.id=approved.worksite_id
     WHERE own.owner_organization_id=org AND own.active
       AND approved.worksite_id=g.worksite_id AND approved.membership_id=m.id
       AND approved.agency_id=m.organization_id AND approved.state='approved'
       AND approved.starts_at<=statement_timestamp()
   )))$new$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>role_owner
 OR encode(sha256(convert_to(ddl,'UTF8')),'hex')<>'cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b'
 OR cardinality(string_to_array(ddl,old_roles))<>2
 OR cardinality(string_to_array(ddl,old_filter))<>2 THEN
   RAISE EXCEPTION 'Unexpected factory timecards definition; assignments not changed';
 END IF;
 IF NOT had_usage THEN EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE',role_owner,actor_name); END IF;
 EXECUTE replace(replace(ddl,old_roles,new_roles),old_filter,new_filter);
 IF NOT had_usage THEN
   EXECUTE format('GRANT %I TO %I WITH INHERIT FALSE, SET %s',role_owner,actor_name,CASE WHEN had_set THEN 'TRUE' ELSE 'FALSE' END);
 END IF;
END
$migration$;
COMMIT;