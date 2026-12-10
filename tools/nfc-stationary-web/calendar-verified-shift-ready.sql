-- Completed connected-factory NFC shifts are sendable without routine review
-- only when enrollment and both original scans produce trusted evidence.
-- Keep existing rows, permissions, raw scans, and all receipt locks unchanged.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $preflight$
BEGIN
 IF current_user<>'postgres'
  OR encode(sha256(convert_to(pg_get_functiondef('timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')
   <> '30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9'
  OR NOT EXISTS(
   SELECT 1 FROM pg_policy p WHERE p.polrelid='timeax_core.factory_timecard_shifts'::regclass
    AND p.polname='stationary_nfc_factory_shift_insert' AND p.polcmd='a' AND p.polpermissive
    AND p.polroles=ARRAY['timeax_nfc_calendar_owner'::regrole::oid] AND p.polqual IS NULL
    AND pg_get_expr(p.polwithcheck,p.polrelid)=
     $check$((source = 'self'::text) AND (state = 'needs-review'::text) AND (revision = 1))$check$
  ) THEN RAISE EXCEPTION 'Missing reviewed connected NFC dependencies'; END IF;
END
$preflight$;

-- This private INSERT policy also protects against allowing a ready row when
-- its trusted observations were not produced by the calendar function.
ALTER POLICY stationary_nfc_factory_shift_insert ON timeax_core.factory_timecard_shifts
 WITH CHECK (source='self' AND revision=1 AND (
  state='needs-review' OR (state='ready'
   AND jsonb_typeof(data->'nfcTaps')='object'
   AND jsonb_typeof(data->'nfcTaps'->'startAt')='string'
   AND jsonb_typeof(data->'nfcTaps'->'endAt')='string')
 ));

CREATE TEMP TABLE nfc_ready_runtime_lease ON COMMIT DROP AS
 SELECT has_schema_privilege(r.rolname,'timeax_api','CREATE') AS had_create,
    m.admin_option,m.inherit_option,m.set_option
 FROM pg_roles r LEFT JOIN pg_auth_members m
 ON m.roleid=r.oid AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole
 WHERE r.rolname='timeax_nfc_calendar_owner';
GRANT timeax_nfc_calendar_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner;

SET LOCAL ROLE timeax_nfc_calendar_owner;
DO $alter$
DECLARE
 fn constant regprocedure:='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'::regprocedure;
 def text:=pg_get_functiondef(fn);
 decl constant text:=$decl$ site_owner uuid; connected boolean; placement_id uuid; created_time timestamptz; audit_input jsonb;$decl$;
 old_branch constant text:=$old$ IF connected THEN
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
 ELSE$old$;
 new_branch constant text:=$new$ IF connected THEN
  created_time:=clock_timestamp();
  -- Only a normal completion with both original scan observations is ready.
  nfc_shift_state:=CASE WHEN nfc_taps IS NOT NULL THEN 'ready' ELSE 'needs-review' END;
  INSERT INTO timeax_core.factory_timecard_shifts(worksite_id,agency_id,membership_id,local_date,start_at,end_at,data,source,state,revision,created_at)
   VALUES(card.worksite_id,card.organization_id,member_id,workday,started,finished,payload,'self',nfc_shift_state,1,created_time)
   RETURNING id INTO shift_id;
  audit_input:=jsonb_build_object('source','nfc-stationary-web','cardId',card.id,
    'startObservedAt',running.start_at,'endObservedAt',at_time,'presenceVerified',false)
    ||CASE WHEN nfc_taps IS NOT NULL THEN jsonb_build_object('nfcTaps',nfc_taps) ELSE '{}'::jsonb END;
  INSERT INTO timeax_core.factory_timecard_events(worksite_id,shift_id,actor_identity,operation_id,action,input,result,before_record,after_record)
   VALUES(card.worksite_id,shift_id,actor_id,event_id,'create',audit_input,
    jsonb_build_object('id',shift_id,'revision',1,'state',nfc_shift_state),NULL,
    jsonb_build_object('id',shift_id,'worksite_id',card.worksite_id,'agency_id',card.organization_id,'membership_id',member_id,
      'local_date',workday,'start_at',started,'end_at',finished,'data',payload,'source','self','state',nfc_shift_state,'revision',1,'created_at',created_time));
 ELSE$new$;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=fn))<>current_user
   OR encode(sha256(convert_to(def,'UTF8')),'hex')<>'0cb9bff8158ec00a1d64e93039ab7267281e2c0265325e490287a203472b15b6'
   OR cardinality(string_to_array(def,decl))<>2 OR cardinality(string_to_array(def,old_branch))<>2
 THEN RAISE EXCEPTION 'Unexpected reviewed nfc_calendar definition'; END IF;
 EXECUTE replace(replace(def,decl,decl||' nfc_shift_state text;'),old_branch,new_branch);
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'474bf30eb37297509ad9e9bb2667708880ddfcb25391bc24f90c6634e05128f4'
 THEN RAISE EXCEPTION 'Unexpected updated nfc_calendar definition'; END IF;
END
$alter$;
RESET ROLE;

DO $lease$
DECLARE old record;
BEGIN
 SELECT * INTO STRICT old FROM pg_temp.nfc_ready_runtime_lease;
 IF NOT old.had_create THEN
  EXECUTE 'REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner';
 END IF;
 IF old.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_nfc_calendar_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_nfc_calendar_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
    old.admin_option::text,old.inherit_option::text,old.set_option::text);
 END IF;
END
$lease$;
COMMIT;
