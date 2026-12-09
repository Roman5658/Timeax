-- Owner-only one-time fixture cohort reset. Installation does not opt in or delete.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE timeax_core.admin_reset_cohort_marker (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 cohort_id uuid NOT NULL UNIQUE,
 targets jsonb NOT NULL,
 expected jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 nfc_recovery_verified_at timestamptz,
 CHECK (expires_at>created_at AND expires_at<=created_at+interval '60 minutes')
);
ALTER TABLE timeax_core.admin_reset_cohort_marker ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.admin_reset_cohort_marker FROM PUBLIC, anon, authenticated, service_role, timeax_account_admin_login;

CREATE FUNCTION timeax_core.admin_reset_cohort(p_mode text,p_revision text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog', 'pg_temp'
AS $cohort$
DECLARE
 v_issuer constant text:='https://rohgpgogsdtiltbocdao.supabase.co/auth/v1';
 job timeax_core.admin_reset_cohort_marker%ROWTYPE;
 a uuid[]; ii uuid[]; mm uuid[]; ww uuid[]; cards uuid[]; ss uuid[];
 a_agency uuid; a_factory uuid; a_reviewer uuid; i_reviewer uuid; i_factory uuid;
 o_agency uuid; o_factory uuid; c uuid; v_site uuid; placement uuid;
 v_impact jsonb; rev text; item record; result jsonb; args jsonb; target_count integer;
 v_ids jsonb; v_accounts jsonb;
BEGIN
 IF current_user<>'postgres' OR session_user<>'timeax_account_admin_login'
   OR p_mode IS NULL OR p_mode NOT IN ('preview','apply')
   OR (p_mode='preview' AND p_revision IS NOT NULL)
   OR (p_mode='apply' AND NOT coalesce(p_revision~'^[0-9a-f]{64}$',false))
 THEN RAISE EXCEPTION 'Cohort reset denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO job FROM timeax_core.admin_reset_cohort_marker WHERE singleton;
 IF NOT FOUND OR job.expires_at<=clock_timestamp() THEN RETURN jsonb_build_object('state','not-enabled'); END IF;
 IF p_mode='apply' THEN
   SET LOCAL lock_timeout='3s';
   SELECT * INTO job FROM timeax_core.admin_reset_cohort_marker WHERE singleton FOR UPDATE;
   IF NOT FOUND OR job.expires_at<=clock_timestamp() THEN RETURN jsonb_build_object('state','changed'); END IF;
   FOR item IN SELECT (t->>'id')::uuid AS id FROM jsonb_array_elements(job.targets) t ORDER BY 1 LOOP
     PERFORM pg_advisory_xact_lock(hashtextextended(v_issuer||'/'||item.id::text,0));
   END LOOP;
   LOCK TABLE timeax_core.admin_reset_cohort_marker,timeax_core.identities,timeax_core.memberships,timeax_core.organizations,
     timeax_core.self_service_agencies,timeax_core.factory_registration_requests,timeax_core.registration_reviewers,
     timeax_core.factory_authority_reviewers,timeax_core.worksites,timeax_core.factory_connection_requests,
     timeax_core.factory_worker_placements,timeax_core.agency_factory_connection_invitations,
     timeax_core.worksite_membership_grants,timeax_core.worksite_organization_grants,
     timeax_core.agency_worksite_grant_history,timeax_core.agency_worksite_preferences,
     timeax_core.timecard_shifts,timeax_core.factory_timecard_shifts,timeax_core.internal_timecards,
     timeax_core.received_factory_timecards,timeax_core.payroll_publications,timeax_core.payroll_drafts,
     timeax_core.personal_received_payslips,timeax_core.nfc_calendar_cards,timeax_core.nfc_calendar_offers,
     timeax_core.nfc_calendar_open,timeax_core.nfc_stationary_enrollment,timeax_core.nfc_stationary_key_envelopes,
     timeax_core.nfc_site_plan_windows,auth.users IN SHARE ROW EXCLUSIVE MODE;
 END IF;

 IF jsonb_typeof(job.targets) IS DISTINCT FROM 'array' OR jsonb_array_length(job.targets)<>5
   OR EXISTS(SELECT 1 FROM jsonb_array_elements(job.targets) t
     WHERE jsonb_typeof(t) IS DISTINCT FROM 'object' OR NOT (t ?& ARRAY['id','email','kind'])
       OR (t - ARRAY['id','email','kind'])<>'{}'::jsonb
       OR NOT coalesce(t->>'kind' IN ('worker','agency','factory','reviewer'),false)
       OR NOT coalesce(t->>'id'~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$',false)
       OR NOT coalesce(length(t->>'email') BETWEEN 3 AND 254 AND t->>'email'=lower(btrim(t->>'email')),false))
 THEN RETURN jsonb_build_object('state','blocked'); END IF;

 SELECT count(*),array_agg(u.id ORDER BY u.id),array_agg(i.id ORDER BY i.id),jsonb_agg(u.id ORDER BY u.id),
        jsonb_agg(jsonb_build_object('email',u.email,'kind',t.kind) ORDER BY t.kind,u.email)
 INTO target_count,a,ii,v_ids,v_accounts
 FROM jsonb_to_recordset(job.targets) t(id uuid,email text,kind text)
 JOIN auth.users u ON u.id=t.id AND lower(u.email)=t.email AND u.deleted_at IS NULL
      AND u.email_confirmed_at IS NOT NULL AND u.is_super_admin IS DISTINCT FROM true
 JOIN timeax_core.identities i ON i.issuer=v_issuer AND i.subject=u.id::text AND i.active;
 IF target_count<>5 OR (SELECT count(DISTINCT x) FROM unnest(a) x)<>5
   OR (SELECT count(DISTINCT t->>'email') FROM jsonb_array_elements(job.targets) t)<>5
   OR (SELECT count(*) FROM jsonb_array_elements(job.targets) t WHERE t->>'kind'='worker')<>2
   OR (SELECT count(DISTINCT t->>'kind') FROM jsonb_array_elements(job.targets) t)<>4
 THEN RETURN jsonb_build_object('state','changed'); END IF;

 SELECT (t->>'id')::uuid INTO STRICT a_agency FROM jsonb_array_elements(job.targets) t WHERE t->>'kind'='agency';
 SELECT (t->>'id')::uuid INTO STRICT a_factory FROM jsonb_array_elements(job.targets) t WHERE t->>'kind'='factory';
 SELECT (t->>'id')::uuid INTO STRICT a_reviewer FROM jsonb_array_elements(job.targets) t WHERE t->>'kind'='reviewer';
 SELECT id INTO STRICT i_reviewer FROM timeax_core.identities WHERE issuer=v_issuer AND subject=a_reviewer::text;
 SELECT id INTO STRICT i_factory FROM timeax_core.identities WHERE issuer=v_issuer AND subject=a_factory::text;
 SELECT s.organization_id INTO STRICT o_agency FROM timeax_core.self_service_agencies s
 JOIN timeax_core.identities i ON i.id=s.identity_id AND i.issuer=v_issuer AND i.subject=a_agency::text;
 SELECT p.organization_id INTO STRICT o_factory FROM timeax_core.factory_registration_requests p
 WHERE p.identity_id=i_factory AND p.state='approved' AND p.reviewed_by=i_reviewer;

 -- Every membership of either workspace must belong to this cohort in its expected role.
 IF o_factory=o_agency OR NOT EXISTS(SELECT 1 FROM timeax_core.organizations WHERE id=o_factory AND kind='factory')
   OR NOT EXISTS(SELECT 1 FROM timeax_core.organizations WHERE id=o_agency AND kind='agency')
   OR NOT EXISTS(SELECT 1 FROM timeax_core.factory_authority_reviewers WHERE identity_id=i_reviewer AND active)
   OR EXISTS(SELECT 1 FROM timeax_core.factory_authority_reviewers WHERE identity_id=ANY(ii) AND identity_id<>i_reviewer)
   OR EXISTS(SELECT 1 FROM timeax_core.registration_reviewers WHERE identity_id=ANY(ii))
   OR EXISTS(SELECT 1 FROM timeax_core.factory_registration_requests
      WHERE reviewed_by=i_reviewer AND (organization_id IS DISTINCT FROM o_factory OR identity_id IS DISTINCT FROM i_factory))
   OR EXISTS(SELECT 1 FROM timeax_owner_qa.grants WHERE issuer=v_issuer AND subject=ANY(ARRAY(SELECT x::text FROM unnest(a) x)) AND revoked_at IS NULL)
   OR EXISTS(SELECT 1 FROM storage.objects WHERE owner=ANY(a) OR owner_id=ANY(ARRAY(SELECT x::text FROM unnest(a) x)))
   OR EXISTS(SELECT 1 FROM timeax_core.memberships m
      LEFT JOIN timeax_core.identities i ON i.id=m.identity_id AND i.issuer=v_issuer
      LEFT JOIN jsonb_to_recordset(job.targets) t(id uuid,email text,kind text) ON t.id::text=i.subject
      WHERE (m.identity_id=ANY(ii) OR m.organization_id IN(o_agency,o_factory))
        AND NOT coalesce((t.kind='factory' AND m.role='factory_admin' AND m.organization_id=o_factory)
          OR (t.kind='agency' AND m.role='agency_admin' AND m.organization_id=o_agency)
          OR (t.kind='worker' AND m.role='worker' AND m.organization_id IN(o_agency,o_factory)),false))
 THEN RETURN jsonb_build_object('state','blocked'); END IF;
 SELECT ARRAY(SELECT id FROM timeax_core.memberships WHERE identity_id=ANY(ii) ORDER BY id),
        ARRAY(SELECT id FROM timeax_core.worksites WHERE owner_organization_id IN(o_agency,o_factory) ORDER BY id)
 INTO mm,ww;
 SELECT id,worksite_id INTO STRICT c,v_site FROM timeax_core.factory_connection_requests
 WHERE factory_id=o_factory AND agency_id=o_agency AND worksite_id=ANY(ww) AND requested_by=ANY(mm)
       AND decided_by=ANY(mm) AND state IN ('active','revoked');
 SELECT id INTO STRICT placement FROM timeax_core.factory_worker_placements
 WHERE worksite_id=v_site AND agency_id=o_agency AND membership_id=ANY(mm);
 SELECT ARRAY(SELECT id FROM timeax_core.nfc_calendar_cards
              WHERE organization_id IN(o_agency,o_factory) AND worksite_id=ANY(ww) ORDER BY id),
        ARRAY(SELECT id FROM timeax_core.timecard_shifts
              WHERE organization_id IN(o_agency,o_factory) AND membership_id=ANY(mm) AND worksite_id=ANY(ww) ORDER BY id)
 INTO cards,ss;
 -- Fail closed on linked data that the cohort doesn't own and on undocumented delete effects.
 IF NOT EXISTS(SELECT 1 FROM timeax_core.worksites WHERE id=v_site AND owner_organization_id=o_factory)
 OR EXISTS(SELECT 1 FROM timeax_core.timecard_shifts WHERE
   (organization_id IN(o_agency,o_factory) OR membership_id=ANY(mm) OR worksite_id=ANY(ww)) AND NOT(id=ANY(ss)))
 OR EXISTS(SELECT 1 FROM timeax_core.factory_timecard_shifts
   WHERE agency_id IN(o_agency,o_factory) OR membership_id=ANY(mm) OR worksite_id=ANY(ww))
 OR EXISTS(SELECT 1 FROM timeax_core.internal_timecards WHERE organization_id IN(o_agency,o_factory) OR worksite_id=ANY(ww) OR created_by=ANY(ii))
 OR EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards WHERE agency_id IN(o_agency,o_factory) OR worksite_id=ANY(ww) OR created_by=ANY(ii))
 OR EXISTS(SELECT 1 FROM timeax_core.personal_received_payslips WHERE agency_id IN(o_agency,o_factory) OR worker_identity_id=ANY(ii))
 OR EXISTS(SELECT 1 FROM timeax_core.payroll_publications p JOIN timeax_core.payroll_drafts d ON d.id=p.id WHERE d.agency_id IN(o_agency,o_factory))
 OR EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_cards WHERE
   (organization_id IN(o_agency,o_factory) OR worksite_id=ANY(ww)) AND NOT(id=ANY(cards)))
 OR EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_open WHERE card_id=ANY(cards) OR membership_id=ANY(mm))
 OR EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_offers WHERE (card_id=ANY(cards))<>(membership_id=ANY(mm)))
 OR EXISTS(SELECT 1 FROM timeax_core.nfc_stationary_enrollment WHERE (card_id=ANY(cards))<>(owner_identity_id=ANY(ii)))
 OR EXISTS(SELECT 1 FROM timeax_core.agency_factory_connection_invitations q WHERE q.connection_id=c
           AND (q.agency_id<>o_agency OR (q.registration_request_id IS NOT NULL AND NOT EXISTS(
             SELECT 1 FROM timeax_core.factory_registration_requests f WHERE f.id=q.registration_request_id
               AND f.identity_id=i_factory AND f.organization_id=o_factory))))
 OR EXISTS(SELECT 1 FROM pg_constraint k WHERE k.contype='f' AND k.confdeltype IN ('c','n','d')
   AND k.confrelid=ANY(ARRAY[
   'timeax_core.nfc_calendar_cards','timeax_core.nfc_calendar_offers','timeax_core.nfc_stationary_key_envelopes','timeax_core.nfc_stationary_enrollment',
   'timeax_core.nfc_site_plan_windows','timeax_core.factory_worker_placements','timeax_core.factory_connection_requests',
   'timeax_core.agency_factory_connection_invitations','timeax_core.worksite_membership_grants','timeax_core.worksite_organization_grants',
   'timeax_core.agency_worksite_grant_history','timeax_core.agency_worksite_preferences','timeax_core.factory_authority_reviewers']::regclass[]))
 THEN RETURN jsonb_build_object('state','blocked'); END IF;
 v_impact:=jsonb_build_object('accounts',cardinality(a),'organizations',2,'shifts',cardinality(ss),'activeCards',
   (SELECT count(*) FROM timeax_core.nfc_calendar_cards WHERE id=ANY(cards) AND active),
   'cardRecords',cardinality(cards),'connections',1,'placements',1);
 IF job.expected IS DISTINCT FROM v_impact THEN RETURN jsonb_build_object('state','changed'); END IF;
 rev:=encode(sha256(convert_to(jsonb_build_array(job.cohort_id,job.targets,job.expected,job.expires_at,
   a,ii,mm,ww,cards,ss,o_agency,o_factory,c,v_site,placement,job.nfc_recovery_verified_at,
   (SELECT jsonb_agg(encode(sha256(convert_to(to_jsonb(s)::text,'UTF8')),'hex') ORDER BY s.id) FROM timeax_core.timecard_shifts s WHERE s.id=ANY(ss)),
   (SELECT jsonb_agg(to_jsonb(k) ORDER BY k.id) FROM timeax_core.nfc_calendar_cards k WHERE k.id=ANY(cards)),
   (SELECT to_jsonb(f) FROM timeax_core.factory_connection_requests f WHERE f.id=c),
   (SELECT to_jsonb(p) FROM timeax_core.factory_worker_placements p WHERE p.id=placement))::text,'UTF8')),'hex');
 IF p_mode='preview' THEN RETURN jsonb_build_object('state','preview','revision',rev,'impact',v_impact,'accounts',v_accounts,
   'nfcRecoveryRequired',cardinality(cards)>0 AND (job.nfc_recovery_verified_at IS NULL OR job.nfc_recovery_verified_at>clock_timestamp())); END IF;
 IF cardinality(cards)>0 AND (job.nfc_recovery_verified_at IS NULL OR job.nfc_recovery_verified_at>clock_timestamp()) THEN
   RETURN jsonb_build_object('state','blocked'); END IF;
 IF p_revision IS DISTINCT FROM rev OR job.expires_at<=clock_timestamp() THEN
   RETURN jsonb_build_object('state','changed'); END IF;

 -- Only the cross-edge and NFC dependency records common to the approved fixture accounts
 -- are detached here. Existing individual resets then recheck every remaining scope.
 DELETE FROM timeax_core.nfc_calendar_offers WHERE card_id=ANY(cards) AND membership_id=ANY(mm);
 DELETE FROM timeax_core.nfc_stationary_key_envelopes WHERE card_id=ANY(cards);
 DELETE FROM timeax_core.nfc_stationary_enrollment WHERE card_id=ANY(cards) AND owner_identity_id=ANY(ii);
 DELETE FROM timeax_core.nfc_site_plan_windows WHERE organization_id IN(o_agency,o_factory) AND worksite_id=ANY(ww);
 DELETE FROM timeax_core.nfc_calendar_cards WHERE id=ANY(cards) AND organization_id IN(o_agency,o_factory);
 DELETE FROM timeax_core.agency_worksite_grant_history WHERE organization_id=o_agency AND worksite_id=v_site AND membership_id=ANY(mm);
 DELETE FROM timeax_core.agency_worksite_preferences WHERE organization_id=o_agency AND worksite_id=v_site;
 DELETE FROM timeax_core.worksite_membership_grants WHERE organization_id=o_agency AND worksite_id=v_site AND membership_id=ANY(mm);
 DELETE FROM timeax_core.factory_worker_placements WHERE id=placement AND worksite_id=v_site AND agency_id=o_agency AND membership_id=ANY(mm);
 DELETE FROM timeax_core.agency_factory_connection_invitations WHERE connection_id=c AND agency_id=o_agency;
 DELETE FROM timeax_core.worksite_organization_grants WHERE owner_organization_id=o_factory AND organization_id=o_agency AND worksite_id=v_site;
 DELETE FROM timeax_core.factory_connection_requests WHERE id=c AND factory_id=o_factory AND agency_id=o_agency AND worksite_id=v_site;

 FOR item IN SELECT t.* FROM jsonb_to_recordset(job.targets) t(id uuid,email text,kind text) WHERE kind<>'reviewer'
               ORDER BY CASE kind WHEN 'worker' THEN 0 WHEN 'factory' THEN 1 ELSE 2 END,id LOOP
   result:=timeax_core.admin_account_reset_dispatch(item.id,NULL,NULL);
   IF result->>'state' IS DISTINCT FROM 'preview' OR NOT coalesce((result->>'id')::uuid=item.id,false)
     OR lower(result->>'email') IS DISTINCT FROM item.email
     OR result->>'scope' IS DISTINCT FROM 'test-'||item.kind THEN
      RAISE EXCEPTION 'Cohort guard blocked % preview (%)',item.kind,coalesce(result->>'reason',result->>'state','unknown') USING ERRCODE='P0001';
   END IF;
   args:=jsonb_build_object('email',result->>'email','revision',result#>>'{reset,revision}');
   IF item.kind<>'worker' THEN args:=args||jsonb_build_object('organizationId',result#>'{reset,organizationId}'); END IF;
   result:=timeax_core.admin_account_reset_dispatch(item.id,'delete-test-'||item.kind,args);
   IF result->>'state' IS DISTINCT FROM 'deleted' OR NOT coalesce((result->>'id')::uuid=item.id,false) THEN
     RAISE EXCEPTION 'Cohort guard blocked % reset (%)',item.kind,coalesce(result->>'reason',result->>'state','unknown') USING ERRCODE='P0001';
   END IF;
 END LOOP;

 DELETE FROM timeax_core.factory_authority_reviewers WHERE identity_id=i_reviewer;
 SELECT email INTO STRICT item FROM auth.users WHERE id=a_reviewer;
 result:=timeax_api.admin_accounts('delete',a_reviewer,item.email);
 IF result->>'state' IS DISTINCT FROM 'deleted' OR (result->>'id')::uuid IS DISTINCT FROM a_reviewer THEN
   RAISE EXCEPTION 'Cohort reviewer was not removed' USING ERRCODE='P0001'; END IF;
 SET CONSTRAINTS ALL IMMEDIATE;
 IF EXISTS(SELECT 1 FROM auth.users WHERE id=ANY(a))
   OR EXISTS(SELECT 1 FROM timeax_core.organizations WHERE id IN (o_agency,o_factory))
   OR EXISTS(SELECT 1 FROM timeax_core.nfc_calendar_cards WHERE id=ANY(cards))
 THEN RAISE EXCEPTION 'Incomplete fixture cohort reset' USING ERRCODE='P0001'; END IF;
 DELETE FROM timeax_core.admin_reset_cohort_marker WHERE singleton AND cohort_id=job.cohort_id;
 RETURN jsonb_build_object('state','deleted','ids',v_ids);
EXCEPTION WHEN no_data_found OR too_many_rows OR foreign_key_violation OR check_violation OR lock_not_available OR raise_exception THEN
 -- Returning from this exception block rolls back every write above, including the marker.
 RETURN jsonb_build_object('state','blocked');
END
$cohort$;
REVOKE ALL ON FUNCTION timeax_core.admin_reset_cohort(text,text) FROM PUBLIC, anon, authenticated, service_role, timeax_account_admin_login;

DO $pin$
DECLARE p constant regprocedure:='timeax_api.admin_accounts(text,uuid,text)'::regprocedure;
 d text:=pg_get_functiondef(p);
 marker constant text:=$old$  IF session_user <> 'timeax_account_admin_login'$old$;
BEGIN
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'a8c1d03771645b0bfe6ea13d0b67360aa614011aaab63f17d2e0610582eb9d81'
 OR (SELECT proowner FROM pg_proc WHERE oid=p)<>'postgres'::regrole
 OR (length(d)-length(replace(d,marker,'')))<>length(marker)
 THEN RAISE EXCEPTION 'Unexpected owner-admin definition; aborting fixture reset migration'; END IF;
 EXECUTE replace(d,marker,$new$  IF p_action IN ('preview-test-cohort','delete-test-cohort') THEN
    IF p_id IS NOT NULL THEN RAISE EXCEPTION 'Invalid owner cohort request' USING ERRCODE='22023'; END IF;
    RETURN timeax_core.admin_reset_cohort(CASE p_action WHEN 'preview-test-cohort' THEN 'preview' ELSE 'apply' END,p_email);
  END IF;
  IF session_user <> 'timeax_account_admin_login'$new$);
 IF encode(sha256(convert_to(pg_get_functiondef(p),'UTF8')),'hex')<>'db408f9185ad5b3e4ec1107890ee3ff78407521827835172a3e2a839a6d80607'
 THEN RAISE EXCEPTION 'Unexpected final owner-admin fixture reset fingerprint'; END IF;
END
$pin$;
COMMIT;