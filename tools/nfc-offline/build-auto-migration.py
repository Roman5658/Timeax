from pathlib import Path
D=Path(__file__).parent
p=D.parents[1]/'server/operator/nfc-offline-v2-auto.sql'
def replace(s,a,b):
 assert s.count(a)==1,(a,s.count(a));return s.replace(a,b)
def function(name,file):
 s=(D/file).read_text();i=s.index('CREATE FUNCTION timeax_api.'+name+'(');j=s.index('END $$;',i)+len('END $$;');return s[i:j].replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION',1)
d=function('nfc_offline_decide','decide-draft.sql')
d=replace(d,"d date; end_day date; mins integer; data jsonb; audit jsonb; shift_state text;","d date; end_day date; mins integer; data jsonb; audit jsonb; shift_state text; automatic boolean:=p_cmd='auto'; start_source text; choices integer;")
d=replace(d,"NOT IN ('approve','reject')","NOT IN ('approve','reject','auto')")
d=replace(d,"((o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin')) FOR SHARE OF m,o;","((automatic AND m.role='worker') OR (NOT automatic AND ((o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin')))) FOR SHARE OF m,o;")
d=replace(d,"IF p_cmd='reject' THEN\n  IF NOT(p_input?'id')","IF automatic THEN\n  IF NOT(p_input?'endId') OR (p_input-'endId')<>'{}'::jsonb THEN RETURN NULL;END IF;\n  BEGIN end_id:=(p_input->>'endId')::uuid; EXCEPTION WHEN invalid_text_representation THEN RETURN NULL; END;\n ELSIF p_cmd='reject' THEN\n  IF NOT(p_input?'id')")
d=replace(d,"IF end_id IS NULL OR start_id IS NULL OR end_id=start_id THEN RETURN NULL; END IF;","IF end_id IS NULL OR start_id IS NULL OR end_id=start_id THEN RETURN NULL; END IF;\n  start_source:=p_input->>'startSource';")
d=replace(d,"IF NOT FOUND THEN RETURN NULL; END IF;\n SELECT * INTO c FROM timeax_core.nfc_calendar_cards","IF NOT FOUND OR (automatic AND (e.actor_identity<>actor OR e.membership_id<>reviewer)) THEN RETURN NULL; END IF;\n SELECT * INTO c FROM timeax_core.nfc_calendar_cards")
d=replace(d,"IF e.paired_start_id=start_id AND e.canonical_shift_id IS NOT NULL","IF (automatic OR e.paired_start_id=start_id) AND e.canonical_shift_id IS NOT NULL")
d=replace(d,"raw_end:=e.observed_at;\n IF p_input->>'startSource'='offline' THEN","""raw_end:=e.observed_at;
 IF automatic THEN
  IF NOT c.active OR NOT c.direct_calendar OR c.verified_at IS DISTINCT FROM e.generation OR e.actor_identity<>actor OR worker<>reviewer THEN RETURN NULL;END IF;
  -- Only unambiguous exact-worker/card/epoch, ordered pairs are auto-written.
  -- An online start must have its consumed, committed proof (not merely an offer).
  SELECT count(*) INTO choices FROM (
   SELECT p.id,'offline' src FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.worksite_id=e.worksite_id AND p.membership_id=worker AND p.actor_identity=actor AND p.card_id=e.card_id AND p.generation=e.generation AND p.action='start' AND p.state='pending_review' AND p.counter<e.counter AND p.observed_at<raw_end AND p.observed_at>=raw_end-interval '24 hours'
   UNION ALL
   SELECT x.id,'online' FROM timeax_core.nfc_calendar_open x WHERE x.membership_id=worker AND x.card_id=e.card_id AND x.start_at<raw_end AND x.start_at>=raw_end-interval '24 hours' AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.card_id=e.card_id AND q.generation=e.generation AND q.online_result_id=x.id AND q.online_member=worker AND q.online_actor=actor AND q.online_action='start' AND q.counter<e.counter)
   UNION ALL
   SELECT x.open_id,'online' FROM timeax_core.nfc_missing_ends x WHERE x.membership_id=worker AND x.card_id=e.card_id AND x.worksite_id=e.worksite_id AND x.review_state='needs-end' AND x.started_at<raw_end AND x.started_at>=raw_end-interval '24 hours' AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.card_id=e.card_id AND q.generation=e.generation AND q.online_result_id=x.open_id AND q.online_member=worker AND q.online_actor=actor AND q.online_action='start' AND q.counter<e.counter)
  ) q;
  IF choices<>1 THEN RETURN NULL; END IF;
  SELECT q.id,q.src INTO start_id,start_source FROM (
   SELECT p.id,'offline' src FROM timeax_core.nfc_offline_pending p WHERE p.organization_id=p_org AND p.worksite_id=e.worksite_id AND p.membership_id=worker AND p.actor_identity=actor AND p.card_id=e.card_id AND p.generation=e.generation AND p.action='start' AND p.state='pending_review' AND p.counter<e.counter AND p.observed_at<raw_end AND p.observed_at>=raw_end-interval '24 hours'
   UNION ALL
   SELECT x.id,'online' FROM timeax_core.nfc_calendar_open x WHERE x.membership_id=worker AND x.card_id=e.card_id AND x.start_at<raw_end AND x.start_at>=raw_end-interval '24 hours' AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.card_id=e.card_id AND q.generation=e.generation AND q.online_result_id=x.id AND q.online_member=worker AND q.online_actor=actor AND q.online_action='start' AND q.counter<e.counter)
   UNION ALL
   SELECT x.open_id,'online' FROM timeax_core.nfc_missing_ends x WHERE x.membership_id=worker AND x.card_id=e.card_id AND x.worksite_id=e.worksite_id AND x.review_state='needs-end' AND x.started_at<raw_end AND x.started_at>=raw_end-interval '24 hours' AND EXISTS(SELECT 1 FROM timeax_core.nfc_offline_consumed q WHERE q.card_id=e.card_id AND q.generation=e.generation AND q.online_result_id=x.open_id AND q.online_member=worker AND q.online_actor=actor AND q.online_action='start' AND q.counter<e.counter)
  ) q;
 END IF;
 IF start_source='offline' THEN""")
