-- Enable planning for a factory administrator on their own active sites only.
-- Deploy the code accepting both reviewed Team RPC pins before applying.
BEGIN;
DO $migration$
DECLARE
 fn constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 ddl text:=pg_get_functiondef(fn);
 owner_role constant text:='timeax_team_owner';
 old_grants jsonb; relation record; owner_oid constant oid:=owner_role::regrole; actor_oid constant oid:=current_user::regrole;
 patch record;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>owner_role
 OR encode(sha256(convert_to(ddl,'UTF8')),'hex')<>'2fbd0a0d6df84fbf5c2e6a6332e1398d9ca23df5d2ff560fb40822388c2982cc' THEN
  RAISE EXCEPTION 'Unexpected Team RPC definition';
 END IF;
 FOR patch IN SELECT * FROM (VALUES
 ($old$IF m.role='factory_admin' AND p_action NOT IN ('context','read','message') THEN$old$,$new$IF m.role='factory_admin' AND p_action NOT IN ('context','read','message','schedule','update-plan','cancel') THEN$new$),
 ($old$'agencyScheduleWrite',m.role='agency_admin',$old$,$new$'agencyScheduleWrite',m.role='agency_admin',
   'factoryScheduleWrite',m.role='factory_admin' AND m.organization_kind='factory',$new$),
 ($old$WHERE e.sender=m.id OR d.recipient=m.id AND timeax_team.can_contact(e.sender,m.id,e.site_id)$old$,$new$WHERE (e.sender=m.id AND (m.role<>'factory_admin' OR e.kind<>'schedule' OR EXISTS(SELECT 1 FROM timeax_core.worksites fw WHERE fw.id=e.site_id AND fw.active AND fw.owner_organization_id=org))) OR d.recipient=m.id AND timeax_team.can_contact(e.sender,m.id,e.site_id)$new$),
 ($old$OR s.role='team_leader' AND timeax_team.can_contact(e.sender,m.id,e.site_id))$old$,$new$OR s.role='team_leader' AND timeax_team.can_contact(e.sender,m.id,e.site_id)
         OR s.role='factory_admin' AND s.organization_kind='factory' AND s.organization_id=w.owner_organization_id
           AND timeax_team.can_contact(e.sender,r.id,e.site_id))$new$),
 ($old$THEN RAISE EXCEPTION 'Own future agency schedule required' USING ERRCODE='42501'; END IF;$old$,$new$THEN RAISE EXCEPTION 'Own future agency schedule required' USING ERRCODE='42501'; END IF;
   IF m.role='factory_admin' AND (
     m.organization_kind<>'factory' OR entry.kind<>'schedule' OR (entry.payload->>'startAt') IS NULL
     OR (entry.payload->>'startAt')::timestamptz<=clock_timestamp()
     OR NOT EXISTS(SELECT 1 FROM timeax_core.worksites w WHERE w.id=entry.site_id AND w.active AND w.owner_organization_id=org)
   ) THEN RAISE EXCEPTION 'Own future factory schedule required' USING ERRCODE='42501'; END IF;$new$),
 ($old$IF site IS NULL OR m.role NOT IN ('agency_admin','team_leader') OR starts IS NULL OR ends<=starts OR ends-starts>interval '24 hours'$old$,$new$IF site IS NULL OR m.role NOT IN ('agency_admin','team_leader','factory_admin') OR starts IS NULL OR ends IS NULL OR ends<=starts OR ends-starts>interval '24 hours'
     OR (m.role='factory_admin' AND (m.organization_kind<>'factory' OR starts<=clock_timestamp()))$new$),
 ($old$m.role='agency_admin' AND w.owner_organization_id=org OR m.role='team_leader' AND timeax_team.assigned(m.id,site)$old$,$new$m.role IN ('agency_admin','factory_admin') AND w.owner_organization_id=org OR m.role='team_leader' AND timeax_team.assigned(m.id,site)$new$)
 ) t(old_slice,new_slice) LOOP
   IF cardinality(string_to_array(ddl,patch.old_slice))<>2 THEN RAISE EXCEPTION 'Unexpected Team RPC anchor'; END IF;
   ddl:=replace(ddl,patch.old_slice,patch.new_slice);
 END LOOP;
 IF encode(sha256(convert_to(ddl,'UTF8')),'hex')<>'3e1de17cad9d2b41a0e18928d1fe76e12589034cffcc80eea06458c8404afdbc' THEN RAISE EXCEPTION 'Unexpected replacement Team RPC checksum'; END IF;
 SELECT coalesce(jsonb_object_agg(grantor::text,jsonb_build_array(admin_option,inherit_option,set_option)),'{}') INTO old_grants
 FROM pg_auth_members WHERE roleid=owner_oid AND member=actor_oid;
 IF NOT pg_has_role(actor_oid,owner_oid,'USAGE') THEN
  EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE',owner_role,current_user);
 END IF;
 EXECUTE ddl;
 FOR relation IN SELECT grantor,inherit_option FROM pg_auth_members WHERE roleid=owner_oid AND member=actor_oid LOOP
  IF NOT old_grants?(relation.grantor::text) THEN
   EXECUTE format('REVOKE %I FROM %I GRANTED BY %I RESTRICT',owner_role,current_user,pg_get_userbyid(relation.grantor));
  ELSIF relation.inherit_option AND NOT (old_grants->relation.grantor::text->>1)::boolean THEN
   EXECUTE format('REVOKE INHERIT OPTION FOR %I FROM %I GRANTED BY %I RESTRICT',owner_role,current_user,pg_get_userbyid(relation.grantor));
  END IF;
 END LOOP;
 IF old_grants IS DISTINCT FROM (SELECT coalesce(jsonb_object_agg(grantor::text,jsonb_build_array(admin_option,inherit_option,set_option)),'{}')
   FROM pg_auth_members WHERE roleid=owner_oid AND member=actor_oid) THEN RAISE EXCEPTION 'Team permissions changed'; END IF;
END $migration$;
COMMIT;