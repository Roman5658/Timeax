-- Effective dates are evaluated against the canonical Warsaw work day, not
-- the calendar at issue, the worksite, or a separately supplied preview.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='20s';
DO $precondition$
BEGIN
 IF current_user<>'postgres'
   OR (SELECT relowner FROM pg_class WHERE oid='timeax_core.factory_own_staff_payslips'::regclass)<>current_user::regrole
   OR (SELECT proowner FROM pg_proc WHERE oid='timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)'::regprocedure)<>current_user::regrole
   OR (SELECT proowner FROM pg_proc WHERE oid='timeax_core.factory_own_staff_pay_json(timeax_core.factory_own_staff_payslips)'::regprocedure)<>current_user::regrole
   OR encode(sha256(convert_to(pg_get_functiondef('timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)'::regprocedure),'UTF8')),'hex')<>'da471f79e080499666d10cdf1a0c2bede76810444688e0c4b124335ad8596d8c'
   OR encode(sha256(convert_to(pg_get_functiondef('timeax_core.factory_own_staff_pay_json(timeax_core.factory_own_staff_payslips)'::regprocedure),'UTF8')),'hex')<>'664b102b3466c16bc18b397935fd3a957ba8b104cd4ff99e1029cf795ae14eab'
 THEN RAISE EXCEPTION 'Unexpected factory payroll predecessor; review dated rate migration';END IF;
END $precondition$;

ALTER TABLE timeax_core.factory_own_staff_payslips ADD COLUMN rate_overrides jsonb
 CHECK (rate_overrides IS NULL OR jsonb_typeof(rate_overrides)='array');