d=replace(d,"'breakStatus','not-reported','comment','',","'breakStatus','not-reported','comment',CASE WHEN automatic THEN 'NFC offline' ELSE '' END,")
d=replace(d,"'startSource',p_input->>'startSource','reviewedAt',t,'confirmedByReviewer',true","'startSource',start_source,'startReceivedAt',CASE WHEN start_source='offline' THEN s.received_at ELSE raw_start END,'endReceivedAt',e.received_at,'reviewedAt',t,'confirmedByReviewer',NOT automatic,'automatic',automatic")
d=replace(d,"'source','reviewed-offline-nfc','startId'","'source',CASE WHEN automatic THEN 'automatic-offline-nfc' ELSE 'reviewed-offline-nfc' END,'startId'")
d=replace(d,"kind:='connected';shift_state:='needs-review';","""kind:='connected';shift_state:=CASE WHEN automatic AND NOT EXISTS(SELECT 1 FROM timeax_core.foreman_nfc_presence p WHERE p.worksite_id=e.worksite_id AND p.leader_membership_id=timeax_core.leader_team_for_worker(worker,e.worksite_id)) THEN 'ready' ELSE 'needs-review' END;""")
d=replace(d,"data,'reviewed offline NFC');","data,CASE WHEN automatic THEN 'automatic offline NFC' ELSE 'reviewed offline NFC' END);")
i=function('nfc_offline_ingress','ingress-draft.sql')
i=replace(i,'counter_value integer; event_id uuid; selected_card uuid;','counter_value integer; event_id uuid; selected_card uuid; receipt jsonb; candidate uuid;')
i=replace(i,"RETURN timeax_core.nfc_offline_enqueue_verified(event_id,card.id,counter_value,member_id,card.organization_id,card.worksite_id,actor,p_input->>'tapDigest',p_input->>'action',observed,issued);","""receipt:=timeax_core.nfc_offline_enqueue_verified(event_id,card.id,counter_value,member_id,card.organization_id,card.worksite_id,actor,p_input->>'tapDigest',p_input->>'action',observed,issued);
 IF receipt->>'state'='pending_review' THEN
  -- A delayed start may arrive after its end. Consider only this worker/card.
  SELECT p.id INTO candidate FROM timeax_core.nfc_offline_pending p WHERE p.actor_identity=actor AND p.membership_id=member_id AND p.card_id=card.id AND p.generation=card.verified_at AND p.action='end' AND p.state='pending_review' AND (p.id=event_id OR (p_input->>'action'='start' AND p.counter>counter_value AND p.observed_at>observed AND p.observed_at<=observed+interval '24 hours')) ORDER BY p.observed_at,p.counter LIMIT 1;
  IF candidate IS NOT NULL THEN BEGIN PERFORM timeax_api.nfc_offline_decide(p_issuer,p_subject,p_session,card.organization_id,'auto',jsonb_build_object('endId',candidate));EXCEPTION WHEN integrity_constraint_violation OR insufficient_privilege THEN NULL;END;END IF;
 END IF;
 RETURN receipt;""")
