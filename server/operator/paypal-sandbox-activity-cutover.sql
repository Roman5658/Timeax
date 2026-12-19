-- Acceptance fixture only. No live trigger, role grant or data change.
-- The operator seeds fictional workspaces; no inference from NIP, identity or roster.
begin;
create table timeax_billing_private.sandbox_activity_policy (
 workspace_id uuid primary key references timeax_core.organizations(id) on delete cascade,
 cutover_at timestamptz not null,
 trial_from timestamptz,
 trial_until timestamptz,
 test_exception boolean not null default false,
 check ((trial_from is null)=(trial_until is null)),
 check (trial_until is null or trial_until=trial_from+interval '336 hours')
);
alter table timeax_billing_private.sandbox_activity_policy enable row level security;
revoke all on timeax_billing_private.sandbox_activity_policy
 from public,anon,authenticated,service_role,timeax_checkout_login;

-- Use a server clock, locked canonical workspace, active scoped actor and
-- persisted shift ID when integrating. No values here come from a browser.
create function timeax_billing_private.sandbox_activity_decision(
 p_workspace uuid,p_action text,p_now timestamptz,p_from timestamptz,p_until timestamptz
) returns text language plpgsql stable security invoker
set search_path=pg_catalog,pg_temp as $$
declare scope timeax_billing_private.sandbox_activity_policy%rowtype;
        coverage tstzmultirange;
        active_now boolean;
        covered boolean;
        from_covered boolean;
begin
 if p_now is null or p_action is null or p_action not in
  ('start','manual','finish','timesheet','projection') then
  raise exception 'invalid activity decision arguments' using errcode='22023';
 end if;
 select * into scope from timeax_billing_private.sandbox_activity_policy where workspace_id=p_workspace;
 if not found or p_now<scope.cutover_at then return 'not_enforced'; end if;
 if p_action<>'start' and (p_from is null or p_until is null or p_until<=p_from or
    (p_action='finish' and p_until is distinct from p_now)) then
  raise exception 'invalid activity interval' using errcode='22023';
 end if;
 if scope.test_exception then return 'allow'; end if;

 select coalesce(range_agg(w.period),'{}'::tstzmultirange) into coverage from (
  select tstzrange(scope.trial_from,scope.trial_until,'[)') as period where scope.trial_from is not null
  union all
  select tstzrange(t.starts_at,t.ends_at,'[)')
   from timeax_billing_private.paypal_purchased_term t join timeax_billing_private.paypal_first_purchase q
   on q.order_id=t.order_id and q.mode=t.mode
   where q.payer_id=p_workspace and q.lifecycle='capturing' and t.mode='sandbox'
 ) w;
 active_now:=coverage @> p_now;
 if p_action='start' then return case when active_now then 'allow' else 'billing_required' end; end if;
 covered:=coverage @> tstzrange(p_from,p_until,'[)');
 from_covered:=(coverage @> p_from) or p_from<scope.cutover_at;
 if p_action='finish' then
  -- Always preserve closure of an already-authorized record. A crossing
  -- record is retained privately: route to explicit review/covered segments,
  -- never make its unpaid minutes visible in an agency report automatically.
  return case when covered then 'allow' when from_covered then 'close_private_review'
              else 'close_private_unpaid' end;
 end if;
 if p_action='projection' then
  -- Archive access is separate: only old, already-published snapshots may use
  -- the archive lane (normal authorization). Never recompute them from new rows.
  return case when covered then 'allow' else 'billing_required' end;
 end if;
 return case when active_now and covered then 'allow' else 'billing_required' end;
end
$$;
revoke all on function timeax_billing_private.sandbox_activity_decision(uuid,text,timestamptz,timestamptz,timestamptz)
 from public,anon,authenticated,service_role,timeax_checkout_login;
commit;
