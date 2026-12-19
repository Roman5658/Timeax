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

-- A trusted operator registers these bindings only after verifying the configured
-- merchant and the matching legal seller. Neither buyer nor cabinet form writes credentials.
create table timeax_billing_private.sandbox_paypal_sellers(
 revision integer primary key references timeax_billing_private.seller_profile_revisions(revision),
 merchant text not null check(merchant ~ '^[A-Z0-9]{8,32}$'),
 enabled boolean not null default true
);
create table timeax_billing_private.sandbox_paypal_selection(
 singleton boolean primary key check(singleton),
 revision integer not null references timeax_billing_private.sandbox_paypal_sellers(revision),
 generation integer not null check(generation>0),
 changed_at timestamptz not null default now()
);
create table timeax_billing_private.sandbox_paypal_selection_history(
 id uuid primary key default gen_random_uuid(),
 previous_revision integer references timeax_billing_private.sandbox_paypal_sellers(revision),
 new_revision integer not null references timeax_billing_private.sandbox_paypal_sellers(revision),
 changed_at timestamptz not null default now()
);
alter table timeax_billing_private.sandbox_paypal_sellers enable row level security;
alter table timeax_billing_private.sandbox_paypal_selection enable row level security;
alter table timeax_billing_private.sandbox_paypal_selection_history enable row level security;
revoke all on timeax_billing_private.sandbox_paypal_sellers,timeax_billing_private.sandbox_paypal_selection,
 timeax_billing_private.sandbox_paypal_selection_history from public,anon,authenticated,service_role,timeax_owner_seller_login;

create or replace function timeax_api.owner_seller_profile(p_action text,p_revision integer,p_profile jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare last_row timeax_billing_private.seller_profile_revisions%rowtype;
        active_revision integer;
        route_generation integer;
        target_revision integer;
        allowed_sellers jsonb;
begin
 if p_action in ('sandbox-routing-read','sandbox-routing-activate') then
   if p_action='sandbox-routing-read' and (p_revision is not null or p_profile is not null) then
    raise exception 'Invalid seller routing read' using errcode='22023';
   end if;
   if p_action='sandbox-routing-activate' then
    if p_revision is null or p_revision<0 or jsonb_typeof(p_profile) is distinct from 'object'
      or not (p_profile ?& array['revision','merchant']) or (select count(*) from jsonb_object_keys(p_profile))<>2
      or coalesce(p_profile->>'revision','') !~ '^[1-9][0-9]{0,7}$'
      or coalesce(p_profile->>'merchant','') !~ '^[A-Z0-9]{8,32}$' then
     raise exception 'Invalid seller routing change' using errcode='22023';
    end if;
    target_revision=(p_profile->>'revision')::int;
    perform pg_advisory_xact_lock(1119776648,375239582);
    select revision,generation into active_revision,route_generation from timeax_billing_private.sandbox_paypal_selection where singleton for update;
    if p_revision<>coalesce(route_generation,0) then return jsonb_build_object('state','changed'); end if;
    perform 1 from timeax_billing_private.sandbox_paypal_sellers b where b.revision=target_revision
     and b.enabled and b.merchant=p_profile->>'merchant' for share;
    if not found then return jsonb_build_object('state','unavailable'); end if;
    if active_revision is distinct from target_revision then
     insert into timeax_billing_private.sandbox_paypal_selection(singleton,revision,generation) values(true,target_revision,1)
      on conflict(singleton) do update set revision=excluded.revision,
       generation=sandbox_paypal_selection.generation+1,changed_at=clock_timestamp();
     insert into timeax_billing_private.sandbox_paypal_selection_history(previous_revision,new_revision)
      values(active_revision,target_revision);
    end if;
   end if;
   select revision,generation into active_revision,route_generation from timeax_billing_private.sandbox_paypal_selection where singleton;
   select coalesce(jsonb_agg(x.row order by x.rev desc),'[]'::jsonb) into allowed_sellers from (
    select b.revision as rev,jsonb_build_object('revision',b.revision,'merchant',b.merchant,'legalName',p.profile->>'legalName') as row
    from timeax_billing_private.sandbox_paypal_sellers b
    join timeax_billing_private.seller_profile_revisions p using(revision)
    where b.enabled order by b.revision desc limit 20
   ) x;
   return jsonb_build_object('state','routing-ready','active',coalesce(active_revision,0),'generation',coalesce(route_generation,0),'options',allowed_sellers);
 end if;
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