s=function('nfc_offline_status','read-draft.sql')
s=replace(s,'DECLARE actor uuid;','DECLARE actor uuid; candidate record;')
s=replace(s,"IF NOT FOUND THEN RETURN NULL;END IF;\n RETURN jsonb_build_object('items'","""IF NOT FOUND THEN RETURN NULL;END IF;
 -- Recover one previously delivered pending end for this exact actor on a
 -- normal status retry. Only a complete, unambiguous pair is written.
 SELECT p.id,p.organization_id INTO candidate FROM timeax_core.nfc_offline_pending p WHERE p.actor_identity=actor AND p.id IN (SELECT value::uuid FROM jsonb_array_elements_text(p_input->'ids')) AND p.action='end' AND p.state='pending_review' ORDER BY p.observed_at,p.counter LIMIT 1;
 IF FOUND THEN BEGIN PERFORM timeax_api.nfc_offline_decide(p_issuer,p_subject,p_session,candidate.organization_id,'auto',jsonb_build_object('endId',candidate.id));EXCEPTION WHEN integrity_constraint_violation OR insufficient_privilege THEN NULL;END;END IF;
 RETURN jsonb_build_object('items'""")
pre="""-- NFC-only auto-finalization, keep original online bridge and existing review path.
BEGIN;
SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='60s';
DO $check$ BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid='timeax_nfc_calendar_owner'::regrole AND m.member='postgres'::regrole)<>1 OR NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid='timeax_nfc_calendar_owner'::regrole AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option) OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') THEN RAISE EXCEPTION 'Unexpected owner grant';END IF;
"""
for name,sig,fp in [('nfc_offline_decide','text,uuid,text,uuid,text,jsonb','b3a2eb93d85cae879eff2e939d9c44dd1df9e9532accef708a47ebad57b4aeed'),('nfc_offline_ingress','text,uuid,text,text,jsonb','63676c9821550ba2307db108ae7b7c006dc2d2329ec0e1696d56ebd7239da25a'),('nfc_offline_status','text,uuid,text,jsonb','66b3093f8cc612060f9e15e1fe76046a8a74165d422b595f31683544ee84a147')]:
 pre+=f" IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.{name}({sig})'::regprocedure),'UTF8')),'hex')<>'{fp}' OR pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='timeax_api.{name}({sig})'::regprocedure))<>'timeax_nfc_calendar_owner' THEN RAISE EXCEPTION 'Unexpected {name} predecessor';END IF;\n"
pre+="""END $check$;
GRANT timeax_nfc_calendar_owner TO postgres WITH SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA timeax_api TO timeax_nfc_calendar_owner;
-- Keep original reviewer policies unchanged; add only paths for auto metadata.
CREATE POLICY nfc_offline_auto_own_insert ON timeax_core.factory_own_staff_shifts FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(source='nfc' AND status='pending' AND revision=1 AND data->'nfcOffline'->'automatic'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='false'::jsonb);
CREATE POLICY nfc_offline_auto_own_read ON timeax_core.factory_own_staff_shifts FOR SELECT TO timeax_nfc_calendar_owner USING(source='nfc' AND data->'nfcOffline'->'automatic'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='false'::jsonb);
CREATE POLICY nfc_offline_auto_revision_insert ON timeax_core.timecard_revisions FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(revision=1 AND input->>'source'='automatic-offline-nfc' AND input->'nfcOffline'->'automatic'='true'::jsonb AND input->'nfcOffline'->'confirmedByReviewer'='false'::jsonb AND data->'nfcOffline'->'automatic'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='false'::jsonb);
CREATE POLICY nfc_offline_auto_factory_shift ON timeax_core.factory_timecard_shifts FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(source='self' AND revision=1 AND state='ready' AND data->'nfcOffline'->'automatic'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='false'::jsonb AND jsonb_typeof(data->'nfcOffline'->'endReceivedAt')='string');
CREATE POLICY nfc_offline_auto_factory_event ON timeax_core.factory_timecard_events FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(action='create' AND shift_id IS NOT NULL AND before_record IS NULL AND input->>'source'='automatic-offline-nfc' AND input->'nfcOffline'->'automatic'='true'::jsonb AND input->'nfcOffline'->'confirmedByReviewer'='false'::jsonb);
SET LOCAL ROLE timeax_nfc_calendar_owner;
"""
end="""
RESET ROLE;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_nfc_calendar_owner;
REVOKE timeax_nfc_calendar_owner FROM postgres GRANTED BY postgres;
DO $check$ BEGIN
 IF (SELECT count(*) FROM pg_auth_members m WHERE m.roleid='timeax_nfc_calendar_owner'::regrole AND m.member='postgres'::regrole AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)<>1 OR has_schema_privilege('timeax_nfc_calendar_owner','timeax_api','CREATE') OR has_function_privilege('authenticated','timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('timeax_timecards_login','timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected post-migration grant';END IF;
END $check$;
COMMIT;
"""
p.write_text(pre+'\n'+d+'\n'+i+'\n'+s+'\n'+end)
