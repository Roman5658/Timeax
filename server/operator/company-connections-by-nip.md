# Exact NIP company connections
Local release candidate. Keep registration and identity verification unchanged.
Factory addresses are private unless their admin opts into authenticated exact-NIP lookup.
Show each matching declared organisation and address rather than treating NIP as
proof of ownership. Pending offers expire after seven days and grant no roster access.
Only the receiving active admin can accept; the existing factory/site/agency agreement
and its access grants remain canonical. Revoked connections are not reactivated.

Apply factory-business-profile.sql first with its separate pinned lane, then
factory-profile-reset-compatibility.sql to maintain the existing scoped reset and
company-connections-by-nip.sql with the guarded old/new factory_setup fingerprints.
Record the rollback definition and coordinate the Render pin update and restart;
an incompatible fingerprint is intentionally rejected. Never seed a fictitious
verified NIP or submit both parties' approvals using an operator session.

Local verification: run the two new server tests in a disposable Postgres and keep
existing agency production and factory organisation tests green. The live smoke
check must confirm factory signup remains open, site lists still load, and both
roles show the expected screens; production acceptance is a real two-party action.
