-- Renew a previously disconnected site pair only from a new, bilateral NIP offer.
-- No shift, receipt, payroll or NFC credential material is deleted.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='40s';
ALTER TABLE timeax_core.factory_connection_requests ADD COLUMN last_disconnected_at timestamptz;
-- The old schema did not store the disconnect moment. Existing disconnected
-- pairs intentionally require an offer sent after this feature becomes active.
UPDATE timeax_core.factory_connection_requests SET last_disconnected_at=clock_timestamp() WHERE state='revoked';

CREATE FUNCTION timeax_core.record_factory_connection_disconnect() RETURNS trigger
 LANGUAGE plpgsql SET search_path TO 'pg_catalog','pg_temp' AS $stamp$
BEGIN
 IF OLD.state IS DISTINCT FROM NEW.state AND NEW.state='revoked' THEN
  NEW.last_disconnected_at:=clock_timestamp();
 END IF;
 RETURN NEW;
END $stamp$;
REVOKE ALL ON FUNCTION timeax_core.record_factory_connection_disconnect() FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login,timeax_factory_setup_owner;
CREATE TRIGGER record_factory_connection_disconnect BEFORE UPDATE OF state ON timeax_core.factory_connection_requests
 FOR EACH ROW EXECUTE FUNCTION timeax_core.record_factory_connection_disconnect();

-- A private caretaker for the exact locked pair and fresh pending offer; the
-- SQL login cannot invoke it directly or query the underlying data.
CREATE FUNCTION timeax_core.reset_factory_access_for_confirmed_reconnect(p_connection uuid,p_offer uuid,p_recipient uuid)
 RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $reset$
DECLARE
 prior timeax_core.factory_connection_requests%ROWTYPE;
 offer timeax_core.company_connection_offers%ROWTYPE;
 actor_identity_id uuid;
 retired_at timestamptz:=clock_timestamp();
BEGIN
 IF session_user<>'timeax_factory_setup_login' THEN
  RAISE EXCEPTION 'reconnect scope unavailable' USING ERRCODE='42501';
 END IF;
 SELECT * INTO prior FROM timeax_core.factory_connection_requests c WHERE c.id=p_connection AND c.state='revoked' FOR UPDATE;
 IF NOT FOUND OR prior.last_disconnected_at IS NULL THEN
  RAISE EXCEPTION 'reconnect scope unavailable' USING ERRCODE='42501';
 END IF;
 SELECT * INTO offer FROM timeax_core.company_connection_offers o
  WHERE o.id=p_offer AND o.state='pending' AND o.created_at>prior.last_disconnected_at AND
  (o.sender_kind='factory' AND o.sender_id=prior.factory_id AND o.target_id=prior.agency_id AND o.site_id=prior.worksite_id
   OR o.sender_kind='agency' AND o.sender_id=prior.agency_id AND o.target_id=prior.factory_id AND o.site_id IS NULL) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'new reconnect offer required' USING ERRCODE='23505'; END IF;
 SELECT m.identity_id INTO actor_identity_id FROM timeax_core.memberships m
  JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
  WHERE m.id=p_recipient AND m.organization_id=offer.target_id AND m.state='active'
   AND m.role=CASE WHEN offer.sender_kind='factory' THEN 'agency_admin' ELSE 'factory_admin' END;
 IF NOT FOUND THEN RAISE EXCEPTION 'reconnect scope unavailable' USING ERRCODE='42501'; END IF;

 -- NFC clock and this write serialize on the same connection row. A legacy
 -- agency-side disconnect may already have stranded a shift: don't fix it here.
 IF EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_open x JOIN timeax_core.nfc_calendar_cards c ON c.id=x.card_id
    WHERE c.organization_id=prior.agency_id AND c.worksite_id=prior.worksite_id) THEN
  RAISE EXCEPTION 'connection has open NFC shift' USING ERRCODE='23505';
 END IF;

 -- Use the existing placement end event format: future placements get a new ID
 -- and cannot backdate access before this boundary. Old timecards stay readable
 -- by the same historical rules; no old placement or grant becomes active.
 WITH ended AS (
  UPDATE timeax_core.factory_worker_placements p SET state='revoked'
  WHERE p.agency_id=prior.agency_id AND p.worksite_id=prior.worksite_id AND p.state IN ('pending','approved')
  RETURNING p.id
 )
 INSERT INTO timeax_core.factory_timecard_events(worksite_id,actor_identity,operation_id,action,input,result,created_at)
 SELECT prior.worksite_id,actor_identity_id,gen_random_uuid(),'revoke-placement',
  jsonb_build_object('id',e.id,'source','factory-reconnect'),
  jsonb_build_object('id',e.id,'state','revoked'),retired_at FROM ended e;

 UPDATE timeax_core.worksite_membership_grants g SET state='revoked'
 WHERE g.organization_id=prior.agency_id AND g.worksite_id=prior.worksite_id AND g.state='active';
 DELETE FROM timeax_core.leader_team_assignments l USING timeax_core.memberships m
 WHERE l.worksite_id=prior.worksite_id AND l.worker_id=m.id AND m.organization_id=prior.agency_id AND m.role='worker';
 DELETE FROM timeax_core.factory_roster_links l USING timeax_core.memberships m
 WHERE l.worksite_id=prior.worksite_id AND l.membership_id=m.id AND m.organization_id=prior.agency_id AND m.role='worker';

 INSERT INTO timeax_core.agency_worksite_preferences(organization_id,worksite_id,planned_time_mode)
 VALUES(prior.agency_id,prior.worksite_id,'leader') ON CONFLICT(organization_id,worksite_id)
 DO UPDATE SET planned_time_mode='leader';
 UPDATE timeax_core.nfc_stationary_enrollment e SET expires_at=least(e.expires_at,retired_at)
 FROM timeax_core.nfc_calendar_cards c
 WHERE e.card_id=c.id AND c.organization_id=prior.agency_id AND c.worksite_id=prior.worksite_id AND e.consumed_at IS NULL;
 UPDATE timeax_core.nfc_calendar_cards c SET active=false
 WHERE c.organization_id=prior.agency_id AND c.worksite_id=prior.worksite_id AND c.active;
