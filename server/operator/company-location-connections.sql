-- Bind new company-to-factory offers to a branch's actual worksite without
-- changing legacy offers. The checked private helper still owns the canonical
-- grant, reconnect, audit and notification behavior.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE timeax_core.company_connection_offers ADD COLUMN target_worksite_id uuid,
 ADD CONSTRAINT company_offer_target_worksite FOREIGN KEY(target_id,target_worksite_id)
 REFERENCES timeax_core.worksites(owner_organization_id,id);
ALTER TABLE timeax_core.company_connection_offers ADD CONSTRAINT company_offer_target_factory
 CHECK (target_worksite_id IS NULL OR sender_kind='agency');
GRANT SELECT(target_worksite_id),INSERT(target_worksite_id) ON timeax_core.company_connection_offers TO timeax_factory_setup_owner;

CREATE FUNCTION timeax_core.company_connection_branch_candidates(p_kind text,p_nip text)
 RETURNS TABLE(id uuid,name text,address text,"worksiteId" uuid,declared boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT l.organization_id,l.label,l.street_address||', '||l.postal_code||' '||l.city,
   CASE WHEN p_kind='factory' THEN l.worksite_id ELSE NULL END,true
 FROM timeax_core.company_location_cabinets l
 JOIN timeax_core.company_nip_registry r ON r.organization_id=l.owner_organization_id AND r.nip=p_nip
 JOIN timeax_core.organizations o ON o.id=l.organization_id AND o.state='active'
 JOIN timeax_core.organizations root ON root.id=r.organization_id AND root.state='active'
 JOIN timeax_core.worksites w ON w.id=l.worksite_id AND w.owner_organization_id=o.id AND w.active
 WHERE session_user='timeax_factory_setup_login' AND l.organization_kind=p_kind
 AND l.archived_at IS NULL AND l.directory_visible
 AND EXISTS(SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
            WHERE m.organization_id=o.id AND m.role=o.kind||'_admin' AND m.state='active')
 ORDER BY l.city,l.postal_code,l.street_address,l.organization_id;
$fn$;
REVOKE ALL ON FUNCTION timeax_core.company_connection_branch_candidates(text,text) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT EXECUTE ON FUNCTION timeax_core.company_connection_branch_candidates(text,text) TO timeax_factory_setup_owner;

CREATE FUNCTION timeax_core.guard_company_offer_target_worksite()
 RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 IF (NEW.target_id,NEW.target_worksite_id) IS DISTINCT FROM (OLD.target_id,OLD.target_worksite_id) THEN
  RAISE EXCEPTION 'Cannot change selected company address' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION timeax_core.guard_company_offer_target_worksite() FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
CREATE TRIGGER guard_company_offer_target_worksite BEFORE UPDATE OF target_id,target_worksite_id
 ON timeax_core.company_connection_offers FOR EACH ROW EXECUTE FUNCTION timeax_core.guard_company_offer_target_worksite();

DO $patch$
DECLARE fn constant regprocedure:='timeax_core.company_connection_self_service(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(fn); n int;
 a text[]:=ARRAY[
 $a0$ v_site uuid:=(p_input->>'worksiteId')::uuid; nip text:=p_input->>'nip';$a0$,
 $a1$'name',o.name,'siteName',s.name,'createdAt',r.created_at)$a1$,
 $a2$   LEFT JOIN timeax_core.worksites s ON s.id=r.site_id AND s.active$a2$,
 $a3$   AND (r.site_id IS NULL OR s.id IS NOT NULL)$a3$,
 $a4$     SELECT org_id AS id,org_name AS name,business_address AS address,declared
     FROM timeax_core.company_connection_candidates(other_kind,nip)
     ORDER BY declared,org_name,org_id LIMIT 10) x),'[]'::jsonb));$a4$,
 $a5$  IF target IS NULL OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR NOT EXISTS(
    SELECT 1 FROM timeax_core.company_connection_candidates(other_kind,nip) c WHERE c.org_id=target) THEN
   RAISE EXCEPTION 'target unavailable' USING ERRCODE='42501';
  END IF;$a5$,
 $a6$  ELSIF v_site IS NOT NULL THEN RAISE EXCEPTION 'recipient selects the site' USING ERRCODE='22023';END IF;$a6$,
 $a7$      AND (v_site IS NULL OR previous.worksite_id=v_site) AND previous.state='revoked'$a7$,
 $a8$  INSERT INTO timeax_core.company_connection_offers(sender_id,target_id,sender_member,sender_kind,site_id,target_nip)
  VALUES(mine,target,actor,typ,v_site,nip);$a8$,
 $a9$  IF NOT FOUND THEN RAISE EXCEPTION 'offer unavailable' USING ERRCODE='42501';END IF;
  IF req.state<>'pending' THEN$a9$,
 $a10$  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM timeax_core.company_connection_candidates(typ,req.target_nip) c WHERE c.org_id=mine) THEN
   RAISE EXCEPTION 'offer unavailable' USING ERRCODE='42501';END IF;$a10$,
 $a11$   factory:=mine;agency:=req.sender_id;factory_actor:=actor;agency_actor:=req.sender_member;$a11$
 ];
 b text[]:=ARRAY[
 $b0$ v_site uuid:=(p_input->>'worksiteId')::uuid; target_site uuid; branch_site uuid; branch_found boolean;
 nip text:=p_input->>'nip';$b0$,
 $b1$'name',o.name,'siteName',s.name,'createdAt',r.created_at,'selectedWorksiteId',r.target_worksite_id,'selectedAddress',l.address)$b1$,
 $b2$   LEFT JOIN timeax_core.worksites s ON s.id=COALESCE(r.site_id,r.target_worksite_id) AND s.active
   LEFT JOIN LATERAL timeax_core.company_connection_branch_candidates('factory',r.target_nip) l ON l.id=r.target_id AND l."worksiteId"=r.target_worksite_id$b2$,
 $b3$   AND (COALESCE(r.site_id,r.target_worksite_id) IS NULL OR s.id IS NOT NULL)$b3$,
 $b4$     SELECT org_id AS id,org_name AS name,business_address AS address,declared
     FROM timeax_core.company_connection_candidates(other_kind,nip)
     ORDER BY declared,org_name,org_id LIMIT 10) x),'[]'::jsonb) ||
     COALESCE((SELECT jsonb_agg(to_jsonb(k) ORDER BY k.address,k.id) FROM (
      SELECT c.id,c.name,c.address,c.declared,c."worksiteId"
      FROM timeax_core.company_connection_branch_candidates(other_kind,nip)c
      ORDER BY c.address,c.id LIMIT 40
     )k),'[]'::jsonb));$b4$,
 $b5$  SELECT c."worksiteId" INTO branch_site FROM timeax_core.company_connection_branch_candidates(other_kind,nip)c WHERE c.id=target;
  branch_found:=FOUND;
  IF target IS NULL OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR NOT (branch_found OR EXISTS(
    SELECT 1 FROM timeax_core.company_connection_candidates(other_kind,nip) c WHERE c.org_id=target)) THEN
   RAISE EXCEPTION 'target unavailable' USING ERRCODE='42501';
  END IF;$b5$,
 $b6$  ELSIF branch_found THEN
   IF branch_site IS NULL OR v_site IS DISTINCT FROM branch_site THEN RAISE EXCEPTION 'selected worksite unavailable' USING ERRCODE='42501';END IF;
   target_site:=branch_site;v_site:=NULL;
  ELSIF v_site IS NOT NULL THEN RAISE EXCEPTION 'recipient selects the site' USING ERRCODE='22023';END IF;$b6$,
 $b7$      AND (COALESCE(v_site,target_site) IS NULL OR previous.worksite_id=COALESCE(v_site,target_site)) AND previous.state='revoked'$b7$,
 $b8$  INSERT INTO timeax_core.company_connection_offers(sender_id,target_id,sender_member,sender_kind,site_id,target_nip,target_worksite_id)
  VALUES(mine,target,actor,typ,v_site,nip,target_site);$b8$,
 $b9$  IF NOT FOUND THEN RAISE EXCEPTION 'offer unavailable' USING ERRCODE='42501';END IF;
  IF p_input->>'decision'='accept' AND req.target_worksite_id IS NOT NULL AND v_site IS NOT NULL
   AND v_site IS DISTINCT FROM req.target_worksite_id THEN RAISE EXCEPTION 'selected worksite unavailable' USING ERRCODE='42501';END IF;
  IF req.state<>'pending' THEN$b9$,
 $b10$  IF NOT FOUND OR NOT (
   EXISTS(SELECT 1 FROM timeax_core.company_connection_candidates(typ,req.target_nip) c WHERE c.org_id=mine AND req.target_worksite_id IS NULL)
   OR EXISTS(SELECT 1 FROM timeax_core.company_connection_branch_candidates(typ,req.target_nip)c
      WHERE c.id=mine AND c."worksiteId" IS NOT DISTINCT FROM req.target_worksite_id)
  ) THEN RAISE EXCEPTION 'offer unavailable' USING ERRCODE='42501';END IF;$b10$,
 $b11$   factory:=mine;agency:=req.sender_id;factory_actor:=actor;agency_actor:=req.sender_member;
   IF req.target_worksite_id IS NOT NULL THEN v_site:=req.target_worksite_id;END IF;$b11$
 ];
BEGIN
 IF current_user<>'postgres' OR (SELECT proowner FROM pg_proc WHERE oid=fn)<>'postgres'::regrole
   OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'21374c5179622b9228aef1c712b69602ec8d8cb3969c648a960c23829b011c93' THEN
  RAISE EXCEPTION 'Unexpected company connection baseline; no changes made';
 END IF;
 FOR n IN 1..array_length(a,1) LOOP
  IF cardinality(string_to_array(d,a[n]))<>2 THEN RAISE EXCEPTION 'Unexpected company connection anchor %',n; END IF;
  d:=replace(d,a[n],b[n]);
 END LOOP;
 EXECUTE d;
 IF pg_get_functiondef(fn) IS DISTINCT FROM d THEN RAISE EXCEPTION 'Unexpected saved company connection definition'; END IF;
END $patch$;
COMMIT;
