-- A real edit creates a fresh, private notification without reviving the old entry.
-- Deploy the code accepting both exact Team RPC fingerprints before applying.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='45s';
DO $schedule$
DECLARE
 target constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior_admin boolean; prior_inherit boolean; prior_set boolean;
 post_admin boolean; post_inherit boolean; post_set boolean;
 borrowed boolean:=false;
 patch record;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_team_owner'
  OR pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid='timeax_team.entries'::regclass))<>'timeax_team_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'902a87b644ea3c0a9819a32efc92e0029fb39834a70e489a993f0289374622b4'
  OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='timeax_team.entries'::regclass
    AND conname='entries_kind_check' AND convalidated
    AND pg_get_constraintdef(oid)=$check$CHECK ((kind = ANY (ARRAY['message'::text, 'absence'::text, 'schedule'::text])))$check$)
 THEN RAISE EXCEPTION 'Unexpected schedule edit notification base';END IF;
 FOR patch IN SELECT * FROM (VALUES
 ($old0$UPDATE timeax_team.entries SET payload=op_body.payload,revision=revision+1,updated_at=clock_timestamp() WHERE id=entry.id RETURNING * INTO entry;$old0$,$new0$UPDATE timeax_team.entries SET payload=op_body.payload,revision=revision+1,updated_at=clock_timestamp() WHERE id=entry.id RETURNING * INTO entry;
    -- Match visible Warsaw schedule details, not the batch ID or transport metadata.
    IF entry.kind='schedule' AND ROW(before_value#>>'{payload,localDate}',before_value#>>'{payload,startTime}',before_value#>>'{payload,endTime}')
         IS DISTINCT FROM ROW(entry.payload->>'localDate',entry.payload->>'startTime',entry.payload->>'endTime') THEN
     INSERT INTO timeax_team.entries(sender,kind,site_id,payload)
      VALUES(m.id,'schedule-change',site,jsonb_build_object('localDate',entry.payload->>'localDate',
       'startTime',entry.payload->>'startTime','endTime',entry.payload->>'endTime')) RETURNING id INTO tid;
     -- Targets still come only from the existing plan after current scope checks.
     INSERT INTO timeax_team.deliveries(entry_id,recipient) SELECT tid,r FROM unnest(targets) r;
    END IF;$new0$),
 ($old1$UPDATE timeax_team.deliveries SET read_at=NULL WHERE entry_id=entry.id;$old1$,$new1$IF p_action<>'update-plan' OR entry.kind<>'schedule' THEN
   UPDATE timeax_team.deliveries SET read_at=NULL WHERE entry_id=entry.id;
  END IF;$new1$),
 ($old2$WHERE (e.sender=m.id AND (m.role<>'team_leader' OR EXISTS(SELECT 1 FROM timeax_team.deliveries active_peer$old2$,$new2$WHERE (e.sender=m.id AND e.kind<>'schedule-change' AND (m.role<>'team_leader' OR EXISTS(SELECT 1 FROM timeax_team.deliveries active_peer$new2$)
 ) p(old_sql,new_sql) LOOP
  IF cardinality(string_to_array(def,patch.old_sql))<>2 THEN RAISE EXCEPTION 'Unexpected schedule edit notification anchor';END IF;
  def:=replace(def,patch.old_sql,patch.new_sql);
 END LOOP;
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'665e6ec0ad69446b1eec716d056cb3ac578bc161b71632076e8134ec55439de0'
 THEN RAISE EXCEPTION 'Unexpected schedule edit notification replacement';END IF;
 SELECT admin_option,inherit_option,set_option INTO prior_admin,prior_inherit,prior_set FROM pg_auth_members
  WHERE roleid='timeax_team_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole;
 IF NOT pg_has_role(current_user,'timeax_team_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_team_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 -- The old validated set is a subset of the new one. Avoid scanning historical rows.
 ALTER TABLE timeax_team.entries DROP CONSTRAINT entries_kind_check;
 ALTER TABLE timeax_team.entries ADD CONSTRAINT entries_kind_check
  CHECK(kind IN ('message','absence','schedule','schedule-change')) NOT VALID;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'665e6ec0ad69446b1eec716d056cb3ac578bc161b71632076e8134ec55439de0'
 THEN RAISE EXCEPTION 'Persisted schedule edit notification definition differs';END IF;
 IF borrowed AND prior_admin IS NULL THEN
  EXECUTE 'REVOKE timeax_team_owner FROM postgres GRANTED BY postgres';
 ELSIF borrowed THEN
  EXECUTE format('GRANT timeax_team_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior_admin::text,prior_inherit::text,prior_set::text);
 END IF;
 IF borrowed THEN
  SELECT admin_option,inherit_option,set_option INTO post_admin,post_inherit,post_set FROM pg_auth_members
   WHERE roleid='timeax_team_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole;
  IF (prior_admin,prior_inherit,prior_set) IS DISTINCT FROM (post_admin,post_inherit,post_set)
  THEN RAISE EXCEPTION 'Team permissions changed'; END IF;
 END IF;
END $schedule$;
COMMIT;
