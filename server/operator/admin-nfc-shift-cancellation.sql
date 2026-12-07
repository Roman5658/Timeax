-- Additive, operator-only. Apply after owner support and canonical shift cancellation.
-- Deployment gate: no password/login or owner enrollment is supplied by this migration.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';

-- Keep cancelled rows out of legacy admin shift reads, and reject stale correction attempts.
-- Replace only exact known clauses and abort the whole transaction on any drift.
DO $guard_existing$
DECLARE
 f regprocedure:='timeax_core.owner_support_shifts(text,uuid,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(f);
 anchors text[]:=ARRAY[
  $a$FROM memberships m JOIN timeax_core.timecard_shifts s ON s.membership_id=m.id AND s.organization_id=m.organization_id
     WHERE s.local_date BETWEEN v_from AND v_to$a$,
  $a$IF v_before.revision>=999999999 OR v_before.local_date$a$,
  $a$WHERE s.membership_id=v_member AND s.id<>v_id AND s.start_at<v_end$a$
 ];
 replacements text[]:=ARRAY[
  $a$FROM memberships m JOIN timeax_core.timecard_shifts s ON s.membership_id=m.id AND s.organization_id=m.organization_id
     WHERE s.cancelled_at IS NULL AND s.local_date BETWEEN v_from AND v_to$a$,
  $a$IF v_before.cancelled_at IS NOT NULL OR v_before.revision>=999999999 OR v_before.local_date$a$,
  $a$WHERE s.cancelled_at IS NULL AND s.membership_id=v_member AND s.id<>v_id AND s.start_at<v_end$a$
 ];
BEGIN
 IF (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid=f)<>'postgres' THEN RAISE EXCEPTION 'Unexpected support function owner'; END IF;
 FOR i IN 1..array_length(anchors,1) LOOP
  IF length(d)-length(replace(d,anchors[i],''))<>length(anchors[i]) THEN
   RAISE EXCEPTION 'Unexpected support shift definition; confirm migration baseline'; END IF;
  d:=replace(d,anchors[i],replacements[i]);
 END LOOP;
 EXECUTE d;
END
$guard_existing$;
CREATE ROLE timeax_owner_nfc_cancel_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;

