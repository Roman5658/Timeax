-- Add only incoming pending placement summaries. Existing admin/site gates remain enforced.
BEGIN;
DO $patch$
DECLARE fn constant regprocedure:='timeax_core.company_connection_self_service(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(fn);
 a constant text:=$a$RETURN jsonb_build_object('offers',COALESCE$a$;
 b constant text:=$b$RETURN jsonb_build_object('placements',CASE WHEN typ='factory' THEN COALESCE((SELECT jsonb_agg(x.row ORDER BY x.at DESC) FROM (
   SELECT r.created_at as at,jsonb_build_object('id',r.id,'agencyName',o.name,'siteName',s.name,'createdAt',r.created_at) as row
   FROM timeax_core.factory_worker_placements r
   JOIN timeax_core.worksites s ON s.id=r.worksite_id AND s.owner_organization_id=mine AND s.active
   JOIN timeax_core.organizations o ON o.id=r.agency_id AND o.kind='agency' AND o.state='active'
   JOIN timeax_core.memberships m ON m.id=r.membership_id AND m.organization_id=r.agency_id AND m.role='worker' AND m.state='active'
   WHERE r.state='pending' AND EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants g
    WHERE g.worksite_id=r.worksite_id AND g.owner_organization_id=mine AND g.organization_id=r.agency_id AND g.state='active')
   ORDER BY r.created_at DESC,r.id LIMIT 50) x),'[]'::jsonb) ELSE '[]'::jsonb END,'offers',COALESCE$b$;
BEGIN
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'9277e320147f4dc9f6b2e69e6af78ebda92ee112bd828887f1728367404b23e5' OR (SELECT proowner FROM pg_proc WHERE oid=fn)<>'postgres'::regrole
  OR length(d)-length(replace(d,a,''))<>length(a) THEN RAISE EXCEPTION 'Unexpected company connection baseline';END IF;
 EXECUTE replace(d,a,b);
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'98f109ff230be94da567c36897180e0ad2879a35d06e23272f7a2bc8ec946e56' THEN RAISE EXCEPTION 'Unexpected placement notice fingerprint';END IF;
END $patch$;
COMMIT;
