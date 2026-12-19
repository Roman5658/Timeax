-- Candidate only. Install in isolated Postgres before wiring a server route.
-- Depends on owner-seller-profile.sql. No provider credentials are stored here.
begin;
do $role$
begin
 if not exists (select 1 from pg_roles where rolname='timeax_checkout_login') then
  create role timeax_checkout_login nologin noinherit connection limit 1;
 end if;
end
$role$;
grant usage on schema timeax_api to timeax_checkout_login;

create table timeax_billing_private.paypal_first_purchase(
 order_id uuid primary key default gen_random_uuid(),
 mode text not null check(mode in ('sandbox','live')),
 payer_kind text not null check(payer_kind in ('agency','factory')),
 payer_id uuid not null,
 seller_revision integer not null references timeax_billing_private.seller_profile_revisions(revision),
 merchant text not null check(merchant ~ '^[A-Z0-9]{8,32}$'),
 base_seats integer not null check(base_seats in (30,50,100,200,500,1000)),
 extras integer not null check(extras between 0 and
   case base_seats when 30 then 10 when 1000 then 0 else 3 end),
 gross integer not null check(gross = case base_seats when 30 then 21900 when 50 then 33900
  when 100 then 59900 when 200 then 104900 when 500 then 229900 when 1000 then 399900 end + 490*extras),
 create_key uuid not null unique default gen_random_uuid(),
 capture_key uuid not null unique default gen_random_uuid(),
 lifecycle text not null default 'open' check(lifecycle in ('open','capturing','cancelled')),
 provider_order text check(provider_order ~ '^[A-Z0-9]{8,32}$'),
 created_at timestamptz not null default now(),
 check(create_key<>capture_key),
 unique(mode,provider_order)
);
create unique index paypal_first_purchase_one_open_per_payer
 on timeax_billing_private.paypal_first_purchase (mode,payer_kind,payer_id) where lifecycle<>'cancelled';
create table timeax_billing_private.paypal_purchased_term(
 order_id uuid primary key references timeax_billing_private.paypal_first_purchase(order_id),
 mode text not null check(mode in ('sandbox','live')),
 provider_capture text not null check(provider_capture ~ '^[A-Z0-9]{8,32}$'),
 seats integer not null check(seats between 30 and 1000),
 starts_at timestamptz not null,
 ends_at timestamptz not null check(ends_at>starts_at),
 unique(mode,provider_capture)
);
alter table timeax_billing_private.paypal_first_purchase enable row level security;
alter table timeax_billing_private.paypal_purchased_term enable row level security;
revoke all on timeax_billing_private.paypal_first_purchase,timeax_billing_private.paypal_purchased_term
 from public,anon,authenticated,service_role,timeax_checkout_login;

