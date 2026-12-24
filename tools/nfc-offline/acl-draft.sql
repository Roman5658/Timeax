-- DRAFT ONLY. Apply as part of tested transaction after tables/functions are
-- present; production schema introspection on Dec 24 checked these columns,
-- ownership and pre-existing policies. Keep login role grants unchanged.
REVOKE ALL ON timeax_core.nfc_offline_epochs,timeax_core.nfc_offline_consumed,timeax_core.nfc_offline_pending,timeax_core.nfc_offline_control FROM PUBLIC,anon,authenticated,service_role,timeax_timecards_login,timeax_nfc_calendar_login;
GRANT SELECT ON timeax_core.nfc_offline_epochs TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_epoch_read ON timeax_core.nfc_offline_epochs FOR SELECT TO timeax_nfc_calendar_owner USING(true);
GRANT SELECT,INSERT,UPDATE(online_result_id,offline_receipt_id,offline_receipt_digest,offline_receipt_observed) ON timeax_core.nfc_offline_consumed TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_consumed_read ON timeax_core.nfc_offline_consumed FOR SELECT TO timeax_nfc_calendar_owner USING(true);
CREATE POLICY nfc_offline_consumed_insert ON timeax_core.nfc_offline_consumed FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(online_result_id IS NULL AND offline_receipt_id IS NULL AND offline_receipt_digest IS NULL AND offline_receipt_observed IS NULL);
CREATE POLICY nfc_offline_consumed_receipt ON timeax_core.nfc_offline_consumed FOR UPDATE TO timeax_nfc_calendar_owner USING(source='online') WITH CHECK(source='online');
GRANT SELECT,INSERT,UPDATE(state,reviewed_by,reviewed_at,canonical_shift_id,canonical_kind,paired_start_id) ON timeax_core.nfc_offline_pending TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_pending_read ON timeax_core.nfc_offline_pending FOR SELECT TO timeax_nfc_calendar_owner USING(true);
CREATE POLICY nfc_offline_pending_insert ON timeax_core.nfc_offline_pending FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(state='pending_review' AND reviewed_by IS NULL AND reviewed_at IS NULL AND canonical_shift_id IS NULL AND canonical_kind IS NULL AND paired_start_id IS NULL);
CREATE POLICY nfc_offline_pending_decide ON timeax_core.nfc_offline_pending FOR UPDATE TO timeax_nfc_calendar_owner USING(state='pending_review') WITH CHECK(state IN ('approved','rejected') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND ((state='approved' AND canonical_shift_id IS NOT NULL AND canonical_kind IS NOT NULL AND paired_start_id IS NOT NULL) OR (state='rejected' AND canonical_shift_id IS NULL AND canonical_kind IS NULL AND paired_start_id IS NULL)));
-- SELECT FOR UPDATE on a previously decided row must still permit idempotent
-- receipt reads. UPDATE policy above must not make it invisible to ordinary SELECT.
GRANT EXECUTE ON FUNCTION timeax_core.nfc_offline_consume_online_counter(uuid,integer,uuid,uuid,text,text),timeax_core.nfc_offline_online_can_record(uuid,uuid,uuid,text),timeax_core.nfc_offline_online_committed(uuid,uuid,uuid,text,uuid),timeax_core.nfc_offline_enqueue_verified(uuid,uuid,integer,uuid,uuid,uuid,uuid,text,text,timestamptz,timestamptz) TO timeax_nfc_calendar_owner;

-- Extend only the existing narrowly scoped non-login calendar owner; the
-- timecards login still has only its original fingerprinted bridge EXECUTE.
GRANT SELECT(name) ON timeax_core.worksites TO timeax_nfc_calendar_owner;
GRANT SELECT(cancelled_at) ON timeax_core.factory_timecard_shifts TO timeax_nfc_calendar_owner;
GRANT SELECT(open_id,membership_id,card_id,worksite_id,started_at,review_state),UPDATE(review_state,reviewer_id,reviewed_at,reviewed_end,shift_id) ON timeax_core.nfc_missing_ends TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_missing_end_read ON timeax_core.nfc_missing_ends FOR SELECT TO timeax_nfc_calendar_owner USING(review_state IN ('needs-end','submitted','approved'));
CREATE POLICY nfc_offline_missing_end_approve ON timeax_core.nfc_missing_ends FOR UPDATE TO timeax_nfc_calendar_owner USING(review_state IN ('needs-end','submitted')) WITH CHECK(review_state='approved' AND reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_end IS NOT NULL AND shift_id IS NOT NULL);
GRANT INSERT(id,factory_id,worksite_id,member_id,work_day,started_at,ended_at,data,status,revision,source),SELECT(id) ON timeax_core.factory_own_staff_shifts TO timeax_nfc_calendar_owner;
CREATE POLICY nfc_offline_own_insert ON timeax_core.factory_own_staff_shifts FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(source='nfc' AND status='pending' AND revision=1 AND data->'nfcOffline'->'confirmedByReviewer'='true'::jsonb);
CREATE POLICY nfc_offline_own_read_id ON timeax_core.factory_own_staff_shifts FOR SELECT TO timeax_nfc_calendar_owner USING(source='nfc' AND data->'nfcOffline'->'confirmedByReviewer'='true'::jsonb);
CREATE POLICY nfc_offline_revision_insert ON timeax_core.timecard_revisions FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(revision=1 AND input->>'source'='reviewed-offline-nfc' AND input->'nfcOffline'->'confirmedByReviewer'='true'::jsonb AND data->'nfcOffline'->'confirmedByReviewer'='true'::jsonb);
CREATE POLICY nfc_offline_factory_event_insert ON timeax_core.factory_timecard_events FOR INSERT TO timeax_nfc_calendar_owner WITH CHECK(action='create' AND shift_id IS NOT NULL AND before_record IS NULL AND input->>'source'='reviewed-offline-nfc' AND input->'nfcOffline'->'confirmedByReviewer'='true'::jsonb);

ALTER FUNCTION timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb) OWNER TO timeax_nfc_calendar_owner;
ALTER FUNCTION timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb) OWNER TO timeax_nfc_calendar_owner;
ALTER FUNCTION timeax_api.nfc_offline_status(text,uuid,text,jsonb) OWNER TO timeax_nfc_calendar_owner;
ALTER FUNCTION timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb) OWNER TO timeax_nfc_calendar_owner;
REVOKE ALL ON FUNCTION timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb),timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb),timeax_api.nfc_offline_status(text,uuid,text,jsonb),timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role,timeax_timecards_login,timeax_nfc_calendar_login;
GRANT EXECUTE ON FUNCTION timeax_api.nfc_offline_ingress(text,uuid,text,text,jsonb),timeax_api.nfc_offline_decide(text,uuid,text,uuid,text,jsonb),timeax_api.nfc_offline_status(text,uuid,text,jsonb),timeax_api.nfc_offline_review_list(text,uuid,text,uuid,jsonb) TO timeax_nfc_bridge_owner;
