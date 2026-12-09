-- Activate connected stationary NFC after connected-factory-scope.sql and
-- the factory receipt helper. The pinned shared NFC bridge does not change.
-- Only verified cards belonging to the exact agency/worksite pair can record.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $preflight$
BEGIN
 IF current_user<>'postgres'
  OR to_regprocedure('timeax_core.connected_nfc_site(uuid,uuid,boolean)') IS NULL
  OR to_regprocedure('timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid)') IS NULL
  OR NOT has_function_privilege('timeax_nfc_calendar_owner',
      'timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid)','EXECUTE')
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')
   <> '30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9'
 THEN RAISE EXCEPTION 'Missing reviewed connected NFC dependencies'; END IF;
END
$preflight$;

GRANT SELECT (id,worksite_id,agency_id,membership_id,starts_at,state), UPDATE (state)
 ON timeax_core.factory_worker_placements TO timeax_nfc_calendar_owner;
CREATE POLICY stationary_nfc_placement_read ON timeax_core.factory_worker_placements
 FOR SELECT TO timeax_nfc_calendar_owner USING (state='approved');
CREATE POLICY stationary_nfc_placement_lock ON timeax_core.factory_worker_placements
 FOR UPDATE TO timeax_nfc_calendar_owner USING (state='approved') WITH CHECK (false);
CREATE POLICY stationary_nfc_placement_no_write ON timeax_core.factory_worker_placements AS RESTRICTIVE
 FOR UPDATE TO timeax_nfc_calendar_owner USING (true) WITH CHECK (false);
GRANT SELECT (id,worksite_id,action,result,created_at),
 INSERT (worksite_id,shift_id,actor_identity,operation_id,action,input,result,before_record,after_record)
 ON timeax_core.factory_timecard_events TO timeax_nfc_calendar_owner;
CREATE POLICY stationary_nfc_placement_events ON timeax_core.factory_timecard_events
 FOR SELECT TO timeax_nfc_calendar_owner USING (action IN ('approve-placement','revoke-placement'));
CREATE POLICY stationary_nfc_factory_event_insert ON timeax_core.factory_timecard_events
 FOR INSERT TO timeax_nfc_calendar_owner
 WITH CHECK (action='create' AND shift_id IS NOT NULL AND before_record IS NULL AND input->>'source'='nfc-stationary-web');
GRANT SELECT (id), INSERT (worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision,created_at)
 ON timeax_core.factory_timecard_shifts TO timeax_nfc_calendar_owner;
CREATE POLICY stationary_nfc_factory_shift_insert ON timeax_core.factory_timecard_shifts
 FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK (source='self' AND state='needs-review' AND revision=1);

CREATE TEMP TABLE connected_nfc_runtime_lease ON COMMIT DROP AS
 SELECT r.rolname,has_schema_privilege(r.rolname,'timeax_api','CREATE') AS had_create,
    m.admin_option,m.inherit_option,m.set_option
 FROM pg_roles r LEFT JOIN pg_auth_members m
 ON m.roleid=r.oid AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole
 WHERE r.rolname IN ('timeax_stationary_registry_owner','timeax_nfc_calendar_owner');
GRANT timeax_stationary_registry_owner,timeax_nfc_calendar_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_stationary_registry_owner,timeax_nfc_calendar_owner;
SET LOCAL ROLE timeax_stationary_registry_owner;
DO $alter$
DECLARE
 fn constant regprocedure:='timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>current_user
   OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'8d0f339d070077d588a45df2c855d401af61e2bd052fc263100e138e32c37300'
 THEN RAISE EXCEPTION 'Unexpected reviewed stationary_site_pair definition'; END IF;
 IF cardinality(string_to_array(def,$old0$JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active$old0$))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_pair scope marker 1'; END IF;
 def:=replace(def,$old0$JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active$old0$,$new0$JOIN timeax_core.worksites s ON s.id=p_site AND s.active
    AND (s.owner_organization_id=p_org OR timeax_core.connected_nfc_site(p_site,p_org,true))$new0$);
 IF cardinality(string_to_array(def,$old1$ IF p_action='evidence' AND p_input ? 'recoveryId' THEN$old1$))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_pair scope marker 2'; END IF;
 def:=replace(def,$old1$ IF p_action='evidence' AND p_input ? 'recoveryId' THEN$old1$,$new1$ IF p_action='evidence' AND p_input ? 'recoveryId' THEN
  -- The supervised recovery track remains restricted to agency-owned sites.
  IF NOT EXISTS(SELECT 1 FROM timeax_core.worksites s WHERE s.id=p_site AND s.owner_organization_id=p_org)
   THEN RETURN NULL; END IF;$new1$);
 EXECUTE def;