END $reset$;
ALTER FUNCTION timeax_core.reset_factory_access_for_confirmed_reconnect(uuid,uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_core.reset_factory_access_for_confirmed_reconnect(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_setup_login;
GRANT EXECUTE ON FUNCTION timeax_core.reset_factory_access_for_confirmed_reconnect(uuid,uuid,uuid) TO timeax_factory_setup_owner;

DO $migration$
DECLARE
 target constant regprocedure:='timeax_core.company_connection_self_service(text,text,text,jsonb)'::regprocedure;
 ddl text:=pg_get_functiondef(target);
 mark_send constant text:=$a0$  UPDATE timeax_core.company_connection_offers SET state='withdrawn',decided_at=statement_timestamp()
   WHERE sender_id=mine AND target_id=target AND state='pending' AND site_id IS NOT DISTINCT FROM v_site AND created_at<=statement_timestamp()-interval '7 days';$a0$;
 mark_accept constant text:=$a1$  IF conn_state NOT IN ('pending','active') THEN RAISE EXCEPTION 'existing connection closed' USING ERRCODE='22023';END IF;
  IF conn_state='pending' THEN$a1$;
 expected constant text:='98f109ff230be94da567c36897180e0ad2879a35d06e23272f7a2bc8ec946e56';
 successor constant text:='21374c5179622b9228aef1c712b69602ec8d8cb3969c648a960c23829b011c93';
BEGIN
 IF current_user<>'postgres'
  OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=target))<>'postgres'
  OR encode(sha256(convert_to(ddl,'UTF8')),'hex')<>expected
  OR cardinality(string_to_array(ddl,mark_send))<>2
  OR cardinality(string_to_array(ddl,mark_accept))<>2 THEN
  RAISE EXCEPTION 'Unexpected company connection predecessor; nothing changed';
 END IF;
 ddl:=replace(replace(ddl,mark_send,$b0$  UPDATE timeax_core.company_connection_offers offer SET state='withdrawn',decided_at=statement_timestamp()
   WHERE offer.sender_id=mine AND offer.target_id=target AND offer.state='pending' AND offer.site_id IS NOT DISTINCT FROM v_site
    AND (offer.created_at<=statement_timestamp()-interval '7 days' OR EXISTS(
     SELECT 1 FROM timeax_core.factory_connection_requests previous
     WHERE previous.factory_id=CASE WHEN typ='factory' THEN mine ELSE target END
      AND previous.agency_id=CASE WHEN typ='agency' THEN mine ELSE target END
      AND (v_site IS NULL OR previous.worksite_id=v_site) AND previous.state='revoked'
      AND offer.created_at<=previous.last_disconnected_at
    ));$b0$),mark_accept,$b1$  IF conn_state='revoked' THEN
   PERFORM timeax_core.reset_factory_access_for_confirmed_reconnect(conn_id,req.id,actor);
   INSERT INTO timeax_core.worksite_organization_grants(worksite_id,owner_organization_id,organization_id)
    VALUES(v_site,factory,agency)
    ON CONFLICT(worksite_id,organization_id) DO UPDATE SET state='active'
     WHERE worksite_organization_grants.owner_organization_id=factory AND worksite_organization_grants.state='revoked';
   UPDATE timeax_core.factory_connection_requests SET state='active',requested_by=factory_actor,
    decided_by=agency_actor,decided_at=statement_timestamp() WHERE id=conn_id;
  ELSIF conn_state NOT IN ('pending','active') THEN
   RAISE EXCEPTION 'existing connection closed' USING ERRCODE='22023';
  END IF;
  IF conn_state='pending' THEN$b1$);
 IF encode(sha256(convert_to(ddl,'UTF8')),'hex')<>successor THEN
  RAISE EXCEPTION 'Unexpected company connection candidate; nothing changed';
 END IF;
 EXECUTE ddl;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>successor THEN
  RAISE EXCEPTION 'Unexpected persisted company connection definition; nothing changed';
 END IF;
END $migration$;
COMMIT;
