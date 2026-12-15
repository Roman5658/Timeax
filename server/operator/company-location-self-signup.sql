-- Additive self-signup. No publish, merge, or changes to invitation procedures.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
CREATE ROLE timeax_location_self_signup_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 1;
-- A claimed NIP groups uniqueness only. Do not copy the existing owner id,
-- list with the owner's invitations, or advertise this as an affiliated location.
CREATE TABLE timeax_core.company_private_location_signups (
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 worksite_id uuid NOT NULL UNIQUE,
 nip text NOT NULL CHECK(nip ~ '^[0-9]{10}$'),
 label text NOT NULL,
 city text NOT NULL,
 postal_code text NOT NULL CHECK(postal_code ~ '^[0-9]{2}-[0-9]{3}$'),
 street_address text NOT NULL,
 superseded_at timestamptz,
 FOREIGN KEY(organization_id,worksite_id) REFERENCES timeax_core.worksites(owner_organization_id,id) ON DELETE RESTRICT
);
ALTER TABLE timeax_core.company_private_location_signups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE timeax_core.company_private_location_signups FROM PUBLIC,anon,authenticated,service_role;

-- Address equivalence is shared by the old invitation and new private path.
-- Do not remove apartment number or letters (3/4 != 34).
CREATE FUNCTION timeax_core.location_comparable_address(p_value text) RETURNS text
 LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog,pg_temp AS $f$
 SELECT btrim(regexp_replace(regexp_replace(
  translate(lower(normalize(p_value,NFC)), 'ąćęłńóśźż', 'acelnoszz'),
  '(^|[[:space:],])(ul[.]?|ulica)([[:space:]]+)', ' ', 'g'),
  '[[:space:],.]+',' ','g'));
$f$;
REVOKE ALL ON FUNCTION timeax_core.location_comparable_address(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION timeax_core.guard_location_self_address() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE normalized_street text; normalized_city text; stored_address text; parent uuid; n text;
BEGIN
 IF TG_TABLE_NAME='company_private_location_signups' THEN
  n:=NEW.nip;
  SELECT organization_id INTO parent FROM timeax_core.company_nip_registry WHERE nip=n;
  IF NOT FOUND THEN RAISE EXCEPTION 'Location setup unavailable' USING ERRCODE='42501'; END IF;
 ELSE
  parent:=NEW.owner_organization_id;
  SELECT nip INTO n FROM timeax_core.company_nip_registry WHERE organization_id=parent;
  IF NOT FOUND THEN RAISE EXCEPTION 'Location setup unavailable' USING ERRCODE='42501'; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('company-location/'||parent,0));
 normalized_street:=timeax_core.location_comparable_address(NEW.street_address);
 normalized_city:=timeax_core.location_comparable_address(NEW.city);
 IF TG_TABLE_NAME='company_location_cabinets' THEN
  -- The authorized invite always wins. The unrelated cabinet and its work are
  -- retained, but its private claim to this exact address ceases to be active.
  UPDATE timeax_core.company_private_location_signups l SET superseded_at=clock_timestamp()
   WHERE l.nip=n AND l.superseded_at IS NULL AND l.postal_code=NEW.postal_code
    AND timeax_core.location_comparable_address(l.city)=normalized_city
    AND timeax_core.location_comparable_address(l.street_address)=normalized_street;
  RETURN NEW;
 END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.company_private_location_signups l
  WHERE l.nip=n AND l.superseded_at IS NULL AND l.postal_code=NEW.postal_code AND timeax_core.location_comparable_address(l.city)=normalized_city
    AND timeax_core.location_comparable_address(l.street_address)=normalized_street)
 OR (TG_TABLE_NAME='company_private_location_signups' AND EXISTS(SELECT 1 FROM timeax_core.company_location_cabinets l
  WHERE l.owner_organization_id=parent AND l.postal_code=NEW.postal_code AND timeax_core.location_comparable_address(l.city)=normalized_city
    AND timeax_core.location_comparable_address(l.street_address)=normalized_street))
 THEN RAISE EXCEPTION 'Location address already in use' USING ERRCODE='23505',CONSTRAINT='location_address_already_registered'; END IF;
 IF TG_TABLE_NAME='company_private_location_signups' THEN
  -- Only check the parent when there is a known address, and never return it.
  SELECT a INTO stored_address FROM (
   SELECT address a FROM timeax_core.agency_contact_settings WHERE organization_id=parent
   UNION ALL SELECT business_address FROM timeax_core.factory_connection_profiles WHERE organization_id=parent
  ) p WHERE btrim(a)<>'' LIMIT 1;
  IF timeax_core.location_comparable_address(stored_address) IN (
    normalized_street||' '||NEW.postal_code||' '||normalized_city,
    normalized_street||' '||normalized_city||' '||NEW.postal_code,
    NEW.postal_code||' '||normalized_city||' '||normalized_street,
    normalized_city||' '||NEW.postal_code||' '||normalized_street,
    normalized_city||' '||normalized_street||' '||NEW.postal_code,
    normalized_street||' '||normalized_city,
    normalized_city||' '||normalized_street)
  THEN RAISE EXCEPTION 'Location address already in use' USING ERRCODE='23505',CONSTRAINT='location_address_already_registered'; END IF;
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION timeax_core.guard_location_self_address() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER guard_location_self_address BEFORE INSERT ON timeax_core.company_location_cabinets
 FOR EACH ROW EXECUTE FUNCTION timeax_core.guard_location_self_address();
CREATE TRIGGER guard_location_self_address BEFORE INSERT ON timeax_core.company_private_location_signups
 FOR EACH ROW EXECUTE FUNCTION timeax_core.guard_location_self_address();
