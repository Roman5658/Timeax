# Subscriptions

Local trial and entitlement scenarios do not charge money. Commercial payments and invoice dispatch remain disabled.

## Three different email purposes

- Account sign-in remains unchanged.
- Company contact is entered during self-registration of an agency, factory or independent branch. It's stored for the exact organization and is shown only in that organization's authorized profile. It is not part of NIP directory responses. Existing companies can enter a contact in their own profile; no legacy value is automatically copied.
- The checkout asks whether to receive the invoice by email (unchecked by default). Only opting in reveals and requires the delivery email. With the box unchecked, the checkout sends no email address and does not fall back to buyer, company, account or legacy settings. The checkout remains available either way. Existing values in the old agency settings API are retained for backward compatibility.

## Activation and verification

Company contacts require the reviewed `server/operator/company-registered-contact-email.sql` migration and a dedicated pinned `timeax_company_contact_login` connection. The app expects the secret in `TIMEAX_COMPANY_CONTACT_DB` and the live `pg_get_functiondef` SHA-256 in `TIMEAX_COMPANY_CONTACT_RPC_SHA256`. Without that validated connection, ordinary registration continues without the extra field. The migration creates no cross-organization grant and does not change legacy RPC fingerprints.

Before production activation, verify role ownership, the trigger, onboarding (new agency, new company, same-NIP branch and existing account), a distinct company contact in the correct profile, and unchanged authenticated and public NIP responses in a managed test environment.

`InvoiceCheckoutEmail` accepts a trusted checkout callback only when a payment integration is configured; the hosted subscription route passes none today. A future adapter must derive the payer, order, and beneficiary from authenticated server state, use `invoiceRecipientForOrder` to validate the choice (and the explicitly submitted address only if opted in), and persist the returned choice and recipient snapshot atomically on the order before redirect. This is an email delivery preference, not permission to omit a legally required invoice. The issuer independently determines whether issuance or KSeF is required and must be able to issue and provide the invoice (including a later request where applicable) without an email address. Recurring orders must use the authorized payer's explicit future-delivery preference; existing issued orders keep their snapshot. The adapter may enqueue email delivery only for an opted-in order, after successful payment and official invoice issuance, and must use the stable issued-invoice identifier and original recipient to deduplicate retries. A processor receipt and local test PDF are not official invoices. Keep real payment, redirect, invoice issuance and email sending disabled without the approved issuer and provider.