CREATE FUNCTION timeax_core.factory_own_staff_rate_periods(p_rows jsonb,p_month date,p_overrides jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog','pg_temp' AS $body$
DECLARE item jsonb; previous_to date; from_day date; to_day date; p_rate int; used_minutes int;
 result jsonb:='[]'::jsonb;
BEGIN
 IF jsonb_typeof(p_overrides) IS DISTINCT FROM 'array' OR jsonb_array_length(p_overrides)>31
 THEN RAISE EXCEPTION 'Invalid own staff dated rates' USING ERRCODE='22023';END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_overrides) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT(item ?& ARRAY['from','to','rateCents'])
     OR (item-ARRAY['from','to','rateCents'])<>'{}'::jsonb
     OR jsonb_typeof(item->'from') IS DISTINCT FROM 'string' OR jsonb_typeof(item->'to') IS DISTINCT FROM 'string'
     OR item->>'from' !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' OR item->>'to' !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
     OR jsonb_typeof(item->'rateCents') IS DISTINCT FROM 'number' OR item->>'rateCents' !~ '^[0-9]{1,7}$'
  THEN RAISE EXCEPTION 'Invalid own staff dated rates' USING ERRCODE='22023';END IF;
  from_day:=(item->>'from')::date;to_day:=(item->>'to')::date;p_rate:=(item->>'rateCents')::int;
  IF from_day<p_month OR to_day>=(p_month+interval '1 month')::date OR to_day<from_day
    OR from_day<=previous_to OR p_rate NOT BETWEEN 1 AND 1000000
  THEN RAISE EXCEPTION 'Invalid own staff dated rates' USING ERRCODE='22023';END IF;
  SELECT COALESCE(sum((value#>>'{data,paidMinutes}')::int),0) INTO used_minutes
  FROM jsonb_array_elements(p_rows) WHERE (value#>>'{data,localDate}')::date BETWEEN from_day AND to_day;
  result:=result||jsonb_build_array(item||jsonb_build_object('paidMinutes',used_minutes));
  previous_to:=to_day;
 END LOOP;
 RETURN NULLIF(result,'[]'::jsonb);
END $body$;
REVOKE ALL ON FUNCTION timeax_core.factory_own_staff_rate_periods(jsonb,date,jsonb)
 FROM PUBLIC,anon,authenticated,service_role,timeax_factory_timecards_login,timeax_factory_timecards_owner;

DO $patch$
DECLARE action_fn constant regprocedure:='timeax_core.factory_own_staff_action(uuid,uuid,text,uuid,text,jsonb)'::regprocedure;
 json_fn constant regprocedure:='timeax_core.factory_own_staff_pay_json(timeax_core.factory_own_staff_payslips)'::regprocedure;
 d text:=pg_get_functiondef(action_fn); pay_json text:=pg_get_functiondef(json_fn);
BEGIN
 EXECUTE replace(pay_json,$old$  'issuedAt',s.issued_at);$old$,$new$  'issuedAt',s.issued_at)
  ||CASE WHEN s.rate_overrides IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('rateOverrides',s.rate_overrides) END;$new$);
 d:=replace(d,$old$ after_id uuid;$old$,$new$ after_id uuid; rate_snapshot jsonb; weighted_extra bigint;$new$);
 d:=replace(d,$old$       ORDER BY (state='pending') DESC,created_at DESC,id DESC) FROM notices),'[]'))$old$,$new$       ORDER BY (state='pending') DESC,created_at DESC,id DESC) FROM notices),'[]'))
      ||CASE WHEN admin THEN jsonb_build_object('datedRatesEnabled',true) ELSE '{}'::jsonb END$new$);
 d:=replace(d,$old$   OR (p_input-ARRAY['organizationId','month','workerId','sheetId','rateCents','deductions','revision','operationId'])<>'{}'::jsonb$old$,$new$   OR (p_input-ARRAY['organizationId','month','workerId','sheetId','rateCents','deductions','revision','operationId','rateOverrides'])<>'{}'::jsonb$new$);
 d:=replace(d,$old$    THEN RAISE EXCEPTION 'Staff draft changed' USING ERRCODE='23505';END IF;
  ELSE
   IF NOT(p_input ?& ARRAY['id','revision','confirmed','operationId'])$old$,$new$    THEN RAISE EXCEPTION 'Staff draft changed' USING ERRCODE='23505';END IF;
   IF pay.rate_overrides IS NOT NULL AND NOT(p_input?'rateOverrides')
    THEN RAISE EXCEPTION 'Reload staff dated rates before editing' USING ERRCODE='23505';END IF;
  ELSE
   IF NOT(p_input ?& ARRAY['id','revision','confirmed','operationId'])$new$);
 d:=replace(d,$old$   gross:=round(minutes::numeric*r_amount/60)::bigint;net:=gross-deduct;$old$,$new$   rate_snapshot:=timeax_core.factory_own_staff_rate_periods(out_doc->'rows',v_month,COALESCE(p_input->'rateOverrides','[]'::jsonb));
   SELECT COALESCE(sum((value->>'paidMinutes')::bigint*((value->>'rateCents')::int-r_amount)),0)
    INTO weighted_extra FROM jsonb_array_elements(rate_snapshot);
   gross:=round((minutes::numeric*r_amount+weighted_extra)/60)::bigint;net:=gross-deduct;$new$);
 d:=replace(d,$old$paid_minutes,gross_cents,net_cents,deduction_cents,revision)
    VALUES(p_org,v_month,v_worker,sheet.id,r_amount,p_input->'deductions',minutes,gross,net,deduct,1)$old$,$new$paid_minutes,gross_cents,net_cents,deduction_cents,revision,rate_overrides)
    VALUES(p_org,v_month,v_worker,sheet.id,r_amount,p_input->'deductions',minutes,gross,net,deduct,1,rate_snapshot)$new$);
 d:=replace(d,$old$paid_minutes=minutes,gross_cents=gross,net_cents=net,deduction_cents=deduct,revision=revision+1$old$,$new$paid_minutes=minutes,gross_cents=gross,net_cents=net,deduction_cents=deduct,rate_overrides=rate_snapshot,revision=revision+1$new$);
 EXECUTE d;
END $patch$;
COMMIT;
