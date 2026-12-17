# Stationary NFC breaks — opt-in candidate, not an operator migration

Existing card pairing, its link and verification are unchanged. Keep exact old
request and response shapes when the durable store does not opt in. Current
hosted adapter has no break capability, so these changes do not activate breaks.
This branch deliberately does not install a shadow timesheet or guessed DB patch.

## Operator and worker behavior

- Offer three settings per card: **Off (existing start/end)**, **Track, paid**,
  **Track and deduct**. Default Off, including already-paired cards and new
  imports of existing settings. No card rewrite. Snapshot the choice on shift
  start. Changing settings does not retroactively recalculate an open/old shift.
- A fresh tap presents only Start when there is no open shift. During a shift:
  Start break or End shift. On a break: End break or End break and shift.
  Do not auto-record on mere scans. Keep legacy button and timing for Off.
  Keep the existing missed checkout / correction path. Never synthesize a
  paid duration when an open break has uncertain bounds.
- Add a private date-filtered journal to the existing card panel. Distinguish a
  verified tap from a confirmed interval so an abandoned offer cannot influence
  pay. Show worker, date, exact local time, action and break duration; never
  show raw tag URL, card proof, counter, raw session or secrets. Worker sees own
  journal only. Agency or factory owner may configure its scoped card.
  Foreman should need an explicit delegated permission for that site and
  roster to read/manage; do not silently grant a company-wide payroll setting.
- Paid tracks intervals without reducing paid minutes; unpaid deducts summed
  non-overlapping intervals. Account for rounding only in the canonical
  writer; retain exact tap time in the journal and clip deduction to the
  canonical shift interval. Before go-live test instant changes, multi-break,
  midnight/DST, rounding, closed months, and the missing-checkout flows.

## Remaining integration and release checks

1. Rehearse exact deployed stationary_bridge/nfc_calendar as observed
   2026-12-17, with three existing scopes: agency internal, connected
   factory, factory-own. Add separate private policy/event data keyed to
   the actual card/cabinet/site, without changing tags or old shift rows.
2. Keep the existing verified card/session/terms/assignment checks and lock
   order. Bind each offer to the current open-shift and break revision; consume
   it atomically even if a tap can offer a choice. On reconciliation choose
   the existing canonical shift/revision path exactly once; close journal
   interval in the same commit, and keep a retry-safe outcome. Do not have a
   second path independently writing pay rows or resetting the counter.
3. Only publish the capability after server routes, role ACLs, paging and
   retention for private journal, and exact guarded DB fingerprint/transport
   are ready. Routine scans must not add another pool or several round trips.
   Use native disposable PostgreSQL to test simultaneous taps, retry/timeout
   and historical reads. Last check on spare NTAG on iPhone and Android;
   don't reprogram or toggle the current working card.

The separate cabinet journal shortcut is also gated. Advertise
`nfcCardJournal` in verified cabinet capabilities only when the reviewed
durable journal adapter is ready. That adapter must return `journalReady`
only for cards that the current cabinet may audit and authorize the actual
card/day again on read. Merely enabling the shortcut's UI flag cannot surface
cached or cross-cabinet data. Loading the home cabinet must not fetch journals.

## Payroll and busy-journal gates

Polish Labour Code Art. 134 breaks count as work time. Art. 141 is a distinct
formally established excluded break. See the [official consolidated statute,
Arts. 134 and 141](https://eli.gov.pl/eli/DU/2026/1245/ogl/pol) and
[guidance from the labour ministry](https://www.gov.pl/web/rodzina/ustalanie-i-rozliczanie-czasu-pracy).
Do not generalize to other contract types or infer a rule for a particular site.
Track without deduction remains independent. Deduct only a known employer-approved
rule, frozen at shift opening, and an explicitly authorized interval validated
by the server; unclassified intervals remain included. Where an existing manual
deduction may overlap, use review and leave canonical payroll unchanged.
The held reference uses one verified interval no longer than 60 minutes and
does not invent a default classification. Use onboarding/legal review to confirm
which party may set rules at an agency-connected worksite.

The journal transports an optional opaque continuation cursor and supports older
pages. Store query must bind cursor to authenticated viewer, cabinet, site,
card and Warsaw day and order by (timestamp DESC, event ID DESC). Verify the
cursor applies to the same selection; no identifiers from tag links or raw
tap data in cursor or response. A capped unpaged fallback is not the final
operational journal. The 50-worker isolated fixture consumes consecutive pages
without losing simultaneous timestamps; a hosted durable query still needs
native coverage and performance review.
