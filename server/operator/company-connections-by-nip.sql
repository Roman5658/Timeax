-- Draft migration: profiles migration must be applied first. Existing access grants remain canonical.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE timeax_core.company_connection_offers(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 sender_id uuid NOT NULL, target_id uuid NOT NULL, sender_member uuid NOT NULL,
 sender_kind text NOT NULL CHECK(sender_kind IN ('agency','factory')),
 site_id uuid, target_nip text NOT NULL CHECK(target_nip ~ '^[0-9]{10}$'),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','rejected','withdrawn')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), decided_at timestamptz,
 CHECK(sender_id<>target_id), CHECK((sender_kind='factory')=(site_id IS NOT NULL))
);
CREATE UNIQUE INDEX company_connection_offers_pending ON timeax_core.company_connection_offers(sender_id,target_id,COALESCE(site_id,'00000000-0000-0000-0000-000000000000'::uuid)) WHERE state='pending';
CREATE INDEX company_connection_offers_inbox ON timeax_core.company_connection_offers(target_id,created_at DESC);
CREATE INDEX company_connection_offers_outbox ON timeax_core.company_connection_offers(sender_id,created_at DESC);
ALTER TABLE timeax_core.company_connection_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.company_connection_offers FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT SELECT,INSERT,UPDATE ON timeax_core.company_connection_offers TO timeax_factory_setup_owner;
CREATE POLICY company_connection_owner ON timeax_core.company_connection_offers FOR ALL TO timeax_factory_setup_owner USING(true) WITH CHECK(true);
GRANT SELECT(organization_id,nip_claim) ON timeax_core.self_service_agencies TO timeax_factory_setup_owner;
CREATE POLICY company_connection_agency_search ON timeax_core.self_service_agencies FOR SELECT TO timeax_factory_setup_owner USING(true);
GRANT SELECT(organization_id,business_address,directory_visible) ON timeax_core.factory_connection_profiles TO timeax_factory_setup_owner;
CREATE POLICY company_connection_factory_search ON timeax_core.factory_connection_profiles FOR SELECT TO timeax_factory_setup_owner USING(directory_visible);

CREATE FUNCTION timeax_core.company_connection_candidates(v_kind text,v_nip text)
RETURNS TABLE(org_id uuid, org_name text, business_address text, declared boolean)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $fn$
 SELECT o.id,o.name,p.business_address,true
 FROM timeax_core.factory_connection_profiles p JOIN timeax_core.organizations o ON o.id=p.organization_id
 WHERE v_kind='factory' AND o.kind='factory' AND o.state='active' AND o.self_reported_nip=v_nip
   AND p.directory_visible AND length(btrim(p.business_address))>0
   AND EXISTS(SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
     WHERE m.organization_id=o.id AND m.role='factory_admin' AND m.state='active')
 UNION ALL
 SELECT o.id,o.name,NULL::text,NOT EXISTS(SELECT 1 FROM timeax_core.agency_verified_nips n WHERE n.agency_id=o.id AND n.nip=v_nip AND n.active)
 FROM timeax_core.organizations o WHERE v_kind='agency' AND o.kind='agency' AND o.state='active'
 AND (EXISTS(SELECT 1 FROM timeax_core.agency_verified_nips n WHERE n.agency_id=o.id AND n.nip=v_nip AND n.active)
   OR EXISTS(SELECT 1 FROM timeax_core.self_service_agencies s WHERE s.organization_id=o.id AND s.nip_claim=v_nip))
 AND EXISTS(SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
     WHERE m.organization_id=o.id AND m.role='agency_admin' AND m.state='active')
$fn$;
REVOKE ALL ON FUNCTION timeax_core.company_connection_candidates(text,text) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT EXECUTE ON FUNCTION timeax_core.company_connection_candidates(text,text) TO timeax_factory_setup_owner;