CREATE FUNCTION timeax_api.admin_cancel_nfc(p_issuer text,p_subject uuid,p_session text,p_action text,p_account uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $cancel_nfc$
DECLARE
 v_actor uuid; v_identity uuid; v_id uuid; v_member uuid; v_org uuid; v_site uuid;
 v_entry timeax_core.timecard_shifts%ROWTYPE;
 v_from date; v_to date; v_revision integer; v_reason text; v_op uuid; v_at timestamptz;
 v_before jsonb; v_after jsonb;
BEGIN
 IF session_user<>'timeax_owner_nfc_cancel_login' OR p_issuer IS NULL OR p_subject IS NULL OR p_account IS NULL
  OR p_session IS NULL OR p_session !~ '^[a-f0-9]{64}$'
  OR p_action IS NULL OR p_action NOT IN ('list','preview','cancel') OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
  OR octet_length(p_input::text)>1024 THEN RETURN jsonb_build_object('state','blocked'); END IF;
 SELECT i.id INTO v_actor FROM timeax_core.owner_support_shift_config c
 JOIN timeax_core.identities i ON i.id=c.actor_identity AND i.issuer=p_issuer AND i.subject=p_subject::text AND i.active
 JOIN timeax_core.identity_issuers ii ON ii.issuer=i.issuer AND ii.active
 JOIN timeax_core.web_sessions ws ON ws.subject=p_subject AND ws.token_digest=p_session AND ws.expires_at>clock_timestamp()
 JOIN auth.users a ON a.id=p_subject AND a.email_confirmed_at IS NOT NULL AND a.is_anonymous IS NOT TRUE AND a.deleted_at IS NULL
  AND (a.banned_until IS NULL OR a.banned_until<=clock_timestamp())
 WHERE c.singleton FOR SHARE OF c,i,ii,ws,a;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','owner-required'); END IF;
 SELECT i.id INTO v_identity FROM auth.users a
 JOIN timeax_core.identities i ON i.issuer=p_issuer AND i.subject=a.id::text
 WHERE a.id=p_account AND a.deleted_at IS NULL FOR SHARE OF a,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','missing'); END IF;

 IF p_action='list' THEN
  IF NOT (p_input ?& ARRAY['from','to']) OR (p_input-ARRAY['from','to'])<>'{}'::jsonb
   OR COALESCE(p_input->>'from','') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
   OR COALESCE(p_input->>'to','') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' THEN RETURN jsonb_build_object('state','blocked'); END IF;
  v_from:=(p_input->>'from')::date; v_to:=(p_input->>'to')::date;
  IF v_to-v_from NOT BETWEEN 0 AND 30 THEN RETURN jsonb_build_object('state','blocked'); END IF;
  RETURN (SELECT jsonb_build_object('state','ready','ids',COALESCE(jsonb_agg(q.id),'[]'::jsonb))
   FROM (SELECT s.id FROM timeax_core.memberships m
    JOIN timeax_core.timecard_shifts s ON s.membership_id=m.id AND s.organization_id=m.organization_id
    JOIN timeax_core.timecard_revisions r ON r.shift_id=s.id AND r.revision=1 AND r.reason='created through stationary NFC'
     AND r.input->>'source'='nfc-stationary-web'
    WHERE m.identity_id=v_identity AND m.role='worker' AND m.state='active' AND s.cancelled_at IS NULL
     AND s.local_date BETWEEN v_from AND v_to AND s.revision<999999999
     AND NOT EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=s.worksite_id AND c.organization_id=s.organization_id
      AND c.date_from<=(s.end_at AT TIME ZONE 'Europe/Warsaw')::date AND c.date_to>=s.local_date)
     AND NOT EXISTS(SELECT 1 FROM timeax_core.payroll_sources p WHERE p.member_id=s.membership_id AND p.agency_id=s.organization_id
      AND p.payload->'rows' @> jsonb_build_array(jsonb_build_object('id',s.id)))
    ORDER BY s.local_date DESC,s.start_at DESC,s.id LIMIT 200) q);
 END IF;

 IF NOT (p_input ?& ARRAY['id','revision']) OR (p_input-ARRAY['id','revision','reason'])<>'{}'::jsonb
  OR COALESCE(p_input->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  OR jsonb_typeof(p_input->'revision') IS DISTINCT FROM 'number'
  OR COALESCE(p_input->>'revision','') !~ '^[1-9][0-9]{0,8}$'
  OR (p_action='preview' AND p_input?'reason') THEN RETURN jsonb_build_object('state','blocked'); END IF;
 IF p_action='cancel' THEN
  v_reason:=p_input->>'reason';
  IF jsonb_typeof(p_input->'reason') IS DISTINCT FROM 'string' OR length(v_reason) NOT BETWEEN 3 AND 200
   OR btrim(v_reason)<>v_reason OR v_reason ~ '[[:cntrl:]]' THEN RETURN jsonb_build_object('state','blocked'); END IF;
 END IF;
 v_id:=(p_input->>'id')::uuid; v_revision:=(p_input->>'revision')::int;
 SELECT s.membership_id,s.organization_id,s.worksite_id INTO v_member,v_org,v_site
 FROM timeax_core.timecard_shifts s JOIN timeax_core.memberships m ON m.id=s.membership_id AND m.organization_id=s.organization_id
 JOIN timeax_core.organizations o ON o.id=s.organization_id AND o.kind='agency' AND o.state='active'
 JOIN timeax_core.worksites w ON w.id=s.worksite_id AND w.owner_organization_id=s.organization_id AND w.active
 WHERE s.id=v_id AND m.identity_id=v_identity AND m.role='worker' AND m.state='active' FOR SHARE OF m,o,w;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','missing'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-site/'||v_site,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('timecards-worker/'||v_member,0));
 SELECT s.* INTO v_entry FROM timeax_core.timecard_shifts s
 WHERE s.id=v_id AND s.membership_id=v_member AND s.organization_id=v_org AND s.worksite_id=v_site FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','missing'); END IF;
 IF v_entry.cancelled_at IS NOT NULL OR v_entry.revision<>v_revision THEN RETURN jsonb_build_object('state','changed'); END IF;
 IF v_entry.revision>=999999999
  OR NOT EXISTS(SELECT 1 FROM timeax_core.timecard_revisions r WHERE r.shift_id=v_id AND r.revision=1
   AND r.reason='created through stationary NFC' AND r.input->>'source'='nfc-stationary-web')
  OR EXISTS(SELECT 1 FROM timeax_core.internal_timecards c WHERE c.worksite_id=v_site AND c.organization_id=v_org
   AND c.date_from<=(v_entry.end_at AT TIME ZONE 'Europe/Warsaw')::date AND c.date_to>=v_entry.local_date)
  OR EXISTS(SELECT 1 FROM timeax_core.payroll_sources p WHERE p.member_id=v_member AND p.agency_id=v_org
   AND p.payload->'rows' @> jsonb_build_array(jsonb_build_object('id',v_id)))
  OR EXISTS(SELECT 1 FROM timeax_core.earlier_shift_requests q WHERE q.agency_id=v_org AND q.worker_id=v_member
   AND ((q.state='pending' AND q.input->>'id'=v_id::text) OR (q.state='approved' AND q.shift_id=v_id)))
  THEN RETURN jsonb_build_object('state','blocked'); END IF;
 v_at:=clock_timestamp();
 IF NOT EXISTS(SELECT 1 FROM timeax_core.web_sessions ws WHERE ws.subject=p_subject AND ws.token_digest=p_session AND ws.expires_at>v_at)
  THEN RETURN jsonb_build_object('state','owner-required'); END IF;
 v_before:=jsonb_build_object('state','recorded','revision',v_entry.revision,'localDate',v_entry.local_date,
  'startTime',to_char(v_entry.start_at AT TIME ZONE 'Europe/Warsaw','HH24:MI'),'endTime',to_char(v_entry.end_at AT TIME ZONE 'Europe/Warsaw','HH24:MI'),
  'paidMinutes',v_entry.data->'paidMinutes');
 IF p_action='preview' THEN RETURN jsonb_build_object('state','preview','id',v_id,'shift',v_before); END IF;

 v_op:=gen_random_uuid();
 UPDATE timeax_core.timecard_shifts s SET cancelled_at=v_at,updated_at=v_at,revision=revision+1
 WHERE s.id=v_id AND s.organization_id=v_org AND s.worksite_id=v_site AND s.membership_id=v_member AND s.revision=v_revision
  AND s.cancelled_at IS NULL RETURNING s.* INTO v_entry;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','changed'); END IF;
 v_after:=v_before||jsonb_build_object('state','cancelled','revision',v_entry.revision);
 INSERT INTO timeax_core.timecard_revisions(shift_id,revision,actor_identity,operation_id,input,data,reason)
 VALUES(v_id,v_entry.revision,v_actor,v_op,jsonb_build_object('action','owner-cancel-nfc','revision',v_revision,'reason',v_reason),v_entry.data,'owner cancelled stationary NFC shift');
 INSERT INTO timeax_core.owner_support_audit(account_id,action,object_id,reason,before_data,after_data)
 VALUES(p_account,'cancel-nfc-shift',v_id,v_reason,v_before,v_after||jsonb_build_object('actorIdentity',v_actor,'operationId',v_op));
 RETURN jsonb_build_object('state','cancelled','id',v_id);
END
$cancel_nfc$;
ALTER FUNCTION timeax_api.admin_cancel_nfc(text,uuid,text,text,uuid,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_api.admin_cancel_nfc(text,uuid,text,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_owner_nfc_cancel_login;
GRANT EXECUTE ON FUNCTION timeax_api.admin_cancel_nfc(text,uuid,text,text,uuid,jsonb) TO timeax_owner_nfc_cancel_login;
COMMIT;
