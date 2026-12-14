-- Optional exact location selection; old applications have no bound worksite.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE timeax_core.factory_worker_applications ADD COLUMN selected_worksite_id uuid,
 ADD CONSTRAINT factory_application_owned_site FOREIGN KEY(factory_id,selected_worksite_id)
 REFERENCES timeax_core.worksites(owner_organization_id,id);
ALTER TABLE timeax_core.agency_worker_applications ADD COLUMN selected_worksite_id uuid,
 ADD CONSTRAINT agency_application_owned_site FOREIGN KEY(agency_id,selected_worksite_id)
 REFERENCES timeax_core.worksites(owner_organization_id,id);

CREATE FUNCTION timeax_core.guard_selected_factory_application()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 IF (NEW.factory_id,NEW.selected_worksite_id) IS DISTINCT FROM (OLD.factory_id,OLD.selected_worksite_id) THEN
  RAISE EXCEPTION 'Cannot change selected application address' USING ERRCODE='42501';
 END IF;
 IF OLD.selected_worksite_id IS NOT NULL AND OLD.state='pending' AND NEW.state='approved'
 AND NOT EXISTS(SELECT 1 FROM timeax_core.factory_owned_worker_invitations p
  JOIN timeax_core.worksites w ON w.id=p.worksite_id AND w.owner_organization_id=p.factory_id AND w.active
  WHERE p.id=NEW.grant_proof AND p.factory_id=OLD.factory_id
   AND p.worksite_id=OLD.selected_worksite_id AND p.claimed_identity=OLD.identity_id AND NOT p.revoked
   AND p.claimed_at IS NOT NULL) THEN
  RAISE EXCEPTION 'The selected worksite must approve the application' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION timeax_core.guard_selected_factory_application() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER guard_selected_factory_application BEFORE UPDATE OF factory_id,selected_worksite_id,state,grant_proof
 ON timeax_core.factory_worker_applications FOR EACH ROW EXECUTE FUNCTION timeax_core.guard_selected_factory_application();

CREATE FUNCTION timeax_core.guard_selected_agency_application()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 IF (NEW.agency_id,NEW.selected_worksite_id) IS DISTINCT FROM (OLD.agency_id,OLD.selected_worksite_id) THEN
  RAISE EXCEPTION 'Cannot change selected application address' USING ERRCODE='42501';
 END IF;
 IF OLD.selected_worksite_id IS NOT NULL AND OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL THEN
  PERFORM 1 FROM timeax_core.memberships m
   JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
   JOIN timeax_core.worksites w ON w.id=OLD.selected_worksite_id AND w.owner_organization_id=m.organization_id AND w.active
   WHERE m.id=NEW.worker_membership_id AND m.organization_id=OLD.agency_id AND m.role='worker' AND m.state='active'
   AND (i.issuer,i.subject)=(OLD.issuer,OLD.subject) FOR SHARE OF w,m,i;
  IF NOT FOUND THEN RAISE EXCEPTION 'The selected worksite must approve the application' USING ERRCODE='42501'; END IF;
  INSERT INTO timeax_core.worksite_membership_grants(organization_id,worksite_id,membership_id,valid_from,state)
   VALUES(OLD.agency_id,OLD.selected_worksite_id,NEW.worker_membership_id,NEW.approved_at,'active') ON CONFLICT DO NOTHING;
  IF NOT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=OLD.agency_id
   AND g.worksite_id=OLD.selected_worksite_id AND g.membership_id=NEW.worker_membership_id AND g.state='active'
   AND g.valid_from<=NEW.approved_at AND (g.valid_until IS NULL OR g.valid_until>NEW.approved_at)) THEN
   RAISE EXCEPTION 'Worksite assignment unavailable' USING ERRCODE='42501';
  END IF;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION timeax_core.guard_selected_agency_application() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER guard_selected_agency_application BEFORE UPDATE OF agency_id,selected_worksite_id,approved_at,worker_membership_id
 ON timeax_core.agency_worker_applications FOR EACH ROW EXECUTE FUNCTION timeax_core.guard_selected_agency_application();

