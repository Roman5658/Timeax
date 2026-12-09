# Owner reset: exact connected test cohort

Dormant by default. This is not a general bulk delete and never selects all users.
It allows exactly five pre-staged user IDs and matching verified e-mails: an agency
admin, the factory admin they are linked to, two workers, and the named reviewer
of that factory's own approval. Every workspace member must be one of those
people in the expected role. The app owner key is separate and never affected.
The reviewer operation removes only the Timeax login; it cannot reach e-mail
providers or delete the mailbox.

## Review and activate, only when specifically approved

1. Deploy compatible app code with the existing admin DB pin unchanged. Never
   replace or expose the owner key. Confirm existing owner list still opens.
2. Check the exact catalog signatures. Install the narrowly-reviewed
   admin-factory-reset-provider-relay-state.sql patch if the current Supabase
   auth relay FK is present, and then admin-test-cohort-reset.sql. These
   migrations stage no targets and delete nothing. The new exact admin RPC
   digest must be db408f9185ad5b3e4ec1107890ee3ff78407521827835172a3e2a839a6d80607.
3. For only the user-supplied list, independently resolve each verified
   account's immutable provider UUID, lowercased e-mail, and role. Reconcile
   the current aggregate counts against the owner-confirmed impact, especially
   shift changes or an open NFC shift. Do not select or export all users.
4. Insert one private marker in timeax_core.admin_reset_cohort_marker using
   actual values in the operator console, not a versioned migration:
   - singleton=true; cohort_id=random UUID;
   - targets=JSON array of five {"id":"uuid","email":"…","kind":"…"} records
     with kinds worker, worker, agency, factory, reviewer;
   - expected=JSON object of counts with these exact keys: accounts,
     organizations, shifts (including cancelled), activeCards, cardRecords,
     connections, placements;
   - expires_at=now plus at most 60 min (use 15 min);
   - nfc_recovery_verified_at must stay NULL until independent verification
     that the NFC card can be securely revived/re-paired after its online
     binding is retired. Never paste, display, or log key material here.
     This marker does not itself back up keys or transfer the physical card.
5. Turn on the server-only TIMEAX_ENABLE_TEST_COHORT_RESET=true setting
   temporarily. In the already key-authenticated owner account list, open
   "Reset test cycle" and review addresses/counts. An NFC hold never creates
   a confirmation token. After clearing a legitimate hold, fetch a new
   preview and compare all entries before a single explicit confirmation.
6. Verify only the approved five exact provider IDs and their two UUIDs have
   been removed, administrative access still works, and no mail provider or
   configuration was changed. Do not manually retry an uncertain request:
   the transaction may already have completed. A successful operation consumes
   the marker. Turn off the feature flag; delete any expired private marker
   scoped by its exact cohort UUID.

Any count/row revision change, external member, archived/payroll record,
unknown cross-scope data, unknown cascade, open card shift, unexpected
individual guard or lock failure blocks the workflow. The exact two-way link
and NFC artifacts are detached and existing per-account routines run in
one transaction; any guard failure or incomplete result rolls everything
back. An error is not permission to disable or bypass an existing guard.
The isolated PGlite test runs real coordinator SQL with fictional rows and
mock per-account helper bodies to exercise whole-transaction rollback. It
does not prove production helper compatibility with all current fixture rows;
use a disposable production-shaped replica where possible, never stage trial
deletion against unconfirmed production users.