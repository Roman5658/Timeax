-- ISOLATED candidate, grant execution only through reviewed bridge.
CREATE FUNCTION timeax_api.nfc_offline_status(p_issuer text,p_subject uuid,p_session text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR COALESCE(p_session,'')!~'^[a-f0-9]{64}$' OR
 jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR (p_input-'ids')<>'{}'::jsonb OR jsonb_typeof(p_input->'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'ids')>12 OR
 EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'ids') x WHERE jsonb_typeof(x) IS DISTINCT FROM 'string' OR trim(both '"' from x::text)!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$') THEN RETURN NULL;END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp() WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active;
 IF NOT FOUND THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('items',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'state',p.state)) FROM timeax_core.nfc_offline_pending p WHERE p.actor_identity=actor AND p.id IN (SELECT value::uuid FROM jsonb_array_elements_text(p_input->'ids'))),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_status(text,uuid,text,jsonb) FROM PUBLIC;

CREATE FUNCTION timeax_api.nfc_offline_review_list(p_issuer text,p_subject uuid,p_session text,p_org uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; member_id uuid; member_role text; admin boolean;
BEGIN
 IF session_user IS DISTINCT FROM 'timeax_timecards_login' OR p_issuer IS NULL OR p_subject IS NULL OR p_org IS NULL OR COALESCE(p_session,'') !~ '^[a-f0-9]{64}$' OR p_input IS DISTINCT FROM '{}'::jsonb THEN RETURN NULL;END IF;
 SELECT i.id INTO actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer AND j.active
 JOIN timeax_core.web_sessions w ON w.subject=p_subject AND w.token_digest=p_session AND w.expires_at>clock_timestamp() WHERE i.issuer=p_issuer AND i.subject=p_subject::text AND i.active;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT m.id,m.role INTO member_id,member_role FROM timeax_core.memberships m JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.state='active'
 WHERE m.identity_id=actor AND m.organization_id=p_org AND m.state='active' AND (m.role='worker' OR (o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin'));
 IF NOT FOUND THEN RETURN NULL;END IF;
 admin:=member_role IN ('agency_admin','factory_admin');
 RETURN jsonb_build_object('role',member_role,'pendingCount',(SELECT count(*) FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.state='pending_review' AND (admin OR p.membership_id=member_id)),
 'items',COALESCE((SELECT jsonb_agg(q.item ORDER BY q.sort_group,q.observed,q.id) FROM (
  SELECT p.id,p.observed_at observed,CASE WHEN p.state='pending_review' THEN 0 ELSE 1 END sort_group,jsonb_build_object('id',p.id,'memberId',p.membership_id,'siteId',p.worksite_id,'cardId',p.card_id,'generation',p.generation,'site',w.name,'action',p.action,'observedAt',p.observed_at,'state',p.state,'source','offline') item
   FROM timeax_core.nfc_offline_pending p JOIN timeax_core.worksites w ON w.id=p.worksite_id
   WHERE p.organization_id=p_org AND (admin OR p.membership_id=member_id) AND (p.state='pending_review' OR p.reviewed_at>clock_timestamp()-interval '7 days')
  UNION ALL
  SELECT x.id,x.start_at,0,jsonb_build_object('id',x.id,'memberId',x.membership_id,'siteId',c.worksite_id,'cardId',c.id,'generation',c.verified_at,'site',w.name,'action','start','observedAt',x.start_at,'state','pending_review','source','online')
   FROM timeax_core.nfc_calendar_open x JOIN timeax_core.nfc_calendar_cards c ON c.id=x.card_id AND c.organization_id=p_org JOIN timeax_core.worksites w ON w.id=c.worksite_id
   WHERE admin AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.membership_id=x.membership_id AND p.card_id=x.card_id AND p.action='end' AND p.state='pending_review' AND p.observed_at>x.start_at AND p.observed_at<=x.start_at+interval '24 hours')
  UNION ALL
  SELECT x.open_id,x.started_at,0,jsonb_build_object('id',x.open_id,'memberId',x.membership_id,'siteId',x.worksite_id,'cardId',c.id,'generation',c.verified_at,'site',w.name,'action','start','observedAt',x.started_at,'state','pending_review','source','online')
   FROM timeax_core.nfc_missing_ends x JOIN timeax_core.nfc_calendar_cards c ON c.id=x.card_id AND c.organization_id=p_org JOIN timeax_core.worksites w ON w.id=x.worksite_id
   WHERE admin AND x.review_state IN ('needs-end','submitted') AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.membership_id=x.membership_id AND p.card_id=x.card_id AND p.action='end' AND p.state='pending_review' AND p.observed_at>x.started_at AND p.observed_at<=x.started_at+interval '24 hours')
  ORDER BY sort_group,observed,id LIMIT 100
 )q),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb) FROM PUBLIC;
