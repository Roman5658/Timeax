-- Add individual date-based gross rates to canonical monthly factory payslip drafts.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';

DO $pre$
DECLARE target constant regprocedure:='timeax_api.payslips(text,text,text,jsonb)'::regprocedure;
BEGIN
 IF current_user<>'postgres'
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_payroll_owner'::regrole
  OR encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'6ed8ae63c58c7a52ce94bc37af06970489c2adffc99287d7d99a818d061c421d'
 THEN RAISE EXCEPTION 'Unexpected Timeax payroll predecessor';END IF;
END $pre$;

-- Pure calculation from the approved canonical source; no persistent rate edits.
CREATE FUNCTION timeax_core.factory_payroll_dated_gross(p_source jsonb,p_values jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $body$
DECLARE first_day date; last_day date; previous_day date; effective date; cents bigint; v jsonb; periods jsonb; k int; assigned jsonb; n bigint; rows_count bigint; unique_count bigint; completed_count bigint; entries_count bigint; totals bigint; computed bigint;
BEGIN
 IF jsonb_typeof(p_values) IS DISTINCT FROM 'object'
    OR NOT (p_values ?& ARRAY['mode','amountCents','knownNetCents','ratePeriods','deductions','note'])
    OR (p_values-ARRAY['mode','amountCents','knownNetCents','ratePeriods','deductions','note'])<>'{}'::jsonb
    OR p_values->>'mode' IS DISTINCT FROM 'gross-periods'
    OR p_values->'amountCents' IS DISTINCT FROM 'null'::jsonb OR p_values->'knownNetCents' IS DISTINCT FROM 'null'::jsonb
    OR p_source->>'kind' IS DISTINCT FROM 'factory' OR p_source->'factoryMonthly' IS DISTINCT FROM 'true'::jsonb
    OR jsonb_typeof(p_source->'rows') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'Invalid dated payroll inputs' USING ERRCODE='22023';END IF;
 first_day:=(p_source->>'dateFrom')::date;last_day:=(p_source->>'dateTo')::date;
 IF first_day IS NULL OR last_day IS NULL OR extract(day from first_day)<>1 OR last_day<>(first_day+interval '1 month - 1 day')::date
 THEN RAISE EXCEPTION 'Dated rates require entire calendar month' USING ERRCODE='22023';END IF;
 periods:=p_values->'ratePeriods';
 IF jsonb_typeof(periods) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Rate periods required' USING ERRCODE='22023';END IF;
 k:=jsonb_array_length(periods);
 IF k NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'Rate periods required' USING ERRCODE='22023';END IF;
 FOR v IN SELECT value FROM jsonb_array_elements(periods) LOOP
  IF jsonb_typeof(v) IS DISTINCT FROM 'object' OR NOT (v ?& ARRAY['effectiveOn','cents']) OR (v-ARRAY['effectiveOn','cents'])<>'{}'::jsonb
   OR jsonb_typeof(v->'effectiveOn') IS DISTINCT FROM 'string' OR v->>'effectiveOn' !~ '^20[0-9]{2}-(0[1-9]|1[0-2])-([0-2][0-9]|3[01])$'
   OR jsonb_typeof(v->'cents') IS DISTINCT FROM 'number' OR v->>'cents' !~ '^[0-9]{1,7}$'
  THEN RAISE EXCEPTION 'Invalid dated rate' USING ERRCODE='22023';END IF;
  effective:=(v->>'effectiveOn')::date;cents:=(v->>'cents')::bigint;
  IF cents NOT BETWEEN 1 AND 1000000 OR effective NOT BETWEEN first_day AND last_day
   OR (previous_day IS NULL AND effective<>first_day) OR (previous_day IS NOT NULL AND effective<=previous_day)
  THEN RAISE EXCEPTION 'Rates must be unique, start on day one and remain inside this month' USING ERRCODE='22023';END IF;
  previous_day:=effective;
 END LOOP;

 WITH source_rows AS MATERIALIZED(
  SELECT r->>'id' AS shift_id,r->>'membershipId' AS member_id,
    (r#>>'{data,localDate}')::date AS work_day,
    (r#>>'{data,paidMinutes}')::int AS minutes,
    (r#>>'{data,endAt}')::timestamptz AS ended_at
  FROM jsonb_array_elements(p_source->'rows') r
 ), effective_rates AS MATERIALIZED(
  SELECT (x->>'effectiveOn')::date AS since,(x->>'cents')::bigint AS price
  FROM jsonb_array_elements(periods) x
 ), picked AS (
  SELECT r.*,rate.since,rate.price FROM source_rows r LEFT JOIN LATERAL
   (SELECT e.* FROM effective_rates e WHERE e.since<=r.work_day ORDER BY e.since DESC LIMIT 1) rate ON true
 )
 SELECT count(*),count(DISTINCT shift_id),count(*) FILTER(WHERE ended_at<=statement_timestamp()),
   count(*) FILTER(WHERE price IS NOT NULL AND work_day BETWEEN first_day AND last_day AND minutes>0 AND member_id=p_source->>'workerKey'),
   sum(minutes),round(sum(minutes::numeric*price)/60)::bigint,
   jsonb_agg(jsonb_build_object('shiftId',shift_id,'date',work_day,'minutes',minutes,'rateId',NULL,'basis','gross',
     'cents',price,'effectiveOn',since,'scope','draft-period') ORDER BY work_day,shift_id)
 INTO rows_count,unique_count,completed_count,entries_count,totals,computed,assigned FROM picked;
 n:=(p_source->>'paidMinutes')::bigint;
 IF completed_count<>rows_count THEN RAISE EXCEPTION 'A monthly factory shift has not ended' USING ERRCODE='23505';END IF;
 IF rows_count=0 OR unique_count<>rows_count OR entries_count<>rows_count OR totals IS DISTINCT FROM n OR n NOT BETWEEN 1 AND 527040 OR computed IS NULL
 THEN RAISE EXCEPTION 'Dated rates must cover all approved shifts' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('grossCents',computed,'rateSnapshot',assigned);
END $body$;
REVOKE ALL ON FUNCTION timeax_core.factory_payroll_dated_gross(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role,timeax_payroll_login;
GRANT EXECUTE ON FUNCTION timeax_core.factory_payroll_dated_gross(jsonb,jsonb) TO timeax_payroll_owner;

CREATE TEMP TABLE payslip_dated_rate_lease ON COMMIT DROP AS
 SELECT m.admin_option,m.inherit_option,m.set_option FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_payroll_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 IF NOT pg_has_role(current_user,'timeax_payroll_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_payroll_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 END IF;
END $lease$;
DO $rpc$
DECLARE target constant regprocedure:='timeax_api.payslips(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
BEGIN
 IF cardinality(string_to_array(d,$from$   'settings',CASE WHEN is_owner THEN COALESCE((SELECT to_jsonb(s) FROM timeax_core.payroll_settings s WHERE s.agency_id=org),jsonb_build_object('enabled',false,'auto_draft',false,'revision',0)) ELSE NULL END,$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected payslip dated-rate anchor 0'; END IF;
 d:=replace(d,$from$   'settings',CASE WHEN is_owner THEN COALESCE((SELECT to_jsonb(s) FROM timeax_core.payroll_settings s WHERE s.agency_id=org),jsonb_build_object('enabled',false,'auto_draft',false,'revision',0)) ELSE NULL END,$from$,$to$   'factoryRatePeriodsEnabled',true,
   'settings',CASE WHEN is_owner THEN COALESCE((SELECT to_jsonb(s) FROM timeax_core.payroll_settings s WHERE s.agency_id=org),jsonb_build_object('enabled',false,'auto_draft',false,'revision',0)) ELSE NULL END,$to$);
 IF cardinality(string_to_array(d,$from$val jsonb;calc jsonb;line jsonb;doc jsonb;gross bigint;net bigint;$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected payslip dated-rate anchor 1'; END IF;
 d:=replace(d,$from$val jsonb;calc jsonb;line jsonb;doc jsonb;gross bigint;net bigint;$from$,$to$val jsonb;calc jsonb;line jsonb;doc jsonb;period_calc jsonb;gross bigint;net bigint;$to$);
 IF cardinality(string_to_array(d,$from$     IF val->>'mode'='saved-rates' THEN$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected payslip dated-rate anchor 2'; END IF;
 d:=replace(d,$from$     IF val->>'mode'='saved-rates' THEN$from$,$to$     IF val->>'mode'='gross-periods' THEN
      IF d.kind<>'factory' OR d.source->'factoryMonthly' IS DISTINCT FROM 'true'::jsonb
       THEN RAISE EXCEPTION 'Dated rates require monthly factory payroll' USING ERRCODE='22023';END IF;
      IF NOT EXISTS(SELECT 1 FROM timeax_core.payroll_sources ps WHERE ps.kind='factory' AND ps.agency_id=org AND ps.member_id=d.member_id
       AND ps.source_id=d.source_id AND ps.payload=d.source)
       THEN RAISE EXCEPTION 'Monthly factory hours changed' USING ERRCODE='23505';END IF;
      period_calc:=timeax_core.factory_payroll_dated_gross(d.source,val);
      gross:=(period_calc->>'grossCents')::bigint;net:=gross-deductions;
     ELSIF val ? 'ratePeriods' THEN
      RAISE EXCEPTION 'Dated rates require dated rate method' USING ERRCODE='22023';
     ELSIF val->>'mode'='saved-rates' THEN$to$);
 IF cardinality(string_to_array(d,$from$'rateSnapshot',CASE WHEN val->>'mode'='saved-rates' THEN d.rate_snapshot ELSE '[]'::jsonb END$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected payslip dated-rate anchor 3'; END IF;
 d:=replace(d,$from$'rateSnapshot',CASE WHEN val->>'mode'='saved-rates' THEN d.rate_snapshot ELSE '[]'::jsonb END$from$,$to$'rateSnapshot',CASE WHEN val->>'mode'='gross-periods' THEN period_calc->'rateSnapshot' WHEN val->>'mode'='saved-rates' THEN d.rate_snapshot ELSE '[]'::jsonb END$to$);
 IF cardinality(string_to_array(d,$from$IF NOT FOUND OR NOT (is_owner OR mem.role='accountant' AND d.assignee_id=mem.id) THEN RAISE EXCEPTION 'Assigned draft required'$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected payslip dated-rate scope anchor 0'; END IF;
 d:=replace(d,$from$IF NOT FOUND OR NOT (is_owner OR mem.role='accountant' AND d.assignee_id=mem.id) THEN RAISE EXCEPTION 'Assigned draft required'$from$,$to$IF NOT FOUND OR (is_owner OR mem.role='accountant' AND d.assignee_id=mem.id) IS NOT TRUE THEN RAISE EXCEPTION 'Assigned draft required'$to$);
 IF cardinality(string_to_array(d,$from$IF NOT FOUND OR NOT (is_owner OR mem.role='accountant' AND d.assignee_id=mem.id OR mem.role='worker' AND d.member_id=mem.id) THEN RAISE EXCEPTION 'Unavailable'$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected payslip dated-rate scope anchor 1'; END IF;
 d:=replace(d,$from$IF NOT FOUND OR NOT (is_owner OR mem.role='accountant' AND d.assignee_id=mem.id OR mem.role='worker' AND d.member_id=mem.id) THEN RAISE EXCEPTION 'Unavailable'$from$,$to$IF NOT FOUND OR (is_owner OR mem.role='accountant' AND d.assignee_id=mem.id OR mem.role='worker' AND d.member_id=mem.id) IS NOT TRUE THEN RAISE EXCEPTION 'Unavailable'$to$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'b0e7acd39fbd31bf737ddc558dfcb03621c98da570f37c7ab0368d2ee969a168'
 THEN RAISE EXCEPTION 'Unexpected dated rate payslip result';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'b0e7acd39fbd31bf737ddc558dfcb03621c98da570f37c7ab0368d2ee969a168'
 THEN RAISE EXCEPTION 'Unexpected persisted dated rate payslip result';END IF;
END $rpc$;
DO $restore$
DECLARE prior record; current_options record;
BEGIN
 SELECT * INTO prior FROM pg_temp.payslip_dated_rate_lease;
 SELECT m.admin_option,m.inherit_option,m.set_option INTO current_options FROM pg_auth_members m
 WHERE m.roleid='timeax_payroll_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
 IF prior IS NOT DISTINCT FROM current_options THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_payroll_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_payroll_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $restore$;
COMMIT;
