-- Read-only change: agency live factory hours and exact historical placement boundary.
BEGIN;
DO $migration$
DECLARE
 fn constant regprocedure:='timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 owner_role constant text:='timeax_factory_timecards_owner';
 actor_name constant text:=current_user;
 can_use boolean:=pg_has_role(current_user,owner_role,'USAGE');
 can_set boolean:=pg_has_role(current_user,owner_role,'SET');
 old_projection constant text:=$a$'shifts',CASE WHEN mem.role IN ('team_leader','worker','factory_admin') THEN$a$;
 new_projection constant text:=$b$   'liveAgencyShifts',CASE WHEN mem.role='agency_admin' THEN COALESCE((
     SELECT jsonb_agg(jsonb_build_object(
       'id',s.id,'worksite_id',s.worksite_id,'agency_id',s.agency_id,
       'membership_id',s.membership_id,'revision',s.revision,'source',s.source,
       'state',s.state,'sent',false,'data',s.data
     ) ORDER BY s.local_date,s.start_at,s.id)
       FROM timeax_core.factory_timecard_shifts s
       JOIN timeax_core.memberships employee_row ON employee_row.id=s.membership_id
        AND employee_row.organization_id=s.agency_id AND employee_row.role='worker'
      WHERE s.agency_id=org
        AND EXISTS(SELECT 1 FROM timeax_api.my_worksites(p_issuer,p_subject,org) site_scope
                    WHERE site_scope.worksite_id=s.worksite_id)
        AND EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants link
                    JOIN timeax_core.worksites factory_site ON factory_site.id=link.worksite_id
                    JOIN timeax_core.organizations factory ON factory.id=factory_site.owner_organization_id
                    WHERE link.worksite_id=s.worksite_id AND link.organization_id=org AND link.state='active'
                      AND factory_site.active AND factory.kind='factory' AND factory.state='active')
        AND @assignment_scope@
        AND NOT EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards archived
                        WHERE archived.worksite_id=s.worksite_id AND archived.agency_id=org
                          AND s.local_date BETWEEN archived.date_from AND archived.date_to)
   ),'[]') ELSE '[]'::jsonb END,

  'shifts',CASE WHEN mem.role IN ('team_leader','worker','factory_admin') THEN$b$;
 old_shifts constant text:=$a$   AND (mem.role='team_leader' OR mem.role='worker' AND s.membership_id=mem.id OR mem.role='factory_admin' AND ($a$;
 new_shifts constant text:=$b$   AND (mem.role='worker' OR @assignment_scope@)

   AND (mem.role='team_leader' OR mem.role='worker' AND s.membership_id=mem.id OR mem.role='factory_admin' AND ($b$;
 old_history constant text:=$a$  RETURN jsonb_build_object('events',COALESCE((SELECT jsonb_agg(jsonb_build_object('action',action,'before',before_record,'after',after_record,'note',COALESCE(input->>'note',input->>'reason',''),'createdAt',created_at) ORDER BY created_at,id) FROM timeax_core.factory_timecard_events WHERE shift_id=entry.id),'[]'));$a$;
 new_history constant text:=$b$  IF leader AND NOT @assignment_scope@ THEN RAISE EXCEPTION 'No valid placement for this shift' USING ERRCODE='42501';END IF;

  RETURN jsonb_build_object('events',COALESCE((SELECT jsonb_agg(jsonb_build_object('action',action,'before',before_record,'after',after_record,'note',COALESCE(input->>'note',input->>'reason',''),'createdAt',created_at) ORDER BY created_at,id) FROM timeax_core.factory_timecard_events WHERE shift_id=entry.id),'[]'));$b$;
 assignment_scope constant text:=$scope$(EXISTS(
     SELECT 1 FROM timeax_core.factory_worker_placements assignment
     JOIN timeax_core.worksite_membership_grants member_grant
       ON member_grant.worksite_id=assignment.worksite_id
      AND member_grant.organization_id=assignment.agency_id
      AND member_grant.membership_id=assignment.membership_id
     WHERE assignment.worksite_id=@row@.worksite_id
       AND assignment.agency_id=@row@.agency_id
       AND assignment.membership_id=@row@.membership_id
       AND assignment.state IN ('approved','revoked')
       AND @row@.start_at>=greatest(assignment.starts_at,member_grant.valid_from)
       AND (member_grant.valid_until IS NULL OR @row@.end_at<=member_grant.valid_until)
       AND EXISTS (
         SELECT 1 FROM timeax_core.factory_timecard_events approval
         WHERE approval.worksite_id=assignment.worksite_id
           AND approval.action='approve-placement'
           AND approval.result->>'id'=assignment.id::text
           AND approval.created_at<=@row@.created_at
       )
       AND NOT EXISTS (
         SELECT 1 FROM timeax_core.factory_timecard_events removal
         WHERE removal.worksite_id=assignment.worksite_id
           AND removal.action='revoke-placement'
           AND removal.result->>'id'=assignment.id::text
           AND removal.created_at<=@row@.created_at
       )
   ))$scope$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>owner_role
    OR encode(sha256(convert_to(def,'UTF8')),'hex') <> 'b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34'
    OR cardinality(string_to_array(def,old_projection))<>2
    OR cardinality(string_to_array(def,old_shifts))<>2
    OR cardinality(string_to_array(def,old_history))<>2 THEN
  RAISE EXCEPTION 'Unexpected factory timecards definition; nothing changed';
 END IF;
 def:=replace(def,old_projection,replace(new_projection,'@assignment_scope@',replace(assignment_scope,'@row@','s')));
 def:=replace(def,old_shifts,replace(new_shifts,'@assignment_scope@',replace(assignment_scope,'@row@','s')));
 def:=replace(def,old_history,replace(new_history,'@assignment_scope@',replace(assignment_scope,'@row@','entry')));
 IF NOT can_use THEN EXECUTE format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE',owner_role,actor_name); END IF;
 EXECUTE def;
 IF NOT can_use THEN EXECUTE format('GRANT %I TO %I WITH INHERIT FALSE, SET %s',owner_role,actor_name,CASE WHEN can_set THEN 'TRUE' ELSE 'FALSE' END); END IF;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex') <> '30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f' THEN
  RAISE EXCEPTION 'Unexpected factory live agency projection; nothing changed';
 END IF;
END $migration$;
COMMIT;
