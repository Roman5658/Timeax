# Assistant support requests: admin inbox + email duplicate

When the assistant cannot do something, does not understand, or the
user reports a glitch, it asks what to write, shows the exact final
text (user words plus section/screen, role/cabinet, what the user was
doing, error/loading diagnostics, time, language, coarse
device/browser) and sends only after explicit confirmation.

The request is saved in the owner admin panel («Обращения в
техподдержку») and duplicated by email through the existing Resend
mechanism. The documented public support contact is currently
`no-reply@timeax.pl` (the operator config is not confirmed yet), so
that is the default recipient.

To make the email duplicate actually reach a monitored mailbox, set in
Render Environment:

- `TIMEAX_SUPPORT_EMAIL` — the mailbox Roman actually reads
  (overrides the documented `no-reply@timeax.pl`).
- Resend sending, either support-specific:
  `TIMEAX_SUPPORT_MAIL_ENABLED=1`,
  `TIMEAX_SUPPORT_RESEND_API_KEY`, `TIMEAX_SUPPORT_MAIL_FROM`
  (a verified `timeax.pl` sender), or reuse the worker-invitation
  setup: `TIMEAX_WORKER_INVITE_MAIL_ENABLED=1`,
  `TIMEAX_WORKER_INVITE_RESEND_API_KEY`,
  `TIMEAX_WORKER_INVITE_MAIL_FROM`.

If email is not configured or the provider rejects the message, the
assistant tells the user honestly that the request is saved in the
admin panel and the email did not go out. It never claims both
happened unless the provider accepted the email.
