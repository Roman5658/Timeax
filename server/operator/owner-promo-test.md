# Owner-only temporary subscription quote

This opt-in test applies a reusable private code to any standard tier for the configured, verified Timeax owner who is also an active administrator of the exact agency/factory workspace. It returns 50% off the selected standard package while extra seats remain 4.90 PLN each, for the first 3 paid months, with the undiscounted rate shown for month 4 onward. It cannot buy, schedule, charge, send or create an invoice, enable an entitlement, or reserve any of the first-ten live offers. It performs only the existing read-only workspace ACL lookup.

Server runtime only (never put these settings in Vite, repository, chat or telemetry):

- `TIMEAX_OWNER_PROMO_TEST_MODE=owner-quote-v1`
- `TIMEAX_OWNER_PROMO_TEST_EMAIL_SHA256`: SHA-256 lowercase hex of the exact lowercase, trimmed verified sign-in email, UTF-8. Optionally require or replace this selector with `TIMEAX_OWNER_PROMO_TEST_SUBJECT` (the provider's verified subject UUID). If both are set, both must match.
- `TIMEAX_OWNER_PROMO_TEST_CODE_SHA256`: SHA-256 lowercase hex of the exact high-entropy test code. Generate at least 18 random bytes encoded Base64URL. Only the operator supplies the clear code to the authorized tester; it is not logged, stored in the repository/browser, or returned by the endpoint.

Use unique credentials. Remove mode and digests once this internal check is finished. In incomplete configuration, the route is 404. GET on `/api/timeax/subscription-promo/<workspace>` returns only scoped capability to the authorized owner; POST accepts only code, baseSeats and extraSeats. Browser may display the method only when scoped availability is confirmed; it must not trust a stale quote after cart or workspace changes. Do not copy the displayed quote into a real checkout as an entitlement.