CREATE FUNCTION timeax_core.company_connection_self_service(p_issuer text,p_subject text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'pg_catalog','pg_temp' AS $fn$
DECLARE mine uuid:=(p_input->>'organizationId')::uuid; target uuid:=(p_input->>'targetId')::uuid;
 v_site uuid:=(p_input->>'worksiteId')::uuid; nip text:=p_input->>'nip';
 actor uuid; typ text; other_kind text; req timeax_core.company_connection_offers%ROWTYPE;
 agency uuid; factory uuid; factory_actor uuid; agency_actor uuid; conn_id uuid; conn_state text;
BEGIN
 IF session_user<>'timeax_factory_setup_login' OR current_user<>'timeax_factory_setup_owner' THEN
  RAISE EXCEPTION 'not allowed' USING ERRCODE='42501';
 END IF;
 SELECT kind INTO typ FROM timeax_core.organizations WHERE id=mine AND state='active' AND kind IN ('agency','factory');
 IF NOT FOUND THEN RAISE EXCEPTION 'workspace unavailable' USING ERRCODE='42501'; END IF;
 actor:=timeax_core.setup_admin(p_issuer,p_subject,mine,typ);
 IF actor IS NULL THEN RAISE EXCEPTION 'workspace unavailable' USING ERRCODE='42501';END IF;
 other_kind:=CASE typ WHEN 'agency' THEN 'factory' ELSE 'agency' END;

 IF p_action='company-connection-list' THEN
  RETURN jsonb_build_object('offers',COALESCE((SELECT jsonb_agg(x.row ORDER BY x.at DESC) FROM (
   SELECT r.created_at at,jsonb_build_object('id',r.id,'incoming',r.target_id=mine,'name',o.name,'siteName',s.name) row
   FROM timeax_core.company_connection_offers r JOIN timeax_core.organizations o
   ON o.id=CASE WHEN r.target_id=mine THEN r.sender_id ELSE r.target_id END AND o.state='active'
   LEFT JOIN timeax_core.worksites s ON s.id=r.site_id AND s.active
   WHERE (r.sender_id=mine OR r.target_id=mine) AND r.state='pending' AND r.created_at>statement_timestamp()-interval '7 days'
   AND (r.site_id IS NULL OR s.id IS NOT NULL)
   AND EXISTS(SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active WHERE m.id=r.sender_member AND m.state='active')
   ORDER BY r.created_at DESC LIMIT 50) x),'[]'::jsonb));
 END IF;

 IF p_action IN ('company-connection-search','company-connection-send') THEN
  IF NOT COALESCE(nip~'^[0-9]{10}$',false) THEN RAISE EXCEPTION 'invalid NIP' USING ERRCODE='22023';END IF;
  IF p_action='company-connection-search' THEN
   RETURN jsonb_build_object('matches',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (
     SELECT org_id AS id,org_name AS name,business_address AS address,declared
     FROM timeax_core.company_connection_candidates(other_kind,nip)
     ORDER BY declared,org_name,org_id LIMIT 10) x),'[]'::jsonb));
  END IF;
  IF target IS NULL OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR NOT EXISTS(
    SELECT 1 FROM timeax_core.company_connection_candidates(other_kind,nip) c WHERE c.org_id=target) THEN
   RAISE EXCEPTION 'target unavailable' USING ERRCODE='42501';
  END IF;
  IF typ='factory' THEN
   PERFORM 1 FROM timeax_core.worksites WHERE id=v_site AND owner_organization_id=mine AND active;
   IF NOT FOUND THEN RAISE EXCEPTION 'site unavailable' USING ERRCODE='42501';END IF;
  ELSIF v_site IS NOT NULL THEN RAISE EXCEPTION 'recipient selects the site' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('company-connection-send/'||mine::text,0));
  UPDATE timeax_core.company_connection_offers SET state='withdrawn',decided_at=statement_timestamp()
   WHERE sender_id=mine AND target_id=target AND state='pending' AND site_id IS NOT DISTINCT FROM v_site AND created_at<=statement_timestamp()-interval '7 days';
  SELECT * INTO req FROM timeax_core.company_connection_offers WHERE sender_id=mine AND target_id=target AND site_id IS NOT DISTINCT FROM v_site AND state='pending';
  IF FOUND THEN RETURN jsonb_build_object('state','pending');END IF;
  IF (SELECT count(*) FROM timeax_core.company_connection_offers WHERE sender_id=mine AND created_at>statement_timestamp()-interval '1 day')>=25
    THEN RAISE EXCEPTION 'limit reached' USING ERRCODE='22023';END IF;
  INSERT INTO timeax_core.company_connection_offers(sender_id,target_id,sender_member,sender_kind,site_id,target_nip)
  VALUES(mine,target,actor,typ,v_site,nip);
  RETURN jsonb_build_object('state','pending');
 END IF;

 IF p_action='company-connection-decide' THEN
  SELECT * INTO req FROM timeax_core.company_connection_offers WHERE id=(p_input->>'id')::uuid
   AND (target_id=mine OR sender_id=mine AND p_input->>'decision'='withdraw') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'offer unavailable' USING ERRCODE='42501';END IF;
  IF req.state<>'pending' THEN RETURN jsonb_build_object('state',req.state);END IF;
  IF req.created_at<=statement_timestamp()-interval '7 days' THEN RAISE EXCEPTION 'offer expired' USING ERRCODE='22023';END IF;
  IF p_input->>'decision' IN ('reject','withdraw') THEN
   IF (p_input->>'decision'='withdraw') IS DISTINCT FROM (req.sender_id=mine) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE='42501';END IF;
   UPDATE timeax_core.company_connection_offers SET state=CASE WHEN req.sender_id=mine THEN 'withdrawn' ELSE 'rejected' END,decided_at=statement_timestamp() WHERE id=req.id;
   RETURN jsonb_build_object('state',CASE WHEN req.sender_id=mine THEN 'withdrawn' ELSE 'rejected' END);
  END IF;
  IF p_input->>'decision' IS DISTINCT FROM 'accept' OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
    OR req.target_id<>mine OR req.sender_kind<>other_kind THEN RAISE EXCEPTION 'recipient confirmation required' USING ERRCODE='42501';END IF;
  PERFORM 1 FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
   JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.state='active'
   WHERE m.id=req.sender_member AND m.organization_id=req.sender_id AND m.state='active' AND m.role=req.sender_kind||'_admin'
   FOR SHARE OF m,i,o;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM timeax_core.company_connection_candidates(typ,req.target_nip) c WHERE c.org_id=mine) THEN
   RAISE EXCEPTION 'offer unavailable' USING ERRCODE='42501';END IF;
  IF typ='factory' THEN
   factory:=mine;agency:=req.sender_id;factory_actor:=actor;agency_actor:=req.sender_member;
  ELSE
   IF v_site IS NOT NULL THEN RAISE EXCEPTION 'site already selected' USING ERRCODE='22023';END IF;
   factory:=req.sender_id;agency:=mine;factory_actor:=req.sender_member;agency_actor:=actor;v_site:=req.site_id;
  END IF;
  PERFORM 1 FROM timeax_core.worksites WHERE id=v_site AND owner_organization_id=factory AND active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'site unavailable' USING ERRCODE='42501';END IF;
  INSERT INTO timeax_core.factory_connection_requests(factory_id,worksite_id,agency_id,requested_by)
   VALUES(factory,v_site,agency,factory_actor) ON CONFLICT(worksite_id,agency_id) DO NOTHING;
  SELECT id,state INTO STRICT conn_id,conn_state FROM timeax_core.factory_connection_requests
   WHERE factory_id=factory AND worksite_id=v_site AND agency_id=agency FOR UPDATE;
  IF conn_state NOT IN ('pending','active') THEN RAISE EXCEPTION 'existing connection closed' USING ERRCODE='22023';END IF;
  IF conn_state='pending' THEN
   INSERT INTO timeax_core.worksite_organization_grants(worksite_id,owner_organization_id,organization_id)
    VALUES(v_site,factory,agency) ON CONFLICT DO NOTHING;
   IF NOT EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants g WHERE g.worksite_id=v_site AND g.organization_id=agency AND g.state='active') THEN
    RAISE EXCEPTION 'grant unavailable' USING ERRCODE='42501';END IF;
   UPDATE timeax_core.factory_connection_requests SET state='active',decided_by=agency_actor,decided_at=statement_timestamp() WHERE id=conn_id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants g WHERE g.worksite_id=v_site AND g.organization_id=agency AND g.state='active') THEN
    RAISE EXCEPTION 'grant unavailable' USING ERRCODE='42501';END IF;
  UPDATE timeax_core.company_connection_offers SET state='accepted',decided_at=statement_timestamp() WHERE id=req.id;
  RETURN jsonb_build_object('state','accepted');
 END IF;
 RAISE EXCEPTION 'invalid action' USING ERRCODE='22023';
