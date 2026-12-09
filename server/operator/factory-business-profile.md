# Factory business profile (operator setup)

Additive change; existing production setup, registration, connection and attendance
RPC fingerprints do not change. Only install after review. The address and directory
visibility are per factory organization; existing organizations begin private and no
address is inferred or copied. Only a factory administrator may edit its own profile.
The returned NIP is informational and this feature does not create verified NIP claims.

1. Provision the dedicated `timeax_factory_profile_login` LOGIN role: NOINHERIT,
   no memberships, no elevated or direct relation grants, separate managed secret
   and a small connection limit. Keep the existing factory setup service untouched.
2. Install `factory-business-profile.sql` as the authorized migration operator.
   Its existing factory-setup definer role receives only the data access needed to
   store profiles and read the declared or legacy NIP. The new login can execute only
   the exact profile RPC.
3. Compute the current environment’s exact profile pin with
   `SELECT encode(sha256(convert_to(pg_get_functiondef('timeax_api.factory_profile(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex');`.
   Confirm it against the isolated reference runtime, then set server-only
   `TIMEAX_FACTORY_PROFILE_DB` and `TIMEAX_FACTORY_PROFILE_RPC_SHA256`. Without
   an enabled, pinned lane, the panel fails closed and other settings remain available.
4. Any directory feature must separately authorize the requester and use exact NIP
   matching and `directory_visible`. No browser access to the profile table. This
   migration alone does not provide factory search or connect organizations.

The organization FK deletes only the same organization’s own profile. Any separate
guarded administrative reset should explicitly review this dependency rather than
disabling its unknown-dependency check. To disable only the feature, omit the two
server variables on a later deploy; existing private profiles do not need to be removed.
