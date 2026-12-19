-- Isolated acceptance only. Explicit synthetic workspace IDs; no production enablement.
-- Apply after paypal-first-purchase.sql. Empty scope leaves all existing flows alone.
begin;
create table timeax_billing_private.sandbox_seat_enforcement (
 payer_id uuid primary key references timeax_core.organizations(id) on delete cascade,
 writer_epoch bigint not null default 0
);
alter table timeax_billing_private.sandbox_seat_enforcement enable row level security;
revoke all on timeax_billing_private.sandbox_seat_enforcement
 from public,anon,authenticated,service_role,timeax_checkout_login;

-- Shared by the guard and summary, so visibility follows the same reservations.
create function timeax_billing_private.sandbox_seat_roster(p_payer uuid,p_kind text,p_identity uuid,at_now timestamptz)
returns table(occupied bigint,already_held boolean) language sql volatile security invoker
set search_path=pg_catalog,pg_temp as $roster$
 select count(distinct m.identity_id),coalesce(bool_or(m.identity_id=p_identity),false)
  from timeax_core.memberships m
  where m.organization_id=p_payer and m.state='active' and m.role='worker'
   and (p_kind='agency' or exists (
    select 1 from timeax_core.worksite_membership_grants g
    join timeax_core.worksites w on w.id=g.worksite_id and w.owner_organization_id=p_payer
    where g.organization_id=p_payer and g.membership_id=m.id
     and g.state='active' and (g.valid_until is null or g.valid_until>at_now)
   ))
  having exists(select 1 from timeax_billing_private.sandbox_seat_enforcement where payer_id=p_payer);
$roster$;
revoke all on function timeax_billing_private.sandbox_seat_roster(uuid,text,uuid,timestamptz)
 from public,anon,authenticated,service_role,timeax_checkout_login;

-- Use a row write, not just a snapshot, to serialize competing seat admissions.
-- Existing assignments do not require a seat twice. Factory future assignments
-- reserve one seat before their start; inactive identities with an active
-- membership also retain their reservation until the membership is ended.
create function timeax_billing_private.sandbox_require_seat(p_payer uuid,p_kind text,p_identity uuid)
returns void language plpgsql volatile security invoker
set search_path=pg_catalog,pg_temp as $$
declare at_now timestamptz;
        occupied bigint;
        already_held boolean;
        cap integer;
begin
 update timeax_billing_private.sandbox_seat_enforcement
  set writer_epoch=writer_epoch+1 where payer_id=p_payer;
 if not found then return; end if;
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'sandbox seat admission requires read committed' using errcode='40001';
 end if;
 at_now:=clock_timestamp();
 select r.occupied,r.already_held into occupied,already_held
  from timeax_billing_private.sandbox_seat_roster(p_payer,p_kind,p_identity,at_now) r;
 if already_held then return; end if;
 select t.seats into cap
 from timeax_billing_private.paypal_purchased_term t
 join timeax_billing_private.paypal_first_purchase q on q.order_id=t.order_id
 where q.mode='sandbox' and t.mode='sandbox' and q.payer_id=p_payer and q.payer_kind=p_kind
   and t.starts_at<=at_now and t.ends_at>at_now;
 if cap is null then raise exception 'no active seat entitlement' using errcode='TXS01'; end if;
 if occupied>=cap then raise exception 'worker seat capacity reached' using errcode='TXS02'; end if;
end
$$;
revoke all on function timeax_billing_private.sandbox_require_seat(uuid,text,uuid)
 from public,anon,authenticated,service_role,timeax_checkout_login;

create function timeax_billing_private.sandbox_seat_membership_before()
returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare k text;
begin
 if new.role<>'worker' or new.state<>'active' or not exists(
  select 1 from timeax_billing_private.sandbox_seat_enforcement where payer_id=new.organization_id
 ) then return new; end if;
 if tg_op='UPDATE' and old.organization_id=new.organization_id and old.identity_id=new.identity_id
  and old.role='worker' and old.state='active' then return new; end if;
 select kind into k from timeax_core.organizations where id=new.organization_id and state='active';
 if k='agency' or (k='factory' and exists(
  select 1 from timeax_core.worksite_membership_grants g
   join timeax_core.worksites w on w.id=g.worksite_id and w.owner_organization_id=new.organization_id
   where g.organization_id=new.organization_id and g.membership_id=new.id and g.state='active'
    and (g.valid_until is null or g.valid_until>clock_timestamp())
 )) then
  perform timeax_billing_private.sandbox_require_seat(new.organization_id,k,new.identity_id);
 end if;
 return new;
end
$$;
revoke all on function timeax_billing_private.sandbox_seat_membership_before()
 from public,anon,authenticated,service_role,timeax_checkout_login;

create function timeax_billing_private.sandbox_seat_grant_before()
returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare identity_id uuid;
begin
 if new.state<>'active' or (new.valid_until is not null and new.valid_until<=clock_timestamp())
 or not exists(select 1 from timeax_billing_private.sandbox_seat_enforcement p where p.payer_id=new.organization_id)
 then return new; end if;
 select m.identity_id into identity_id from timeax_core.memberships m
  join timeax_core.organizations o on o.id=m.organization_id and o.kind='factory' and o.state='active'
  join timeax_core.worksites w on w.id=new.worksite_id and w.owner_organization_id=o.id
 where m.id=new.membership_id and m.organization_id=new.organization_id and m.role='worker' and m.state='active';
 if not found then return new; end if;
 perform timeax_billing_private.sandbox_require_seat(new.organization_id,'factory',identity_id);
 return new;
end
$$;
revoke all on function timeax_billing_private.sandbox_seat_grant_before()
 from public,anon,authenticated,service_role,timeax_checkout_login;

create trigger sandbox_paid_seat_membership
 before insert or update of organization_id,identity_id,role,state on timeax_core.memberships
 for each row execute function timeax_billing_private.sandbox_seat_membership_before();
create trigger sandbox_paid_seat_grant
 before insert or update of organization_id,worksite_id,membership_id,state,valid_from,valid_until on timeax_core.worksite_membership_grants
 for each row execute function timeax_billing_private.sandbox_seat_grant_before();
commit;