CREATE UNIQUE INDEX company_private_location_address_uq ON timeax_core.company_private_location_signups
 (nip,postal_code,timeax_core.location_comparable_address(city),timeax_core.location_comparable_address(street_address)) WHERE superseded_at IS NULL;

CREATE FUNCTION timeax_api.company_location_self_signup(p_issuer text,p_subject text,p_input jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE current_identity uuid; parent_id uuid; actual_kind text; n text; title text; site_title text; v_city text; zip text; street text; new_org uuid; new_site uuid; existing record;
BEGIN
 IF session_user<>'timeax_location_self_signup_login' OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
  OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_input) k) IS DISTINCT FROM
    ARRAY['city','kind','name','nip','postalCode','siteName','streetAddress','termsVersion']
  OR p_input->>'termsVersion' IS DISTINCT FROM '2026-11-27'
  OR p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1'
  OR NOT EXISTS(SELECT 1 FROM timeax_core.identity_issuers WHERE issuer=p_issuer AND active)
  OR NOT COALESCE(p_subject ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
 THEN RAISE EXCEPTION 'Location setup unavailable' USING ERRCODE='42501'; END IF;

 n:=p_input->>'nip'; title:=btrim(p_input->>'name'); site_title:=btrim(p_input->>'siteName');
 v_city:=btrim(p_input->>'city'); zip:=p_input->>'postalCode'; street:=btrim(p_input->>'streetAddress');
 IF NOT COALESCE(n ~ '^[0-9]{10}$' AND length(title) BETWEEN 2 AND 120 AND length(site_title) BETWEEN 2 AND 120
  AND length(v_city) BETWEEN 2 AND 100 AND length(street) BETWEEN 2 AND 180 AND zip ~ '^[0-9]{2}-[0-9]{3}$'
  AND (title||site_title||v_city||street) !~ '[[:cntrl:]]' AND p_input->>'kind' IN ('agency','factory'),false)
 THEN RAISE EXCEPTION 'Invalid location details' USING ERRCODE='22023'; END IF;
 -- Repeat the checksum at the database boundary.
 IF (SELECT sum(w*substr(n,k::int,1)::int)::int%11 FROM unnest(ARRAY[6,5,7,2,3,4,5,6,7]) WITH ORDINALITY AS v(w,k)) <> right(n,1)::int
    OR n=repeat(left(n,1),10)
 THEN RAISE EXCEPTION 'Invalid location details' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_issuer||'/'||p_subject,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-request/'||p_issuer||'/'||p_subject,0));
 SELECT r.organization_id,o.kind INTO parent_id,actual_kind FROM timeax_core.company_nip_registry r
 JOIN timeax_core.organizations o ON o.id=r.organization_id AND o.state='active' WHERE r.nip=n FOR SHARE OF r,o;
 IF NOT FOUND OR actual_kind IS DISTINCT FROM p_input->>'kind' THEN
  RAISE EXCEPTION 'Location setup unavailable' USING ERRCODE='42501';
 END IF;
 INSERT INTO timeax_core.identities(issuer,subject) VALUES(p_issuer,p_subject) ON CONFLICT(issuer,subject) DO NOTHING;
 SELECT i.id INTO current_identity FROM timeax_core.identities i WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Location setup unavailable' USING ERRCODE='42501'; END IF;
 SELECT l.organization_id,l.worksite_id INTO existing
 FROM timeax_core.company_private_location_signups l
 JOIN timeax_core.memberships m ON m.organization_id=l.organization_id AND m.identity_id=current_identity AND m.state='active' AND m.role=actual_kind||'_admin'
 JOIN timeax_core.organizations o ON o.id=l.organization_id AND o.state='active'
 WHERE l.nip=n
  AND l.postal_code=zip AND timeax_core.location_comparable_address(l.city)=timeax_core.location_comparable_address(v_city)
  AND timeax_core.location_comparable_address(l.street_address)=timeax_core.location_comparable_address(street);
 IF FOUND THEN RETURN jsonb_build_object('organizationId',existing.organization_id); END IF;
 IF EXISTS(SELECT 1 FROM timeax_core.memberships WHERE identity_id=current_identity AND state='active'
   AND role IN ('agency_admin','factory_admin','team_leader','worker','accountant'))
 THEN RAISE EXCEPTION 'Location setup unavailable' USING ERRCODE='42501'; END IF;
 IF actual_kind='factory' THEN
  INSERT INTO timeax_core.organizations(kind,name,self_signup_terms_version,self_signup_terms_accepted_at)
  VALUES(actual_kind,title,p_input->>'termsVersion',clock_timestamp()) RETURNING id INTO new_org;
 ELSE
  INSERT INTO timeax_core.organizations(kind,name) VALUES(actual_kind,title) RETURNING id INTO new_org;
  INSERT INTO timeax_core.self_service_agencies(identity_id,organization_id,terms_version,terms_accepted_at)
  VALUES(current_identity,new_org,p_input->>'termsVersion',clock_timestamp());
 END IF;
 INSERT INTO timeax_core.worksites(owner_organization_id,name) VALUES(new_org,site_title) RETURNING id INTO new_site;
 INSERT INTO timeax_core.company_private_location_signups(organization_id,nip,worksite_id,label,city,postal_code,street_address)
 VALUES(new_org,n,new_site,site_title,v_city,zip,street);
 INSERT INTO timeax_core.memberships(organization_id,organization_kind,identity_id,role)
 VALUES(new_org,actual_kind,current_identity,actual_kind||'_admin');
 RETURN jsonb_build_object('organizationId',new_org);
END $f$;
REVOKE ALL ON FUNCTION timeax_api.company_location_self_signup(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_location_self_signup_login;
GRANT EXECUTE ON FUNCTION timeax_api.company_location_self_signup(text,text,jsonb) TO timeax_location_self_signup_login;
COMMIT;