CREATE FUNCTION timeax_core.submit_selected_location_application(p_issuer text,p_subject text,p_input jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE branch uuid:=(p_input->>'organizationId')::uuid; site uuid:=(p_input->>'worksiteId')::uuid;
 selected_nip text:=p_input->>'nip'; first_name text:=btrim(p_input->>'firstName'); last_name text:=btrim(p_input->>'lastName');
 v_kind text; worker uuid; receipt uuid; bound uuid; outcome text;
BEGIN
 IF jsonb_typeof(p_input->'nip') IS DISTINCT FROM 'string' OR NOT COALESCE(selected_nip~'^[0-9]{10}$',false)
 OR NOT COALESCE(length(first_name) BETWEEN 1 AND 80 AND length(last_name) BETWEEN 1 AND 80,false)
 OR first_name~'[@[:cntrl:]]' OR last_name~'[@[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid application' USING ERRCODE='22023'; END IF;
 IF NOT COALESCE(timeax_core.worker_terms_current(p_issuer,p_subject),false) THEN
  RAISE EXCEPTION 'Worker terms required' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM timeax_core.company_location_cabinets l
 JOIN timeax_core.company_nip_registry r ON r.organization_id=l.owner_organization_id AND r.nip=selected_nip
 JOIN timeax_core.organizations o ON o.id=l.organization_id AND o.state='active'
 JOIN timeax_core.organizations root ON root.id=r.organization_id AND root.state='active'
 JOIN timeax_core.worksites w ON w.id=l.worksite_id AND w.owner_organization_id=o.id AND w.active
 WHERE l.organization_id=branch AND l.worksite_id=site AND l.directory_visible AND l.worker_applications_enabled AND l.archived_at IS NULL
 FOR SHARE OF l,o,r,root,w;
 IF NOT FOUND THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501'; END IF;
 SELECT kind INTO STRICT v_kind FROM timeax_core.organizations WHERE id=branch;
 IF v_kind NOT IN ('factory','agency') THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-application/'||p_issuer||'/'||p_subject,0));
 INSERT INTO timeax_core.identities(issuer,subject) VALUES(p_issuer,p_subject) ON CONFLICT(issuer,subject) DO NOTHING;
 SELECT i.id INTO worker FROM timeax_core.identities i WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active FOR SHARE;
 IF worker IS NULL THEN RAISE EXCEPTION 'Worker unavailable' USING ERRCODE='42501'; END IF;
 IF v_kind='factory' THEN
  SELECT a.id,a.selected_worksite_id,a.state INTO receipt,bound,outcome
   FROM timeax_core.factory_worker_applications a WHERE a.factory_id=branch AND a.identity_id=worker AND a.state='pending';
 ELSE
  SELECT a.id,a.selected_worksite_id,CASE WHEN a.approved_at IS NULL THEN 'pending' ELSE 'approved' END INTO receipt,bound,outcome
   FROM timeax_core.agency_worker_applications a WHERE a.agency_id=branch AND a.issuer=p_issuer AND a.subject=p_subject;
 END IF;
 IF receipt IS NOT NULL THEN
  IF bound IS DISTINCT FROM site THEN RAISE EXCEPTION 'Application already exists with a different address' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('id',receipt,'state',outcome);
 END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.memberships m WHERE m.identity_id=worker AND m.organization_id=branch) THEN
  RAISE EXCEPTION 'Membership already exists' USING ERRCODE='23505';
 END IF;
 IF (SELECT count(*) FROM timeax_core.factory_worker_applications a WHERE a.identity_id=worker
      AND a.created_at>statement_timestamp()-interval '1 day')+
    (SELECT count(*) FROM timeax_core.agency_worker_applications a WHERE (a.issuer,a.subject)=(p_issuer,p_subject)
      AND a.claimed_at>statement_timestamp()-interval '1 day')>=10 THEN
  RAISE EXCEPTION 'Application limit' USING ERRCODE='22023';
 END IF;
 IF v_kind='factory' THEN
  INSERT INTO timeax_core.factory_worker_applications(factory_id,identity_id,first_name,last_name,selected_worksite_id)
  VALUES(branch,worker,first_name,last_name,site) RETURNING id INTO receipt;
 ELSE
  INSERT INTO timeax_core.agency_worker_applications(agency_id,issuer,subject,claimed_at,source_kind,applicant_first_name,applicant_last_name,selected_worksite_id)
  VALUES(branch,p_issuer,p_subject,statement_timestamp(),'nip',first_name,last_name,site) RETURNING id INTO receipt;
 END IF;
 RETURN jsonb_build_object('id',receipt,'state','pending');
END $fn$;
REVOKE ALL ON FUNCTION timeax_core.submit_selected_location_application(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
