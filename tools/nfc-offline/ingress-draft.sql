-- ISOLATED CANDIDATE. Do not apply without reviewing exact live ownership,
-- grants/RLS, online reserve hook, card epoch lifecycle and review writer.
-- Additive ingress only; never writes hours or changes an existing shift.
CREATE FUNCTION timeax_api.nfc_offline_ingress(p_issuer text,p_subject uuid,p_session text,p_cmd text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; member_id uuid; site_owner uuid; card timeax_core.nfc_calendar_cards%ROWTYPE;
 own_factory boolean; connected boolean; at_time timestamptz:=clock_timestamp(); observed timestamptz; issued timestamptz; placement_id uuid;
 counter_value integer; event_id uuid; selected_card uuid;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR
    COALESCE(p_session,'') !~ '^[0-9a-f]{64}$' OR COALESCE(p_cmd,'') NOT IN ('prepare','submit') OR
    jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>512 THEN RETURN NULL; END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i
 JOIN timeax_core.identity_issuers ii ON ii.issuer=i.issuer
 JOIN timeax_core.web_sessions ws ON ws.subject=p_subject AND ws.token_digest=p_session
 WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active AND ii.active AND ws.expires_at>at_time FOR SHARE OF i,ii,ws;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM timeax_core.worker_terms_receipts r WHERE r.user_id=p_subject AND r.document_version='2026-11-27'
 AND r.document_sha256='fb3399d1d8a5a9334310091bc247b810e189bbd92a7b2b682be890c099f2559e' FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_cmd='prepare' THEN
  IF p_input<>'{}'::jsonb THEN RETURN NULL; END IF;
  -- Only prepare on users with at least one current exact eligible NFC site.
  -- The signed preparation ticket is not a site grant: submit repeats checks.
  RETURN jsonb_build_object('eligible',EXISTS(
   SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id
   JOIN timeax_core.worksite_membership_grants g ON g.organization_id=o.id AND g.membership_id=m.id AND g.state='active'
   JOIN timeax_core.nfc_calendar_cards c ON c.organization_id=o.id AND c.worksite_id=g.worksite_id AND c.active AND c.direct_calendar
   JOIN timeax_core.nfc_offline_epochs e ON e.card_id=c.id AND e.generation=c.verified_at AND e.disabled_at IS NULL
   JOIN timeax_core.worksites w ON w.id=c.worksite_id AND w.active
   WHERE m.identity_id=actor AND m.role='worker' AND m.state='active' AND o.state='active' AND g.valid_from<=at_time AND (g.valid_until IS NULL OR g.valid_until>at_time)
   AND ((o.kind='factory' AND w.owner_organization_id=o.id AND EXISTS(SELECT 1 FROM timeax_core.factory_own_staff_nfc_sites p WHERE p.factory_id=o.id AND p.worksite_id=w.id AND p.enabled))
    OR (o.kind='agency' AND EXISTS(SELECT 1 FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=o.id AND p.worksite_id=w.id AND p.planned_time_mode='nfc_stationary')
     AND (w.owner_organization_id=o.id OR (timeax_core.connected_nfc_site(w.id,o.id,true) AND EXISTS(
      SELECT 1 FROM timeax_core.factory_worker_placements fp WHERE fp.worksite_id=w.id AND fp.agency_id=o.id AND fp.membership_id=m.id AND fp.state='approved' AND fp.starts_at<=at_time)))))));
 END IF;
 IF NOT(p_input ?& ARRAY['id','cardId','counter','tapDigest','action','observedAt','issuedAt']) OR
   (p_input-ARRAY['id','cardId','counter','tapDigest','action','observedAt','issuedAt'])<>'{}'::jsonb OR
   coalesce(p_input->>'tapDigest','') !~ '^[0-9a-f]{64}$' OR coalesce(p_input->>'action','') NOT IN ('start','end') OR
   jsonb_typeof(p_input->'counter') IS DISTINCT FROM 'number' OR p_input->>'counter' !~ '^[1-9][0-9]{0,7}$' OR
   jsonb_typeof(p_input->'observedAt') IS DISTINCT FROM 'number' OR p_input->>'observedAt' !~ '^[0-9]{13}$' OR
   jsonb_typeof(p_input->'issuedAt') IS DISTINCT FROM 'number' OR p_input->>'issuedAt' !~ '^[0-9]{13}$' THEN RETURN NULL; END IF;
 BEGIN
  event_id:=(p_input->>'id')::uuid;selected_card:=(p_input->>'cardId')::uuid;counter_value:=(p_input->>'counter')::integer;
  observed:=to_timestamp((p_input->>'observedAt')::double precision/1000);issued:=to_timestamp((p_input->>'issuedAt')::double precision/1000);
 EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR datetime_field_overflow THEN RETURN NULL; END;
 IF event_id IS NULL OR selected_card IS NULL OR counter_value>16777215 OR observed>at_time+interval '60 seconds' OR observed<at_time-interval '7 days' THEN RETURN NULL; END IF;
 SELECT c.* INTO card FROM timeax_core.nfc_calendar_cards c WHERE c.id=selected_card AND c.active AND c.direct_calendar AND c.verified_at IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT o.kind='factory' INTO own_factory FROM timeax_core.organizations o WHERE o.id=card.organization_id;
 IF own_factory THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-own-staff/'||card.organization_id,0)); END IF;
 SELECT m.id,w.owner_organization_id INTO member_id,site_owner FROM timeax_core.memberships m
 JOIN timeax_core.organizations o ON o.id=m.organization_id
 JOIN timeax_core.worksites w ON w.id=card.worksite_id AND (w.owner_organization_id=o.id OR (NOT own_factory AND timeax_core.connected_nfc_site(w.id,o.id,false)))
 WHERE m.organization_id=card.organization_id AND m.identity_id=actor AND m.role='worker' AND m.state='active'
 AND o.kind=CASE WHEN own_factory THEN 'factory' ELSE 'agency' END AND o.state='active' AND w.active FOR SHARE OF m,o,w;
 IF NOT FOUND THEN RETURN NULL; END IF;
 connected:=site_owner<>card.organization_id;
 IF connected THEN PERFORM pg_advisory_xact_lock(hashtextextended('factory-timecards-site/'||card.worksite_id,0)); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||card.worksite_id,0));
 IF connected AND NOT timeax_core.connected_nfc_site(card.worksite_id,card.organization_id,true) THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||member_id,0));
 -- Exact current mode and historical assignment at the claimed capture time.
 -- An ended grant can be submitted only while its membership remains active;
 -- canonical review must recheck overlap and closed periods separately.
 IF own_factory THEN
  PERFORM 1 FROM timeax_core.factory_own_staff_nfc_sites p WHERE p.factory_id=card.organization_id AND p.worksite_id=card.worksite_id AND p.enabled;
 ELSE
  PERFORM 1 FROM timeax_core.agency_worksite_preferences p WHERE p.organization_id=card.organization_id AND p.worksite_id=card.worksite_id AND p.planned_time_mode='nfc_stationary' FOR SHARE;
 END IF;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM timeax_core.worksite_membership_grants g WHERE g.organization_id=card.organization_id AND g.worksite_id=card.worksite_id AND g.membership_id=member_id AND g.state='active'
 AND g.valid_from<=observed AND (g.valid_until IS NULL OR observed<g.valid_until) FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF connected THEN
  SELECT p.id INTO placement_id FROM timeax_core.factory_worker_placements p WHERE p.worksite_id=card.worksite_id AND p.agency_id=card.organization_id AND p.membership_id=member_id AND p.state='approved' AND p.starts_at<=date_trunc('minute',observed) FOR SHARE OF p;
  IF NOT FOUND OR NOT COALESCE((SELECT e.action='approve-placement' AND e.created_at<=observed FROM timeax_core.factory_timecard_events e WHERE e.worksite_id=card.worksite_id AND e.result->>'id'=placement_id::text AND e.action IN ('approve-placement','revoke-placement') ORDER BY e.created_at DESC,e.id DESC LIMIT 1),false) THEN RETURN NULL; END IF;
 END IF;
 RETURN timeax_core.nfc_offline_enqueue_verified(event_id,card.id,counter_value,member_id,card.organization_id,card.worksite_id,actor,p_input->>'tapDigest',p_input->>'action',observed,issued);
END $$;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb) FROM PUBLIC;
-- Production ownership and bridge-only EXECUTE grants must be reviewed first.
