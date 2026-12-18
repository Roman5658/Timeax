# Isolated first-purchase acceptance

This candidate does not enable public or live payments. Its adapter is explicitly
Sandbox-only, opt-in and limited to an exact allowlist of synthetic organizations.
No payment secrets belong in Git, public form fields or logs. Live keys and
sales/issuer details are separate from Sandbox configuration.

The checkout reads exact organization membership, authoritatively computes PLN
using the catalog, and writes an order with a fixed checkout mode, seller revision,
merchant and purchase price. Server-owned credentials select the provider adapter.
A return URL does not grant capacity: the exact signed-in payer requests
verification, PayPal approval and capture are checked, and Postgres records a
single monthly term. The dashboard reads that term only for the corresponding
payer and mode. This is a display count, not live write-time seat enforcement.
A checkout can be cancelled by the same payer only before capture is claimed;
abandoned PayPal approval links cannot issue seats or be captured by this handler.
Only new checkouts use a newly selected seller; unfinished orders need their
original seller adapter. Seller settings alone do not switch routing.

Automated tests: private SQL and HTTP/PayPal adapter with disposable PGlite
(node --test server/tests/paypal-first-purchase*.test.mjs); integration fixture
combines that staged database, simulated PayPal and the actual React checkout,
return and subscription components for an agency and factory. No real account
or card is used. Hosted native Postgres fingerprint and provider acceptance
remain separate release checks.

Not ready for paid rollout: durable authorized live seller activation and verified
issuer, end-to-end live-config acceptance, document issuance and returns/refunds
reconciliation, post-purchase upgrades, recurring renewals, discounts, renewal
payments after first term, and enforcing the correct capacity through every writer.
Never silently switch active sellers or reuse a seller's approval for another.

To reproduce the optional DOM integration fixture, run Vite with
tests/paypal-first-purchase-ui/vite.config.mjs and execute
tests/paypal-first-purchase-ui/check.mjs with Node. The fixture uses the
development PGlite package in server and happy-dom; if happy-dom is installed
in a separate fixture directory, point TIMEAX_HAPPY_DOM_MODULE at its entry
file. This runs the actual React components in a simulated DOM, not a physical
browser. All provider responses are simulated.
