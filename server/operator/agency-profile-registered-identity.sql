-- Read-only registered identity in the existing agency settings lane.
-- Install after the location registry, invited cabinets and private signups.
-- No stored NIP, address, memberships, grants or existing settings are rewritten.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='10s';
DO $guard$
DECLARE f regprocedure:='timeax_api.agency_profile(text,text,uuid,text)'::regprocedure;
 d text:=pg_get_functiondef(f);
 old_identity text:=$a$'nip',COALESCE(v.nip,s.nip_claim),'nipVerified',v.nip IS NOT NULL,
  'address',COALESCE(d.address,''),'contactEmail',COALESCE(d.contact_email,'')$a$;
 new_identity text:=$b$'nip',COALESCE(registry.nip,inherited.nip,private_signup.nip,v.nip,s.nip_claim,o.self_reported_nip),
  'nipVerified',COALESCE(registry.nip,inherited.nip,private_signup.nip,v.nip,s.nip_claim,o.self_reported_nip)=v.nip AND v.nip IS NOT NULL,
  'address',COALESCE(d.address,''),'contactEmail',COALESCE(d.contact_email,''),
  'registeredAddress',COALESCE(branch.street_address||', '||branch.postal_code||' '||branch.city,
    private_signup.street_address||', '||private_signup.postal_code||' '||private_signup.city,'')$b$;
 old_address text:=$a$   IF address_value IS NULL OR length(address_value)>240 OR contact_value IS NULL OR length(contact_value)>254$a$;
 new_address text:=$b$   IF address_value IS NULL OR length(address_value) NOT BETWEEN 1 AND 240 OR contact_value IS NULL OR length(contact_value)>254$b$;
 old_join text:=$a$ LEFT JOIN timeax_core.self_service_agencies s ON s.organization_id=o.id
 LEFT JOIN timeax_core.agency_contact_settings d ON d.organization_id=o.id$a$;
 new_join text:=$b$ LEFT JOIN timeax_core.self_service_agencies s ON s.organization_id=o.id
 LEFT JOIN timeax_core.agency_contact_settings d ON d.organization_id=o.id
 LEFT JOIN timeax_core.company_nip_registry registry ON registry.organization_id=o.id
 LEFT JOIN timeax_core.company_location_cabinets branch ON branch.organization_id=o.id AND branch.archived_at IS NULL
 LEFT JOIN timeax_core.company_nip_registry inherited ON inherited.organization_id=branch.owner_organization_id
 LEFT JOIN timeax_core.company_private_location_signups private_signup ON private_signup.organization_id=o.id AND private_signup.superseded_at IS NULL$b$;
BEGIN
 IF encode(sha256(convert_to(d,'UTF8')),'hex') IS DISTINCT FROM 'a2150a65a686e35fd8cae70a520914ae2a4d8b4b58d38319c36da46407717bfc'
 THEN RAISE EXCEPTION 'Unreviewed agency profile definition'; END IF;
 IF length(d)-length(replace(d,old_identity,''))<>length(old_identity)
 OR length(d)-length(replace(d,old_join,''))<>length(old_join)
 OR length(d)-length(replace(d,old_address,''))<>length(old_address)
 THEN RAISE EXCEPTION 'Unexpected agency profile projection'; END IF;
 EXECUTE replace(replace(replace(d,old_identity,new_identity),old_join,new_join),old_address,new_address);
END $guard$;
SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_api.agency_profile(text,text,uuid,text)'::regprocedure),'UTF8')),'hex') AS profile_sha256;
COMMIT;