END
$alter$;
RESET ROLE;

SET LOCAL ROLE timeax_stationary_registry_owner;
DO $alter$
DECLARE
 fn constant regprocedure:='timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>current_user
   OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'159cfeaa51ba83865035b2d795033a1ccf7618f73591dd4309ed6bd4a292403f'
 THEN RAISE EXCEPTION 'Unexpected reviewed stationary_site_settings definition'; END IF;
 IF cardinality(string_to_array(def,$old0$ready boolean;
 config$old0$))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings scope marker 1'; END IF;
 def:=replace(def,$old0$ready boolean;
 config$old0$,$new0$ready boolean; connected boolean;
 config$new0$);
 IF cardinality(string_to_array(def,$old1$SELECT i.id INTO actor FROM$old1$))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings scope marker 2'; END IF;
 def:=replace(def,$old1$SELECT i.id INTO actor FROM$old1$,$new1$SELECT i.id,s.owner_organization_id<>p_org INTO actor,connected FROM$new1$);
 IF cardinality(string_to_array(def,$old2$JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active$old2$))<>4
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings scope marker 3'; END IF;
 def:=replace(def,$old2$JOIN timeax_core.worksites s ON s.id=p_site AND s.owner_organization_id=p_org AND s.active$old2$,$new2$JOIN timeax_core.worksites s ON s.id=p_site AND s.active
    AND (s.owner_organization_id=p_org OR timeax_core.connected_nfc_site(p_site,p_org,false))$new2$);
 IF cardinality(string_to_array(def,$old3$  IF p_input<>'{}'::jsonb THEN
   IF NOT(p_input?'savePlanWindow')$old3$))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings scope marker 4'; END IF;
 def:=replace(def,$old3$  IF p_input<>'{}'::jsonb THEN
   IF NOT(p_input?'savePlanWindow')$old3$,$new3$  IF p_input<>'{}'::jsonb THEN
   IF connected THEN RETURN NULL; END IF;
   IF NOT(p_input?'savePlanWindow')$new3$);
 IF cardinality(string_to_array(def,$old4$  PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||p_site,0));
  -- A session$old4$))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings scope marker 5'; END IF;
 def:=replace(def,$old4$  PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||p_site,0));
  -- A session$old4$,$new4$  IF connected THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||p_site,0));
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||p_site,0));
  -- A session$new4$);
 IF cardinality(string_to_array(def,$old5$  SELECT p.planned_time_mode INTO current_mode$old5$))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings scope marker 6'; END IF;
 def:=replace(def,$old5$  SELECT p.planned_time_mode INTO current_mode$old5$,$new5$  IF connected AND NOT timeax_core.connected_nfc_site(p_site,p_org,true) THEN RETURN NULL; END IF;
  SELECT p.planned_time_mode INTO current_mode$new5$);
 IF cardinality(string_to_array(def,$old6$'planWindow',COALESCE$old6$))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings scope marker 7'; END IF;
 def:=replace(def,$old6$'planWindow',COALESCE$old6$,$new6$'planWindow',CASE WHEN connected THEN NULL ELSE COALESCE$new6$);
 IF cardinality(string_to_array(def,$old7$jsonb_build_object('enabled',false,'earlyMinutes',20,'lateMinutes',5)),$old7$))<>2
 THEN RAISE EXCEPTION 'Unexpected stationary_site_settings scope marker 8'; END IF;
 def:=replace(def,$old7$jsonb_build_object('enabled',false,'earlyMinutes',20,'lateMinutes',5)),$old7$,$new7$jsonb_build_object('enabled',false,'earlyMinutes',20,'lateMinutes',5)) END,$new7$);
 EXECUTE def;
END
$alter$;
RESET ROLE;

