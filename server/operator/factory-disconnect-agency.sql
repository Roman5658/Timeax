-- Factory administrators may disconnect exactly one active agency connection at their owned site.
-- Agency-side revoke, historical records, and unrelated site access keep their existing behavior.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='3s';
-- Existing registry owner already reads these exact columns under its RLS policies.
-- It returns one bit only. The setup login cannot execute this helper directly.
DO $guard_owner$
DECLARE
 prior record;
 lease boolean:=NOT pg_has_role(current_user,'timeax_stationary_registry_owner','USAGE');
 had_create boolean:=has_schema_privilege('timeax_stationary_registry_owner','timeax_core','CREATE');
BEGIN
 IF current_user<>'postgres'
  OR NOT has_column_privilege('timeax_stationary_registry_owner','timeax_core.nfc_calendar_open','card_id','SELECT')
  OR NOT has_column_privilege('timeax_stationary_registry_owner','timeax_core.nfc_calendar_cards','id','SELECT')
  OR NOT has_column_privilege('timeax_stationary_registry_owner','timeax_core.nfc_calendar_cards','worksite_id','SELECT')
  OR NOT has_column_privilege('timeax_stationary_registry_owner','timeax_core.nfc_calendar_cards','organization_id','SELECT') THEN
  RAISE EXCEPTION 'Missing scoped NFC guard prerequisites; nothing changed';
 END IF;
 IF lease OR NOT pg_has_role(current_user,'timeax_stationary_registry_owner','SET') THEN
  lease:=true;
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid='timeax_stationary_registry_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole;
  EXECUTE 'GRANT timeax_stationary_registry_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 END IF;
 IF NOT had_create THEN GRANT CREATE ON SCHEMA timeax_core TO timeax_stationary_registry_owner; END IF;
 CREATE FUNCTION timeax_core.factory_connection_has_open_nfc(p_site uuid,p_agency uuid)
 RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
 AS $guard$
  SELECT session_user='timeax_factory_setup_login' AND EXISTS(
   SELECT 1 FROM timeax_core.nfc_calendar_open x
   JOIN timeax_core.nfc_calendar_cards c ON c.id=x.card_id
   WHERE c.worksite_id=p_site AND c.organization_id=p_agency
  );
 $guard$;
 ALTER FUNCTION timeax_core.factory_connection_has_open_nfc(uuid,uuid) OWNER TO timeax_stationary_registry_owner;
 REVOKE ALL ON FUNCTION timeax_core.factory_connection_has_open_nfc(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
 GRANT EXECUTE ON FUNCTION timeax_core.factory_connection_has_open_nfc(uuid,uuid) TO timeax_factory_setup_owner;
 IF NOT had_create THEN REVOKE CREATE ON SCHEMA timeax_core FROM timeax_stationary_registry_owner; END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN
   EXECUTE 'REVOKE timeax_stationary_registry_owner FROM postgres GRANTED BY postgres';
  ELSE
   EXECUTE format('GRANT timeax_stationary_registry_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
    prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
  END IF;
 END IF;
END $guard_owner$;
DO $migration$
DECLARE
 target constant regprocedure:='timeax_api.factory_setup(text,text,text,jsonb)'::regprocedure;
 ddl text:=pg_get_functiondef(target);
 prior record;
 lease boolean:=NOT pg_has_role(current_user,'timeax_factory_setup_owner','USAGE');
 mark0 constant text:=$a0$
 IF p_action IN ('approve-connection','decline-connection','revoke-connection') THEN

  SELECT * INTO conn FROM timeax_core.factory_connection_requests WHERE id=(p_input->>'id')::uuid FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'connection unavailable' USING ERRCODE='42501';END IF;

  actor:=timeax_core.setup_admin(p_issuer,p_subject,conn.agency_id,'agency');$a0$;
 mark1 constant text:=$a1$  IF NOT EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants WHERE worksite_id=conn.worksite_id AND state='active') THEN$a1$;
 mark2 constant text:=$a2$ 'connections',COALESCE((SELECT$a2$;
 expected constant text:='441ceb6f9dbabc408feb07743f901d190c6c9d46292be0cd4e0a3a96f0ccd80d';
 successor constant text:='d39873bf995423dd18e3678df97f0a83d3f1c638bdcff8422ced1560b9952cd3';
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'timeax_factory_setup_owner'
  OR encode(sha256(convert_to(ddl,'UTF8')),'hex')<>expected
  OR cardinality(string_to_array(ddl,mark0))<>2
  OR cardinality(string_to_array(ddl,mark1))<>2
  OR cardinality(string_to_array(ddl,mark2))<>2 THEN
  RAISE EXCEPTION 'Unexpected factory setup predecessor; nothing changed';
 END IF;
 ddl:=replace(replace(replace(ddl,mark0,$b0$
 IF p_action IN ('approve-connection','decline-connection','revoke-connection','factory-revoke-connection') THEN

  IF p_action='factory-revoke-connection' THEN
   IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'confirmation required' USING ERRCODE='22023';
   END IF;
   actor:=timeax_core.setup_admin(p_issuer,p_subject,(p_input->>'organizationId')::uuid,'factory');
   SELECT * INTO site FROM timeax_core.worksites w
    WHERE w.id=(p_input->>'worksiteId')::uuid AND w.owner_organization_id=(p_input->>'organizationId')::uuid AND w.active FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'connection unavailable' USING ERRCODE='42501'; END IF;
   SELECT * INTO conn FROM timeax_core.factory_connection_requests c
    WHERE c.id=(p_input->>'id')::uuid AND c.worksite_id=site.id AND c.factory_id=site.owner_organization_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'connection unavailable' USING ERRCODE='42501'; END IF;
   -- The connected scanner takes FOR SHARE on this same connection before opening/closing.
   IF conn.state='active' AND timeax_core.factory_connection_has_open_nfc(conn.worksite_id,conn.agency_id) THEN
    RAISE EXCEPTION 'connection has open NFC shift' USING ERRCODE='23505';
   END IF;
  ELSE
   SELECT * INTO conn FROM timeax_core.factory_connection_requests WHERE id=(p_input->>'id')::uuid FOR UPDATE;

   IF NOT FOUND THEN RAISE EXCEPTION 'connection unavailable' USING ERRCODE='42501';END IF;

   actor:=timeax_core.setup_admin(p_issuer,p_subject,conn.agency_id,'agency');
  END IF;$b0$),mark1,$b1$  IF p_action='revoke-connection' AND NOT EXISTS(SELECT 1 FROM timeax_core.worksite_organization_grants WHERE worksite_id=conn.worksite_id AND state='active') THEN$b1$),mark2,$b2$ 'factoryConnectionDisconnect',true,

 'connections',COALESCE((SELECT$b2$);
 IF encode(sha256(convert_to(ddl,'UTF8')),'hex')<>successor THEN
  RAISE EXCEPTION 'Unexpected factory setup candidate; nothing changed';
 END IF;
 IF lease THEN
  SELECT admin_option,inherit_option,set_option INTO prior FROM pg_auth_members
   WHERE roleid='timeax_factory_setup_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole;
  EXECUTE 'GRANT timeax_factory_setup_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 END IF;
 EXECUTE ddl;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>successor THEN
  RAISE EXCEPTION 'Unexpected persisted factory setup definition; nothing changed';
 END IF;
 IF lease THEN
  IF prior.admin_option IS NULL THEN
   EXECUTE 'REVOKE timeax_factory_setup_owner FROM postgres GRANTED BY postgres';
  ELSE
   EXECUTE format('GRANT timeax_factory_setup_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
    prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
  END IF;
 END IF;
END $migration$;
COMMIT;
