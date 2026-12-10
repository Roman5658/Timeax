-- Run each CREATE INDEX CONCURRENTLY separately outside a transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS factory_receipt_agency_date_page
 ON timeax_core.received_factory_timecards(agency_id,date_to DESC,created_at DESC,id DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS factory_receipt_leader_date_page
 ON timeax_core.received_factory_timecards(leader_membership_id,date_to DESC,created_at DESC,id DESC)
 WHERE leader_membership_id IS NOT NULL;