SET LOCAL ROLE timeax_nfc_calendar_owner;
DO $alter$
DECLARE
 fn constant regprocedure:='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>current_user
   OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'904dff0129c6257cf1e5d65a10eed4333b57964a8ab0f1816fe2ff2c516d8bab'
 THEN RAISE EXCEPTION 'Unexpected reviewed nfc_calendar definition'; END IF;
 IF cardinality(string_to_array(def,$old0$ plan_proposal jsonb;
BEGIN$old0$))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar scope marker 1'; END IF;
 def:=replace(def,$old0$ plan_proposal jsonb;
BEGIN$old0$,$new0$ plan_proposal jsonb;
 site_owner uuid; connected boolean; placement_id uuid; created_time timestamptz; audit_input jsonb;
BEGIN$new0$);
 IF cardinality(string_to_array(def,$old1$ SELECT m.id INTO member_id FROM$old1$))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar scope marker 2'; END IF;
 def:=replace(def,$old1$ SELECT m.id INTO member_id FROM$old1$,$new1$ SELECT m.id,s.owner_organization_id INTO member_id,site_owner FROM$new1$);
 IF cardinality(string_to_array(def,$old2$ JOIN timeax_core.worksites s ON s.id=card.worksite_id AND s.owner_organization_id=o.id$old2$))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar scope marker 3'; END IF;
 def:=replace(def,$old2$ JOIN timeax_core.worksites s ON s.id=card.worksite_id AND s.owner_organization_id=o.id$old2$,$new2$ JOIN timeax_core.worksites s ON s.id=card.worksite_id AND
   (s.owner_organization_id=o.id OR timeax_core.connected_nfc_site(card.worksite_id,o.id,false))$new2$);
 IF cardinality(string_to_array(def,$old3$ PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||card.worksite_id,0));$old3$))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar scope marker 4'; END IF;
 def:=replace(def,$old3$ PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||card.worksite_id,0));$old3$,$new3$ connected:=site_owner<>card.organization_id;
 IF connected THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||card.worksite_id,0));
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||card.worksite_id,0));
 IF connected AND NOT timeax_core.connected_nfc_site(card.worksite_id,card.organization_id,true) THEN RETURN NULL; END IF;$new3$);
 IF cardinality(string_to_array(def,$old4$  AND g.valid_from<=coalesce(running.start_at,at_time) AND (g.valid_until IS NULL OR at_time<g.valid_until) FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;

 IF p_cmd='reserve' THEN$old4$))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar scope marker 5'; END IF;
 def:=replace(def,$old4$  AND g.valid_from<=coalesce(running.start_at,at_time) AND (g.valid_until IS NULL OR at_time<g.valid_until) FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;

 IF p_cmd='reserve' THEN$old4$,$new4$  AND g.valid_from<=CASE WHEN connected THEN date_trunc('minute',coalesce(running.start_at,at_time)) ELSE coalesce(running.start_at,at_time) END
  AND (g.valid_until IS NULL OR at_time<g.valid_until) FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF connected THEN
  -- The grant alone is insufficient: this worker must have an approved placement
  -- in this factory, and the same approval must already cover the original tap.
  SELECT p.id INTO placement_id FROM timeax_core.factory_worker_placements p
   WHERE p.worksite_id=card.worksite_id AND p.agency_id=card.organization_id AND p.membership_id=member_id
    AND p.state='approved' AND p.starts_at<=date_trunc('minute',coalesce(running.start_at,at_time))
   FOR SHARE OF p;
  IF NOT FOUND OR NOT COALESCE((
   SELECT e.action='approve-placement' AND e.created_at<=coalesce(running.start_at,at_time)
   FROM timeax_core.factory_timecard_events e
   WHERE e.worksite_id=card.worksite_id AND e.result->>'id'=placement_id::text
    AND e.action IN ('approve-placement','revoke-placement')
   ORDER BY e.created_at DESC,e.id DESC LIMIT 1
  ),false) THEN RETURN NULL; END IF;
  IF timeax_core.factory_receipt_locks_shift(card.worksite_id,card.organization_id,
      (coalesce(running.start_at,at_time) AT TIME ZONE 'Europe/Warsaw')::date,NULL::uuid)
    OR timeax_core.factory_receipt_locks_shift(card.worksite_id,card.organization_id,
      (at_time AT TIME ZONE 'Europe/Warsaw')::date,NULL::uuid)
  THEN RETURN NULL; END IF;
 END IF;

 IF p_cmd='reserve' THEN$new4$);
 IF cardinality(string_to_array(def,$old5$ IF EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=card.worksite_id
  AND c.organization_id=card.organization_id AND c.date_from<=end_day AND c.date_to>=workday) THEN RETURN NULL; END IF;$old5$))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar scope marker 6'; END IF;
 def:=replace(def,$old5$ IF EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=card.worksite_id
  AND c.organization_id=card.organization_id AND c.date_from<=end_day AND c.date_to>=workday) THEN RETURN NULL; END IF;$old5$,$new5$ IF NOT connected AND EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=card.worksite_id
  AND c.organization_id=card.organization_id AND c.date_from<=end_day AND c.date_to>=workday) THEN RETURN NULL; END IF;$new5$);
 IF cardinality(string_to_array(def,$old6$  BEGIN
   plan_proposal:=timeax_core.nfc_plan_proposal$old6$))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar scope marker 7'; END IF;
 def:=replace(def,$old6$  BEGIN
   plan_proposal:=timeax_core.nfc_plan_proposal$old6$,$new6$  IF NOT connected THEN BEGIN
   plan_proposal:=timeax_core.nfc_plan_proposal$new6$);
 IF cardinality(string_to_array(def,$old7$   plan_proposal:=NULL;
  END;
  payload$old7$))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar scope marker 8'; END IF;
 def:=replace(def,$old7$   plan_proposal:=NULL;
  END;
  payload$old7$,$new7$   plan_proposal:=NULL;
  END; END IF;
  payload$new7$);
 IF cardinality(string_to_array(def,$old8$ INSERT INTO timeax_core.timecard_shifts(organization_id,worksite_id,membership_id,local_date,start_at,end_at,data)
  VALUES(card.organization_id,card.worksite_id,member_id,workday,started,finished,payload) RETURNING id INTO shift_id;
 INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason)
  VALUES(shift_id,1,actor_id,event_id,
   jsonb_build_object('source','nfc-stationary-web','cardId',card.id,'startObservedAt',running.start_at,'endObservedAt',at_time,'presenceVerified',false)
    ||CASE WHEN nfc_taps IS NOT NULL THEN jsonb_build_object('nfcTaps',nfc_taps) ELSE '{}'::jsonb END
    ||CASE WHEN plan_proposal IS NOT NULL THEN jsonb_build_object('nfcPlanProposal',plan_proposal) ELSE '{}'::jsonb END,
   payload,'created through stationary NFC');
$old8$))<>2
 THEN RAISE EXCEPTION 'Unexpected nfc_calendar scope marker 9'; END IF;
 def:=replace(def,$old8$ INSERT INTO timeax_core.timecard_shifts(organization_id,worksite_id,membership_id,local_date,start_at,end_at,data)
  VALUES(card.organization_id,card.worksite_id,member_id,workday,started,finished,payload) RETURNING id INTO shift_id;
 INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason)
  VALUES(shift_id,1,actor_id,event_id,
   jsonb_build_object('source','nfc-stationary-web','cardId',card.id,'startObservedAt',running.start_at,'endObservedAt',at_time,'presenceVerified',false)
    ||CASE WHEN nfc_taps IS NOT NULL THEN jsonb_build_object('nfcTaps',nfc_taps) ELSE '{}'::jsonb END
    ||CASE WHEN plan_proposal IS NOT NULL THEN jsonb_build_object('nfcPlanProposal',plan_proposal) ELSE '{}'::jsonb END,
   payload,'created through stationary NFC');
