-- Group only schedules saved through the same scoped operation. Existing rows are not rewritten.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='45s';
DO $schedule$
DECLARE
 target constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_team_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'4be7389f767d3f50e1ccc362461f25d3b4d142fe90041212408c66cef3908f32'
 THEN RAISE EXCEPTION 'Unreviewed scheduling base';END IF;
 IF length(def)-length(replace(def,$a0$DECLARE v_actor uuid; m timeax_core.memberships; target timeax_core.memberships; entry timeax_team.entries; reply_entry timeax_team.entries;$a0$,''))<>length($a0$DECLARE v_actor uuid; m timeax_core.memberships; target timeax_core.memberships; entry timeax_team.entries; reply_entry timeax_team.entries;$a0$) THEN RAISE EXCEPTION 'Unexpected scheduling anchor 0';END IF;
 def:=replace(def,$a0$DECLARE v_actor uuid; m timeax_core.memberships; target timeax_core.memberships; entry timeax_team.entries; reply_entry timeax_team.entries;$a0$,$b0$<<op_body>>
DECLARE v_actor uuid; m timeax_core.memberships; target timeax_core.memberships; entry timeax_team.entries; reply_entry timeax_team.entries;$b0$);
 IF length(def)-length(replace(def,$a1$'startTime',p.payload->>'startTime','endTime',p.payload->>'endTime',$a1$,''))<>length($a1$'startTime',p.payload->>'startTime','endTime',p.payload->>'endTime',$a1$) THEN RAISE EXCEPTION 'Unexpected scheduling anchor 1';END IF;
 def:=replace(def,$a1$'startTime',p.payload->>'startTime','endTime',p.payload->>'endTime',$a1$,$b1$'startTime',p.payload->>'startTime','endTime',p.payload->>'endTime','planBatchId',p.payload->>'planBatchId',$b1$);
 IF length(def)-length(replace(def,$a2$IF previous.action<>p_action OR previous.input<>p_input THEN RAISE EXCEPTION 'Operation differs'$a2$,''))<>length($a2$IF previous.action<>p_action OR previous.input<>p_input THEN RAISE EXCEPTION 'Operation differs'$a2$) THEN RAISE EXCEPTION 'Unexpected scheduling anchor 2';END IF;
 def:=replace(def,$a2$IF previous.action<>p_action OR previous.input<>p_input THEN RAISE EXCEPTION 'Operation differs'$a2$,$b2$IF previous.action<>p_action OR (previous.input<>p_input AND NOT (p_action='schedule' AND previous.input=p_input#-'{payload,planBatchId}')) THEN RAISE EXCEPTION 'Operation differs'$b2$);
 IF length(def)-length(replace(def,$a3$starts=(payload->>'startAt')::timestamptz;ends=(payload->>'endAt')::timestamptz;$a3$,''))<>length($a3$starts=(payload->>'startAt')::timestamptz;ends=(payload->>'endAt')::timestamptz;$a3$) THEN RAISE EXCEPTION 'Unexpected scheduling anchor 3';END IF;
 def:=replace(def,$a3$starts=(payload->>'startAt')::timestamptz;ends=(payload->>'endAt')::timestamptz;$a3$,$b3$IF p_action='schedule' THEN
      IF (payload?'planBatchId') AND (jsonb_typeof(payload->'planBatchId') IS DISTINCT FROM 'string' OR payload->>'planBatchId' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') THEN
       RAISE EXCEPTION 'Invalid scheduling batch' USING ERRCODE='22023';
      END IF;
      payload=jsonb_set(payload,'{planBatchId}',to_jsonb(substr(encode(sha256(convert_to(v_actor::text||'/'||org::text||'/'||COALESCE(site::text,'')||'/'||COALESCE(payload->>'planBatchId',op::text),'UTF8')),'hex'),1,32)::uuid::text));
     ELSIF p_action='update-plan' THEN
      payload=payload-'planBatchId';
      IF entry.payload?'planBatchId' THEN payload=payload||jsonb_build_object('planBatchId',entry.payload->'planBatchId'); END IF;
     END IF;
     starts=(payload->>'startAt')::timestamptz;ends=(payload->>'endAt')::timestamptz;$b3$);
 IF length(def)-length(replace(def,$a4$UPDATE timeax_team.entries SET payload=p_input->'payload',revision=revision+1,$a4$,''))<>length($a4$UPDATE timeax_team.entries SET payload=p_input->'payload',revision=revision+1,$a4$) THEN RAISE EXCEPTION 'Unexpected scheduling anchor 4';END IF;
 def:=replace(def,$a4$UPDATE timeax_team.entries SET payload=p_input->'payload',revision=revision+1,$a4$,$b4$UPDATE timeax_team.entries SET payload=op_body.payload,revision=revision+1,$b4$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'902a87b644ea3c0a9819a32efc92e0029fb39834a70e489a993f0289374622b4' THEN RAISE EXCEPTION 'Unreviewed scheduling projection';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_team_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_team_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_team_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'902a87b644ea3c0a9819a32efc92e0029fb39834a70e489a993f0289374622b4' THEN RAISE EXCEPTION 'Persisted scheduling fingerprint differs';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_team_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_team_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $schedule$;
DO $schedule$
DECLARE
 target constant regprocedure:='timeax_api.factory_setup(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(target);
 prior record;
 borrowed boolean:=false;
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_setup_owner'
  OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'e9381890305eeddb50e64328c6fcde6257e4af4062ca7ef123fbf12e598fd946'
 THEN RAISE EXCEPTION 'Unreviewed scheduling base';END IF;
 IF length(def)-length(replace(def,$a0$'startTime',e.payload->>'startTime','endTime',e.payload->>'endTime','state',e.state) AS row$a0$,''))<>length($a0$'startTime',e.payload->>'startTime','endTime',e.payload->>'endTime','state',e.state) AS row$a0$) THEN RAISE EXCEPTION 'Unexpected scheduling anchor 0';END IF;
 def:=replace(def,$a0$'startTime',e.payload->>'startTime','endTime',e.payload->>'endTime','state',e.state) AS row$a0$,$b0$'startTime',e.payload->>'startTime','endTime',e.payload->>'endTime','planBatchId',e.payload->>'planBatchId','state',e.state) AS row$b0$);
 IF length(def)-length(replace(def,$a1$sender.organization_id=site.owner_organization_id AND sender.role='team_leader'$a1$,''))<>length($a1$sender.organization_id=site.owner_organization_id AND sender.role='team_leader'$a1$) THEN RAISE EXCEPTION 'Unexpected scheduling anchor 1';END IF;
 def:=replace(def,$a1$sender.organization_id=site.owner_organization_id AND sender.role='team_leader'$a1$,$b1$sender.organization_id=site.owner_organization_id AND sender.role IN ('team_leader','factory_admin')$b1$);
 IF length(def)-length(replace(def,$a2$AND timeax_team.assigned(sender.id,site.id)$a2$,''))<>length($a2$AND timeax_team.assigned(sender.id,site.id)$a2$) THEN RAISE EXCEPTION 'Unexpected scheduling anchor 2';END IF;
 def:=replace(def,$a2$AND timeax_team.assigned(sender.id,site.id)$a2$,$b2$AND (sender.role='team_leader' AND timeax_team.assigned(sender.id,site.id) OR sender.role='factory_admin' AND sender.state='active')$b2$);
 IF encode(sha256(convert_to(def,'UTF8')),'hex')<>'441ceb6f9dbabc408feb07743f901d190c6c9d46292be0cd4e0a3a96f0ccd80d' THEN RAISE EXCEPTION 'Unreviewed scheduling projection';END IF;
 SELECT a.admin_option,a.inherit_option,a.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members a
  ON a.roleid='timeax_factory_setup_owner'::regrole AND a.member=current_user::regrole AND a.grantor=current_user::regrole;
 IF NOT pg_has_role(current_user,'timeax_factory_setup_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_setup_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 EXECUTE def;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'441ceb6f9dbabc408feb07743f901d190c6c9d46292be0cd4e0a3a96f0ccd80d' THEN RAISE EXCEPTION 'Persisted scheduling fingerprint differs';END IF;
 IF NOT borrowed THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_factory_setup_owner FROM postgres GRANTED BY postgres';
 ELSE EXECUTE format('GRANT timeax_factory_setup_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);END IF;
END $schedule$;
COMMIT;