END $fn$;
REVOKE ALL ON FUNCTION timeax_core.company_connection_self_service(text,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT EXECUTE ON FUNCTION timeax_core.company_connection_self_service(text,text,text,jsonb) TO timeax_factory_setup_owner;

DO $guard$
DECLARE d text:=pg_get_functiondef('timeax_api.factory_setup(text,text,text,jsonb)'::regprocedure);
 needs_owner_lease boolean:=NOT pg_has_role(current_user,'timeax_factory_setup_owner','USAGE');
 a constant text:=$a$ IF p_action='context' THEN$a$;
 p constant text:=$p$ IF p_action IN ('company-connection-list','company-connection-search','company-connection-send','company-connection-decide') THEN
  RETURN timeax_core.company_connection_self_service(p_issuer,p_subject,p_action,p_input);
 END IF;

$p$;
BEGIN
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'d1388d82d981d090ecc87cae8540ffe096d6e6ff2c767b620dbc13826da944bd'
  OR length(d)-length(replace(d,a,''))<>length(a) THEN RAISE EXCEPTION 'Unexpected factory setup baseline';END IF;
 IF needs_owner_lease THEN EXECUTE format('GRANT timeax_factory_setup_owner TO %I WITH INHERIT TRUE, SET TRUE',current_user); END IF;
 EXECUTE replace(d,a,p||a);
 IF needs_owner_lease THEN EXECUTE format('REVOKE timeax_factory_setup_owner FROM %I',current_user); END IF;
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.factory_setup(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'a1f0d65f155398458e0995c035f1457a406d9eb5ed434daa42a24e0e92ff032c'
 THEN RAISE EXCEPTION 'Unexpected resulting factory setup fingerprint';END IF;
END $guard$;
COMMIT;