$old8$,$new8$ IF connected THEN
  created_time:=clock_timestamp();
  INSERT INTO timeax_core.factory_timecard_shifts(worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision,created_at)
   VALUES(card.worksite_id,card.organization_id,member_id,workday,started,finished,payload,'self','needs-review',1,created_time)
   RETURNING id INTO shift_id;
  audit_input:=jsonb_build_object('source','nfc-stationary-web','cardId',card.id,
    'startObservedAt',running.start_at,'endObservedAt',at_time,'presenceVerified',false)
    ||CASE WHEN nfc_taps IS NOT NULL THEN jsonb_build_object('nfcTaps',nfc_taps) ELSE '{}'::jsonb END;
  INSERT INTO timeax_core.factory_timecard_events(worksite_id,shift_id,actor_identity,operation_id,action,input,result,before_record,after_record)
   VALUES(card.worksite_id,shift_id,actor_id,event_id,'create',audit_input,
    jsonb_build_object('id',shift_id,'revision',1,'state','needs-review'),NULL,
    jsonb_build_object('id',shift_id,'worksite_id',card.worksite_id,'agency_id',card.organization_id,'membership_id',member_id,
      'local_date',workday,'start_at',started,'end_at',finished,'data',payload,'source','self','state','needs-review','revision',1,'created_at',created_time));
 ELSE
 INSERT INTO timeax_core.timecard_shifts(organization_id,worksite_id,membership_id,local_date,start_at,end_at,data)
  VALUES(card.organization_id,card.worksite_id,member_id,workday,started,finished,payload) RETURNING id INTO shift_id;
 INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason)
  VALUES(shift_id,1,actor_id,event_id,
   jsonb_build_object('source','nfc-stationary-web','cardId',card.id,'startObservedAt',running.start_at,'endObservedAt',at_time,'presenceVerified',false)
    ||CASE WHEN nfc_taps IS NOT NULL THEN jsonb_build_object('nfcTaps',nfc_taps) ELSE '{}'::jsonb END
    ||CASE WHEN plan_proposal IS NOT NULL THEN jsonb_build_object('nfcPlanProposal',plan_proposal) ELSE '{}'::jsonb END,
   payload,'created through stationary NFC');
 END IF;
