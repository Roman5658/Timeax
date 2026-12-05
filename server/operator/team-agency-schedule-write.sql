-- Scheduling for agency-owned worksites only. Deploy the companion server
-- before applying this migration. Keep the prior function definition for rollback.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $migration$
DECLARE
 f constant regprocedure := 'timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 original text := pg_get_functiondef(f);
 ddl text;
 actor_oid oid := current_user::regrole;
 owner_oid oid := 'timeax_team_owner'::regrole;
 needs_role boolean := NOT pg_has_role(actor_oid,owner_oid,'USAGE');
 prior_roles jsonb;
 membership record;
 readonly_gate constant text := $oldgate$ IF m.role='agency_admin' AND p_action IN ('schedule','update-plan','cancel') THEN
  RAISE EXCEPTION 'Agency schedule is view only' USING ERRCODE='42501';
 END IF;
$oldgate$;
 capability constant text := $$   'templates',CASE WHEN m.role='worker'$$;
 site_expr constant text := $$'canPlan',(m.role='team_leader' AND timeax_team.assigned(m.id,w.id))$$;
 own_entry constant text := $$   before_value=to_jsonb(entry);site=entry.site_id;$$;
 planning_expr constant text := $$m.role='agency_admin' AND w.owner_organization_id=org OR m.role='team_leader' AND timeax_team.assigned(m.id,site)$$;
 time_expr constant text := $$IF site IS NULL OR m.role NOT IN ('agency_admin','team_leader') OR starts IS NULL OR ends<=starts OR ends-starts>interval '24 hours'$$;
 target_expr constant text := $$z.role<>'worker' OR NOT timeax_team.assigned(r,site,starts,ends)$$;
 own_gate constant text := $gate$
   IF m.role='agency_admin' AND (
     entry.kind<>'schedule' OR (entry.payload->>'startAt')::timestamptz<=clock_timestamp()
     OR NOT EXISTS(SELECT 1 FROM timeax_core.worksites w WHERE w.id=entry.site_id AND w.active AND w.owner_organization_id=org)
     OR EXISTS(SELECT 1 FROM timeax_team.deliveries d JOIN timeax_core.memberships r ON r.id=d.recipient
      WHERE d.entry_id=entry.id AND (r.organization_id<>org OR r.role<>'worker' OR r.state<>'active'))
   ) THEN RAISE EXCEPTION 'Own future agency schedule required' USING ERRCODE='42501'; END IF;
$gate$;
BEGIN
 IF encode(sha256(convert_to(original,'UTF8')),'hex') <> 'c8d09a03067adccecffc7bfd1ff41eb10d1a80553ec2a637ca831664b053d721'
    OR (SELECT proowner FROM pg_proc WHERE oid=f)<>owner_oid
    OR EXISTS(SELECT 1 FROM unnest(ARRAY[readonly_gate,capability,site_expr,own_entry,planning_expr,time_expr,target_expr]) q(s)
      WHERE (length(original)-length(replace(original,q.s,'')))/length(q.s)<>1)
 THEN RAISE EXCEPTION 'Unexpected Team RPC definition. No changes were applied.'; END IF;
 ddl:=replace(original,readonly_gate,'');
 ddl:=replace(ddl,capability,$$   'agencyScheduleWrite',m.role='agency_admin',$$||chr(10)||capability);
 ddl:=replace(ddl,site_expr,$$'canPlan',((m.role='agency_admin' AND w.owner_organization_id=org) OR (m.role='team_leader' AND timeax_team.assigned(m.id,w.id)))$$);
 ddl:=replace(ddl,own_entry,own_gate||own_entry);
 ddl:=replace(ddl,time_expr,time_expr||chr(10)||$$     OR (m.role='agency_admin' AND starts<=clock_timestamp())$$);
 ddl:=replace(ddl,target_expr,$$z.role<>'worker' OR (m.role='agency_admin' AND (z.organization_id<>org OR z.state<>'active')) OR NOT timeax_team.assigned(r,site,starts,ends)$$);
 IF needs_role THEN
  SELECT coalesce(jsonb_object_agg(grantor::text,inherit_option),'{}'::jsonb) INTO prior_roles
   FROM pg_auth_members WHERE roleid=owner_oid AND member=actor_oid;
  GRANT timeax_team_owner TO CURRENT_USER WITH INHERIT TRUE;
 END IF;
 EXECUTE ddl;
 IF pg_get_functiondef(f)<>ddl OR (SELECT proowner FROM pg_proc WHERE oid=f)<>owner_oid
    OR encode(sha256(convert_to(ddl,'UTF8')),'hex')<>'2fbd0a0d6df84fbf5c2e6a6332e1398d9ca23df5d2ff560fb40822388c2982cc' THEN
  RAISE EXCEPTION 'Unexpected installed Team RPC definition.';
 END IF;
 IF needs_role THEN
  FOR membership IN SELECT grantor,inherit_option FROM pg_auth_members WHERE roleid=owner_oid AND member=actor_oid LOOP
   IF NOT prior_roles?(membership.grantor::text) THEN
    EXECUTE format('REVOKE timeax_team_owner FROM %I GRANTED BY %I RESTRICT',current_user,pg_get_userbyid(membership.grantor));
   ELSIF membership.inherit_option AND NOT (prior_roles->>(membership.grantor::text))::boolean THEN
    EXECUTE format('REVOKE INHERIT OPTION FOR timeax_team_owner FROM %I GRANTED BY %I RESTRICT',current_user,pg_get_userbyid(membership.grantor));
   END IF;
  END LOOP;
 END IF;
END;
$migration$;
SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure),'UTF8')),'hex') AS reviewed_team_fingerprint;
COMMIT;
