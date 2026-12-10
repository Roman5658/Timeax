-- Scope-preserving, read-only addition to the signed agency timecards lane.
-- Existing cached clients still use the legacy context; context-live skips the archive.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
DO $migration$
DECLARE
 fn regprocedure:='timeax_api.timecards(text,text,text,jsonb)'::regprocedure;
 ddl text:=pg_get_functiondef(fn);
 prior record;
 lease boolean:=NOT pg_has_role(current_user,'timeax_timecards_owner','USAGE');
 context_marker constant text:=$old$ IF p_action='context' THEN$old$;
 archive_marker constant text:=$old$   'archive',CASE WHEN mem.role='agency_admin' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'worksiteId',c.worksite_id,'worksiteName',c.snapshot->>'worksiteName','dateFrom',c.date_from,'dateTo',c.date_to,'createdAt',c.created_at,'paidMinutes',c.snapshot->'paidMinutes','source','internal-agency') ORDER BY c.created_at DESC) FROM timeax_core.internal_timecards c WHERE c.organization_id=org),'[]') ELSE '[]'::jsonb END);$old$;
BEGIN
 IF current_user<>'postgres' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn)) <> 'timeax_timecards_owner'
 OR encode(sha256(convert_to(ddl,'UTF8')),'hex') <> 'ad9456326db2c17bd7cb04af08741dda791342c27c9a2355ad9064d4c19cceea'
 OR array_length(string_to_array(ddl,context_marker),1) IS DISTINCT FROM 2
 OR array_length(string_to_array(ddl,archive_marker),1) IS DISTINCT FROM 2 THEN
  RAISE EXCEPTION 'Unexpected internal timecards baseline. No change applied';
 END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid='timeax_timecards_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole;
  EXECUTE 'GRANT timeax_timecards_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 END IF;
 CREATE INDEX internal_timecards_agency_date_page_idx ON timeax_core.internal_timecards(organization_id,date_to DESC,id DESC);
 ddl:=replace(replace(ddl,context_marker,$new$
 IF p_action='archive-list' THEN
  IF mem.role<>'agency_admin' THEN RAISE EXCEPTION 'Agency administrator required' USING ERRCODE='42501'; END IF;
  IF p_input - ARRAY['organizationId','worksiteId','dateFrom','dateTo','beforeDate','beforeId']::text[] <> '{}'::jsonb
    OR (p_input ? 'dateFrom') <> (p_input ? 'dateTo')
    OR (p_input ? 'beforeDate') <> (p_input ? 'beforeId') THEN
   RAISE EXCEPTION 'Invalid archive filters' USING ERRCODE='22023';
  END IF;
  RETURN (
   WITH bounded AS MATERIALIZED (
    SELECT c.id,c.worksite_id,c.date_from,c.date_to,c.created_at,c.snapshot->>'worksiteName' AS worksite_name,
     c.snapshot->'paidMinutes' AS paid_minutes
    FROM timeax_core.internal_timecards c
    WHERE c.organization_id=org
     AND (NOT p_input ? 'worksiteId' OR c.worksite_id=(p_input->>'worksiteId')::uuid)
     AND (NOT p_input ? 'dateFrom' OR c.date_to >= (p_input->>'dateFrom')::date AND c.date_from <= (p_input->>'dateTo')::date)
     AND (NOT p_input ? 'beforeDate' OR (c.date_to,c.id) < ((p_input->>'beforeDate')::date,(p_input->>'beforeId')::uuid))
    ORDER BY c.date_to DESC,c.id DESC LIMIT 11
   ), visible AS MATERIALIZED (
    SELECT * FROM bounded ORDER BY date_to DESC,id DESC LIMIT 10
   )
   SELECT jsonb_build_object('organizationId',org,'membershipId',mem.id,
    'items',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',v.id,'worksiteId',v.worksite_id,'worksiteName',v.worksite_name,
      'dateFrom',v.date_from,'dateTo',v.date_to,'createdAt',v.created_at,'paidMinutes',v.paid_minutes)
      ORDER BY v.date_to DESC,v.id DESC) FROM visible v),'[]'::jsonb),
    'next',CASE WHEN (SELECT count(*) FROM bounded)>10 THEN
      (SELECT jsonb_build_object('dateTo',v.date_to,'id',v.id) FROM visible v ORDER BY v.date_to,v.id LIMIT 1) END)
  );
 END IF;
 IF p_action IN ('context','context-live') THEN$new$),archive_marker,$new$   'archiveSites',CASE WHEN p_action='context-live' AND mem.role='agency_admin' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',w.id,'name',w.name) ORDER BY w.name,w.id)
    FROM timeax_core.worksites w WHERE w.owner_organization_id=org AND NOT w.active
     AND EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.organization_id=org AND c.worksite_id=w.id)),'[]'::jsonb) ELSE '[]'::jsonb END,
   'archive',CASE WHEN mem.role='agency_admin' AND p_action='context' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'worksiteId',c.worksite_id,'worksiteName',c.snapshot->>'worksiteName','dateFrom',c.date_from,'dateTo',c.date_to,'createdAt',c.created_at,'paidMinutes',c.snapshot->'paidMinutes','source','internal-agency') ORDER BY c.created_at DESC) FROM timeax_core.internal_timecards c WHERE c.organization_id=org),'[]') ELSE '[]'::jsonb END);$new$);
 EXECUTE ddl;
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex') <> '3dbb898600debed64015a6a16b870288193c6eeda62e00af357f900bcb3aefb3' THEN
  RAISE EXCEPTION 'Unexpected internal timecards result. No change applied';
 END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN
   EXECUTE 'REVOKE timeax_timecards_owner FROM postgres GRANTED BY postgres';
  ELSE
   EXECUTE format('GRANT timeax_timecards_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
    prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
  END IF;
 END IF;
END
$migration$;
COMMIT;