$new8$);
 EXECUTE def;
END
$alter$;
RESET ROLE;

DO $alter$
DECLARE
 fn constant regprocedure:='timeax_core.require_ready_stationary_card()'::regprocedure;
 def text:=pg_get_functiondef(fn);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>current_user
   OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'1d2e9431a612eb207f1d37cbab7927359a0ad9829fc9b441fb19fa23998bfd8b'
 THEN RAISE EXCEPTION 'Unexpected reviewed require_ready_stationary_card definition'; END IF;
 IF cardinality(string_to_array(def,$old0$JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.owner_organization_id=c.organization_id AND w.active$old0$))<>2
 THEN RAISE EXCEPTION 'Unexpected require_ready_stationary_card scope marker 1'; END IF;
 def:=replace(def,$old0$JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.owner_organization_id=c.organization_id AND w.active$old0$,$new0$JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.active
   AND (w.owner_organization_id=c.organization_id OR (
    EXISTS(SELECT 1 FROM timeax_core.nfc_stationary_key_envelopes k WHERE k.card_id=c.id)
    AND timeax_core.connected_nfc_site(c.worksite_id,c.organization_id,true)
   ))$new0$);
 EXECUTE def;
END
$alter$;

SET LOCAL ROLE timeax_stationary_registry_owner;
DO $alter$
DECLARE
 fn constant regprocedure:='timeax_api.stationary_active_envelope(text)'::regprocedure;
 def text:=pg_get_functiondef(fn);
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>current_user
   OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'37b36cdb6ee273b93eef493ef74174f0b31e5aa7e9a00b0230f488790d94ffed'
   OR cardinality(string_to_array(def,$old$JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.owner_organization_id=c.organization_id AND w.active$old$))<>2
 THEN RAISE EXCEPTION 'Unexpected reviewed stationary card lookup definition'; END IF;
 EXECUTE replace(def,$old$JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.owner_organization_id=c.organization_id AND w.active$old$,$new$JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.active
  AND (w.owner_organization_id=c.organization_id OR timeax_core.connected_nfc_site(c.worksite_id,c.organization_id,false))$new$);
END
$alter$;
RESET ROLE;
DO $lease$
DECLARE old record;
BEGIN
 FOR old IN SELECT * FROM pg_temp.connected_nfc_runtime_lease LOOP
  IF NOT old.had_create THEN EXECUTE format('REVOKE CREATE ON SCHEMA timeax_api FROM %I',old.rolname); END IF;
  IF old.admin_option IS NULL THEN
   EXECUTE format('REVOKE %I FROM postgres GRANTED BY postgres',old.rolname);
  ELSE
   EXECUTE format('GRANT %I TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
    old.rolname,old.admin_option::text,old.inherit_option::text,old.set_option::text);
  END IF;
 END LOOP;
END
$lease$;
COMMIT;
