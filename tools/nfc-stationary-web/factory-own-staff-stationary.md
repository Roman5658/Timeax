# Own factory NFC release preparation

This optional lane requires the direct factory staff ledger, not the existing
agency placement ledger. It changes no current cards, links or shifts.

- Deploy/review the own-staff ledger first. Confirm its assignment, issued-month,
  and source constraints match the private sink. The postgres-owned ledger
  must check the private open-shift and manual-overlap guards under the same
  factory lock before approval/issuance and adding overlapping manual hours.
- Audit the four current RPC definitions and bridge fingerprint. Apply
  factory-own-staff-stationary.sql in one transaction on a safe rollout; it
  refuses unexpected definitions and preserves exact owner role options.
  The shared bridge itself is not replaced. The verified shared transport
  requires no new database login, key, or changed bridge fingerprint.
- Deploy application code before setting TIMEAX_FACTORY_OWN_NFC=stationary-v1.
  Leave the switch unset until authenticated factory/worker role smoke tests pass
  with disposable records. Do not copy card keys from agency to factory.
- Own-staff case: factory admin → owned site → pair fresh NTAG 424 DNA with two
  verified fresh taps → enable → direct approved worker taps start/end → separate
  own ledger displays a pending NFC entry and both raw observations. Check that
  foreign workers and external agency employees cannot use this factory card,
  closed months remain closed, and another agency's card still works normally.
  An open shift prevents detachment, ordinary worker grant revocation and
  issuing a payslip for the covered period. Last active factory card restores
  manual own-staff mode; agency links and their cards are not involved.
- Known limitation: the normal card flow can only complete a valid positive shift
  up to 24 hours within the worker's effective assignment and an open payroll
  period. Ordinary grant revocation is guarded; supervised recovery for
  abandoned clocks after 24 hours, site/identity deletion or deactivation still
  needs a support procedure before first use at a real factory.

To test in local PGlite, load the reviewed connected fixture first as
TIMEAX_TEST_NFC_BASELINE_SQL. Provide the function definitions (not customer
data) for the four exact existing functions from pg_get_functiondef before
applying this migration, in TIMEAX_NFC_OWN_LIVE_SQL. If the own ledger migration
is not in this checkout, set TIMEAX_OWN_STAFF_LEDGER_SQL to its local path. Run
server/tests/connected-factory-nfc.test.mjs with the "own factory tag" pattern.

