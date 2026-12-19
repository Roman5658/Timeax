# Seller and workspace acceptance

This candidate does not enable live payments or publish an interim release.

## Seller routing
The owner settings have two distinct operations: save the legal/invoice profile,
and choose a payment account for new orders. In the verified synthetic cohort the
second control appears only when the sandbox routing feature, owner lane, and
checkout adapter configuration are present. It shows only verified registrations
whose merchant also matches credential-backed server configuration. An owner
must review and explicitly activate an account; activation compares the stored
generation, is audit-logged, and does not change existing orders or their PayPal
idempotency keys. Buyer requests cannot set merchant identity. Previously used
credentials stay available for pending orders and reconciliation.

No payment credentials belong in SQL, Git, the app forms, or chat. Adding or
saving the seller profile does not affect routing. For an eventual live change
first confirm seller, invoice issuer and exact provider/merchant, put the verified
credentials in protected hosting configuration, and demonstrate final checkout
under that seller. This candidate implements only Sandbox switches. Existing
subscription approvals cannot be moved between merchant accounts in this flow.

## Seat limits and home
The extra isolated DDL (paypal-sandbox-seat-enforcement.sql) explicitly enrolls
only synthetic organization IDs. It binds a confirmed Sandbox purchase to exact
worker admissions, allows reuse after termination, counts own factory assignments
once per worker, and isolates same-NIP siblings and connected agency staff.
Factory future assignments reserve capacity; existing workers and history are
kept after expiry. Home displays active staff separately from seats consumed by
the plan; the free-seat counter uses the same server count as admissions whenever
the fixture is enabled. No paid gate was activated on the published site.

PGlite verifies SQL policies, real application request handlers and successive
admissions; two queued writes through PGlite are not a native multi-session lock
test. Deployed Supabase issuer/project isolation, native concurrency, authentic
provider-hosted acceptance, plan changes and recurring payments, promotions,
refunds and actual invoicing remain separate release checks.

### Manual renewal after expiry (acceptance candidate)

An expired workspace may choose a new one-off month. The old settled order,
receipt data, original merchant and service window stay unchanged. A failed
or cancelled new attempt adds no service interval. A verified settlement
starts a separate term and uses the seller revision pinned to that new
order; a gap between terms is not an entitlement. The server rejects a
second order while a term is still active and allows only one unfinished
order per workspace and mode. No automatic renewal, upgrade, refund flow,
or invoice issuance is implied. A captured but unconfirmed payment still
needs to be reconciled, not discarded or retried as a second purchase.
Because the purchase SQL has not been installed in production, this is a
fresh-install candidate, not an upgrade script for a populated journal.
Test both organization roles before any roll-out; these were disposable
SQL and HTTP fixtures, not a hosted PayPal purchase.

### Isolation before enabling the payment acceptance environment

Both the server-side verified Auth session and the checkout SQL distinguish
the capacity-test issuer from the customer issuer. The checkout pooler
username suffix is pinned to the capacity-test project. Other pooled roles
retain the original fixed project and cannot accept a checkout override.
Canonical timeax.pl never assembles this Sandbox route, including if Sandbox
credentials are present. Missing isolation wiring closes checkout.

The isolation descriptor must come from the separate staging bootstrap and
its already-verified provider and DB bindings, not from an HTTP request or
an unchecked origin alone. The canonical hosted bootstrap intentionally
does not supply it. The capacity-test project's actual schema, login/CA
and accessible connection are not established by this patch. Verify them
in an isolated environment, connect real staging Auth and scoped
workspace/store adapters, then verify the exact checkout function hash and
role before attempt of a real Sandbox capture. Never install a fixture by
pointing the rest of the app at customer Auth or its DB.

### Buyer details accepted for this order

The checkout journal now requires the existing `timeax_core.billing_profiles`
table before serving checkout. Under the already authorized workspace, it
reads the saved version in the same transaction as the quote. Only the
revision number and optional copy-delivery address are accepted from the
browser. A stale revision cannot create a provider order. A resumed quote
does not silently switch to a new buyer revision or address. If the copy
address is blank, use the saved billing address where present; do not
substitute sign-in or PayPal email. A safely cancelled uncharged order loses
its private buyer snapshot. Settled snapshots survive later edits to the
buyer's profile. The public checkout response never contains this data.
This is source data for invoicing only: it does not issue, email, or approve
an invoice, choose the seller's tax status, or determine retention policy.
