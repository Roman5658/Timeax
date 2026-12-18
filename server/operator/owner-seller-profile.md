# Owner seller details (not payment routing)

Use the migration and a dedicated role, not the existing account-admin database login. PostgreSQL host role preflight forbids extra EXECUTE privileges on any existing login.

Apply the SQL first in an isolated database. Under operator control provision a unique login password for `timeax_owner_seller_login`, switch only that role to LOGIN, and retain connection limit 1. Verify table and schema inaccessible to browser roles and to the direct seller login; the login can execute only the named security-definer function. Set `TIMEAX_OWNER_SELLER_DB` and `TIMEAX_OWNER_SELLER_RPC_SHA256` using the function fingerprint from pg_get_functiondef (canonicalization as in scoped-pg). Never put secrets in Git. Without exact config, the owner section fails closed and other account administration stays available.

The admin page records a revision only on a successful server write and reads it on re-entry. This records seller identity for future checkout/invoicing review; it neither changes the payee nor updates prior invoices, terms, contracts, or any payment mandate. Production payment connection, verified merchant onboarding, and a PayPal sandbox end-to-end pass are independent release gates.
