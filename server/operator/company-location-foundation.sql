-- Additive identity foundation for location cabinets. Install in staging first.
-- Existing cabinets, worksite IDs and history are not rewritten.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';

-- Prevent a signup from slipping between the backfill and trigger installation.
LOCK TABLE timeax_core.organizations, timeax_core.self_service_agencies,
 timeax_core.agency_verified_nips, timeax_core.factory_registration_requests
 IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE timeax_core.company_nip_registry (
 nip text PRIMARY KEY CHECK (nip ~ '^[0-9]{10}$'),
 organization_id uuid NOT NULL UNIQUE REFERENCES timeax_core.organizations(id) ON DELETE CASCADE
);
ALTER TABLE timeax_core.company_nip_registry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE timeax_core.company_nip_registry FROM PUBLIC, anon, authenticated, service_role;

-- UNION collapses multiple matching records for the same legal entity, but a
-- conflicting old claim aborts the transaction instead of merging cabinets.
INSERT INTO timeax_core.company_nip_registry(nip,organization_id)
 SELECT self_reported_nip,id FROM timeax_core.organizations WHERE self_reported_nip IS NOT NULL
 UNION SELECT nip_claim,organization_id FROM timeax_core.self_service_agencies WHERE nip_claim IS NOT NULL
 UNION SELECT nip,agency_id FROM timeax_core.agency_verified_nips WHERE active
 UNION SELECT nip,organization_id FROM timeax_core.factory_registration_requests
  WHERE state='approved' AND organization_id IS NOT NULL;

CREATE TABLE timeax_core.company_location_cabinets (
 organization_id uuid PRIMARY KEY,
 owner_organization_id uuid NOT NULL REFERENCES timeax_core.company_nip_registry(organization_id) ON DELETE RESTRICT,
 organization_kind text NOT NULL CHECK (organization_kind IN ('agency','factory')),
 worksite_id uuid NOT NULL UNIQUE,
 label text NOT NULL CHECK (length(btrim(label)) BETWEEN 2 AND 120 AND label !~ '[[:cntrl:]]'),
 city text NOT NULL CHECK (length(btrim(city)) BETWEEN 2 AND 100 AND city !~ '[[:cntrl:]]'),
 postal_code text NOT NULL CHECK (postal_code ~ '^[0-9]{2}-[0-9]{3}$'),
 street_address text NOT NULL CHECK (length(btrim(street_address)) BETWEEN 2 AND 180 AND street_address !~ '[[:cntrl:]]'),
 address_key text GENERATED ALWAYS AS (
  lower(regexp_replace(btrim(city),'[[:space:]]+',' ','g')) || chr(31) || postal_code || chr(31) ||
  lower(regexp_replace(btrim(street_address),'[[:space:]]+',' ','g'))
 ) STORED,
 directory_visible boolean NOT NULL DEFAULT false,
 worker_applications_enabled boolean NOT NULL DEFAULT false,
 archived_at timestamptz,
 CHECK (archived_at IS NULL OR NOT directory_visible),
 CHECK (organization_id<>owner_organization_id),
 CHECK (directory_visible OR NOT worker_applications_enabled),
 FOREIGN KEY (organization_id,organization_kind) REFERENCES timeax_core.organizations(id,kind) ON DELETE CASCADE,
 FOREIGN KEY (owner_organization_id,organization_kind) REFERENCES timeax_core.organizations(id,kind) ON DELETE RESTRICT,
 FOREIGN KEY (organization_id,worksite_id) REFERENCES timeax_core.worksites(owner_organization_id,id) ON DELETE RESTRICT,
 UNIQUE (owner_organization_id,address_key)
);
ALTER TABLE timeax_core.company_location_cabinets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE timeax_core.company_location_cabinets FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION timeax_core.reserve_company_nip()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE n text; o uuid; recorded uuid;
BEGIN
 CASE TG_TABLE_NAME
  WHEN 'organizations' THEN n:=NEW.self_reported_nip; o:=NEW.id;
  WHEN 'self_service_agencies' THEN n:=NEW.nip_claim; o:=NEW.organization_id;
  WHEN 'agency_verified_nips' THEN IF NEW.active THEN n:=NEW.nip; o:=NEW.agency_id; END IF;
  WHEN 'factory_registration_requests' THEN IF NEW.state='approved' THEN n:=NEW.nip; o:=NEW.organization_id; END IF;
  ELSE RAISE EXCEPTION 'Unexpected NIP source' USING ERRCODE='42501';
 END CASE;
 IF n IS NULL OR o IS NULL THEN RETURN NEW; END IF;
 IF EXISTS (SELECT 1 FROM timeax_core.company_location_cabinets WHERE organization_id=o) THEN
  RAISE EXCEPTION 'NIP belongs to the location owner' USING ERRCODE='23514',CONSTRAINT='location_nip_inherited';
 END IF;
 -- The primary key is the serialization point, including for different signup
 -- routes executing concurrently. Do not rely on first reading absence.
 INSERT INTO timeax_core.company_nip_registry(nip,organization_id) VALUES(n,o)
 ON CONFLICT(nip) DO NOTHING;
 SELECT organization_id INTO recorded FROM timeax_core.company_nip_registry WHERE nip=n;
 IF recorded IS DISTINCT FROM o THEN
  RAISE EXCEPTION 'Organization NIP is already registered'
   USING ERRCODE='23505',CONSTRAINT='company_nip_registry_pkey';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION timeax_core.reserve_company_nip() FROM PUBLIC,anon,authenticated,service_role;

CREATE TRIGGER reserve_org_nip AFTER INSERT OR UPDATE OF self_reported_nip ON timeax_core.organizations
 FOR EACH ROW EXECUTE FUNCTION timeax_core.reserve_company_nip();
CREATE TRIGGER reserve_claimed_agency_nip AFTER INSERT OR UPDATE OF nip_claim,organization_id ON timeax_core.self_service_agencies
 FOR EACH ROW EXECUTE FUNCTION timeax_core.reserve_company_nip();
CREATE TRIGGER reserve_verified_agency_nip AFTER INSERT OR UPDATE OF nip,agency_id,active ON timeax_core.agency_verified_nips
 FOR EACH ROW EXECUTE FUNCTION timeax_core.reserve_company_nip();
CREATE TRIGGER reserve_approved_factory_nip AFTER INSERT OR UPDATE OF nip,organization_id,state ON timeax_core.factory_registration_requests
 FOR EACH ROW EXECUTE FUNCTION timeax_core.reserve_company_nip();
COMMIT;