-- The caller MUST bind mode to trusted configuration and actor to the
-- verified server session. Postgres rechecks exact organization membership.
-- Settlements must be verified via Orders API; a browser return is not proof.
create function timeax_api.paypal_first_purchase(
 p_action text, p_mode text, p_kind text, p_payer uuid, p_order uuid, p_data jsonb, p_issuer text, p_subject text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
declare q timeax_billing_private.paypal_first_purchase%rowtype;
        term timeax_billing_private.paypal_purchased_term%rowtype;
        paid_at timestamptz;
        seats_used bigint;
        route_revision integer;
        route_merchant text;
begin
 if p_mode is null or p_mode not in ('sandbox','live')
  or p_kind is null or p_kind not in ('agency','factory') or p_payer is null
  or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>900 then
  raise exception 'invalid checkout context' using errcode='22023';
 end if;
 if p_issuer is distinct from 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1' or p_subject is null then
  raise exception 'checkout membership denied' using errcode='42501';
 end if;
 perform 1 from timeax_core.identities i join timeax_core.identity_issuers u on u.issuer=i.issuer
  join timeax_core.memberships m on m.identity_id=i.id join timeax_core.organizations o on o.id=m.organization_id
  where i.issuer=p_issuer and i.subject=p_subject and i.active and u.active
   and m.state='active' and o.state='active' and o.id=p_payer and o.kind=p_kind
   and ((o.kind='agency' and m.role='agency_admin') or (o.kind='factory' and m.role='factory_admin'))
  for share of i,u,m,o;
 if not found then raise exception 'checkout membership denied' using errcode='42501'; end if;
 if p_action='summary' then
  select t.* into term from timeax_billing_private.paypal_purchased_term t
   join timeax_billing_private.paypal_first_purchase o using(order_id)
   where o.mode=p_mode and t.mode=p_mode and o.payer_kind=p_kind and o.payer_id=p_payer;
  if not found then
   select * into q from timeax_billing_private.paypal_first_purchase
    where mode=p_mode and payer_kind=p_kind and payer_id=p_payer and lifecycle='capturing';
   if found then return jsonb_build_object('state','pending','orderId',q.order_id); end if;
  end if;
  if p_mode='sandbox' and term.order_id is not null and
   to_regprocedure('timeax_billing_private.sandbox_seat_roster(uuid,text,uuid,timestamptz)') is not null then
   select occupied into seats_used
    from timeax_billing_private.sandbox_seat_roster(p_payer,p_kind,null,clock_timestamp());
  end if;
  return jsonb_build_object('state',case when term.order_id is null then 'available'
   when term.starts_at<=now() and now()<term.ends_at then 'active' else 'expired' end,
   'seats',term.seats,'startsAt',term.starts_at,'endsAt',term.ends_at)
   || case when seats_used is null then '{}'::jsonb else jsonb_build_object('seatsUsed',seats_used) end;
 elsif p_action='create' then
  if p_order is not null or not (p_data ?& array['baseSeats','extras','gross']) then
   raise exception 'invalid checkout quote' using errcode='22023';
  end if;
  -- A completed or unfinished order is never re-pointed. Acquire the shared
  -- selection lock for new orders only; admin changes take an exclusive lock.
  if p_data->'useRouting'='true'::jsonb then
   if p_mode<>'sandbox' then raise exception 'Live seller routing is disabled' using errcode='42501'; end if;
   select * into q from timeax_billing_private.paypal_first_purchase
    where mode=p_mode and payer_kind=p_kind and payer_id=p_payer and lifecycle<>'cancelled' for update;
   if not found then
    select s.revision,b.merchant into route_revision,route_merchant
     from timeax_billing_private.sandbox_paypal_selection s
     join timeax_billing_private.sandbox_paypal_sellers b using(revision)
     where s.singleton and b.enabled for share of s,b;
    if not found then return jsonb_build_object('state','seller-unavailable'); end if;
   end if;
  else
   route_revision=(p_data->>'sellerRevision')::int;
   route_merchant=p_data->>'merchant';
  end if;
  if q.order_id is null then
  insert into timeax_billing_private.paypal_first_purchase(mode,payer_kind,payer_id,seller_revision,merchant,base_seats,extras,gross)
  values(p_mode,p_kind,p_payer,route_revision,route_merchant,
   (p_data->>'baseSeats')::int,(p_data->>'extras')::int,(p_data->>'gross')::int)
  on conflict(mode,payer_kind,payer_id) where lifecycle<>'cancelled' do nothing;
  select * into q from timeax_billing_private.paypal_first_purchase
   where mode=p_mode and payer_kind=p_kind and payer_id=p_payer and lifecycle<>'cancelled' for update;
  end if;
  if q.order_id is null or q.base_seats is distinct from (p_data->>'baseSeats')::int
   or q.extras is distinct from (p_data->>'extras')::int
   or q.gross is distinct from (p_data->>'gross')::int then
   return jsonb_build_object('state','another-order-exists','orderId',q.order_id);
  end if;
 elsif p_action in ('read','attach','claim','cancel','settle') then
  select * into q from timeax_billing_private.paypal_first_purchase
   where order_id=p_order and mode=p_mode and payer_kind=p_kind and payer_id=p_payer for update;
  if not found then return jsonb_build_object('state','not-found'); end if;
  if q.lifecycle='cancelled' then return jsonb_build_object('state','cancelled','orderId',q.order_id); end if;
  if p_action='cancel' then
   if q.lifecycle<>'open' then return jsonb_build_object('state','cannot-cancel','orderId',q.order_id); end if;
   update timeax_billing_private.paypal_first_purchase set lifecycle='cancelled' where order_id=q.order_id;
   return jsonb_build_object('state','cancelled','orderId',q.order_id);
  elsif p_action='claim' then
   if q.provider_order is null or q.provider_order is distinct from p_data->>'providerOrder' then
    raise exception 'cannot claim checkout capture' using errcode='22023';
   end if;
   update timeax_billing_private.paypal_first_purchase set lifecycle='capturing' where order_id=q.order_id;
   return jsonb_build_object('state','capturing','orderId',q.order_id);
  elsif p_action='attach' then
   if coalesce(p_data->>'providerOrder','') !~ '^[A-Z0-9]{8,32}$'
    or (q.provider_order is not null and q.provider_order is distinct from p_data->>'providerOrder') then
    raise exception 'unexpected provider order' using errcode='22023';
   end if;
   if q.provider_order is null then
    update timeax_billing_private.paypal_first_purchase set provider_order=p_data->>'providerOrder'
     where order_id=q.order_id returning * into q;
   end if;
  elsif p_action='settle' then
   if q.lifecycle<>'capturing' or q.provider_order is null or q.provider_order is distinct from p_data->>'providerOrder'
    or q.merchant is distinct from p_data->>'merchant' or q.gross is distinct from (p_data->>'gross')::int
    or p_data->>'currency' is distinct from 'PLN' or p_data->>'status' is distinct from 'COMPLETED'
    or p_data->'final' is distinct from 'true'::jsonb
    or coalesce(p_data->>'capture','') !~ '^[A-Z0-9]{8,32}$'
    or coalesce(p_data->>'paidAt','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then
    raise exception 'settlement does not match quote' using errcode='22023';
   end if;
   paid_at=(p_data->>'paidAt')::timestamptz;
   if paid_at<q.created_at-interval '2 minutes' or paid_at>now()+interval '2 minutes' then
    raise exception 'unexpected settlement timestamp' using errcode='22023';
   end if;
   insert into timeax_billing_private.paypal_purchased_term(order_id,mode,provider_capture,seats,starts_at,ends_at)
   values(q.order_id,q.mode,p_data->>'capture',q.base_seats+q.extras,paid_at,((paid_at at time zone 'UTC')+interval '1 month') at time zone 'UTC')
   on conflict(order_id) do nothing;
   select * into term from timeax_billing_private.paypal_purchased_term where order_id=q.order_id;
   if term.provider_capture is distinct from p_data->>'capture' or term.starts_at is distinct from paid_at then
    raise exception 'cannot replace settled capture' using errcode='22023';
   end if;
  end if;
 else
  raise exception 'invalid checkout operation' using errcode='22023';
 end if;
 select * into term from timeax_billing_private.paypal_purchased_term where order_id=q.order_id;
 return jsonb_build_object('state',case when term.order_id is not null then 'settled'
  when q.lifecycle='capturing' then 'capturing' when q.provider_order is not null then 'awaiting-approval' else 'quoted' end,
  'orderId',q.order_id,'sellerRevision',q.seller_revision,'merchant',q.merchant,
  'organizationId',q.payer_id,'gross',q.gross,'planSeats',q.base_seats+q.extras,'providerOrder',q.provider_order,
  'createKey',q.create_key,'captureKey',q.capture_key,
  'startsAt',term.starts_at,'endsAt',term.ends_at);
end
$$;
revoke all on function timeax_api.paypal_first_purchase(text,text,text,uuid,uuid,jsonb,text,text)
 from public,anon,authenticated,service_role;
grant execute on function timeax_api.paypal_first_purchase(text,text,text,uuid,uuid,jsonb,text,text) to timeax_checkout_login;
commit;
