# Staff cancellation of an erroneous shift
- Company: Time records → open the worker → History, or open the worker’s activity.
- Supervisor: Monthly timesheets → open a row for an assigned worker. For direct production staff, use the Shifts section under their timesheets.
- Confirm explicitly with a reason. The active row and its minutes are excluded; the original row and action stay in the audit trail. The reason is delivered only to that worker, using the existing inbox and device push queue. No new polling, service, or DB pool.
- Existing receipt, archive and issued-payroll locks remain in force. If a previously sent receipt can be returned under the existing rules, return and correct it before resending. Do not silently rewrite issued payroll or archived snapshots.

## Release sequence
Deploy the application **first**, with both reviewed fingerprint versions accepted. Confirm the new application is live. Then apply `staff-shift-cancellation.sql` once as the project operator. The migration is transactional, rejects drift in all four function definitions, and does not backfill or cancel any existing shifts. Buttons appear only when the corresponding context advertises the feature.
Use synthetic accounts to verify internal agency, connected agency/leader and direct production paths, the worker's inbox, cross-organization denial and a closed record. Retry the same operation ID; there must be only one notice. Device push is optional and depends on the worker's existing push subscription and the existing queue.
To revert the production app to the prior commit after activation, restore the four exact preceding function definitions under an operator-approved transaction first. Retain all cancellation evidence and already delivered notices. Check health and the connection ceiling after each production deployment.
