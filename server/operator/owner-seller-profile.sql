begin;
do $role$
begin
 if not exists (select 1 from pg_roles where rolname='timeax_owner_seller_login') then
  create role timeax_owner_seller_login nologin noinherit connection limit 1;
 end if;
end
$role$;
grant usage on schema timeax_api to timeax_owner_seller_login;
create schema if not exists timeax_billing_private;
revoke all on schema timeax_billing_private from public, anon, authenticated, service_role;
create table if not exists timeax_billing_private.seller_profile_revisions(
 revision integer primary key check(revision>0),
 profile jsonb not null,
 saved_at timestamptz not null default now()
);
alter table timeax_billing_private.seller_profile_revisions enable row level security;
revoke all on timeax_billing_private.seller_profile_revisions from public, anon, authenticated, service_role, timeax_owner_seller_login;

create or replace function timeax_api.owner_seller_profile(p_action text,p_revision integer,p_profile jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare last_row timeax_billing_private.seller_profile_revisions%rowtype;
begin
 if p_action='save' then
   if p_revision is null or p_revision<0 or jsonb_typeof(p_profile) is distinct from 'object'
    or not (p_profile ?& array['legalName','nip','registeredAddress','invoiceEmail','provider','invoiceIssuer'])
    or (select count(*) from jsonb_object_keys(p_profile))<>6
    or exists(select 1 from jsonb_each(p_profile) v where jsonb_typeof(v.value)<>'string')
    or octet_length(p_profile::text)>1800 then
    raise exception 'Invalid seller profile' using errcode='22023';
   end if;
   perform pg_advisory_xact_lock(1119776648,375239581);
 elsif p_action<>'read' or p_action is null or p_revision is not null or p_profile is not null then
   raise exception 'Invalid seller profile action' using errcode='22023';
 end if;
 select * into last_row from timeax_billing_private.seller_profile_revisions order by revision desc limit 1;
 if p_action='save' then
   if p_revision<>coalesce(last_row.revision,0) then return jsonb_build_object('state','changed'); end if;
   insert into timeax_billing_private.seller_profile_revisions(revision,profile)
   values(p_revision+1,p_profile) returning * into last_row;
 end if;
 return jsonb_build_object('state','ready','revision',coalesce(last_row.revision,0),'profile',last_row.profile);
end
$$;
revoke all on function timeax_api.owner_seller_profile(text,integer,jsonb) from public, anon, authenticated, service_role;
grant execute on function timeax_api.owner_seller_profile(text,integer,jsonb) to timeax_owner_seller_login;
commit;
