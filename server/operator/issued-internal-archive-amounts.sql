-- Additive, read-only lane: canonical payroll function and ACL are not changed.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
CREATE ROLE timeax_issued_archive_owner NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE timeax_issued_archive_login NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION CONNECTION LIMIT 2;
GRANT USAGE ON SCHEMA timeax_core TO timeax_issued_archive_owner;
GRANT USAGE ON SCHEMA timeax_api TO timeax_issued_archive_owner,timeax_issued_archive_login;
GRANT SELECT(id,issuer,subject,active) ON timeax_core.identities TO timeax_issued_archive_owner;
GRANT SELECT(issuer,active) ON timeax_core.identity_issuers TO timeax_issued_archive_owner;
GRANT SELECT(id,organization_id,organization_kind,identity_id,role,state) ON timeax_core.memberships TO timeax_issued_archive_owner;
GRANT SELECT(id,kind,state) ON timeax_core.organizations TO timeax_issued_archive_owner;
GRANT SELECT(id,organization_id,worksite_id,date_from,date_to,snapshot) ON timeax_core.internal_timecards TO timeax_issued_archive_owner;
GRANT SELECT(id,agency_id,member_id,kind,source_id,source,source_sha256) ON timeax_core.payroll_drafts TO timeax_issued_archive_owner;
GRANT SELECT(id,document,sha256) ON timeax_core.payroll_publications TO timeax_issued_archive_owner;
CREATE POLICY issued_archive_only ON timeax_core.identities FOR SELECT TO timeax_issued_archive_owner USING (active);
CREATE POLICY issued_archive_only ON timeax_core.identity_issuers FOR SELECT TO timeax_issued_archive_owner USING (active);
CREATE POLICY issued_archive_only ON timeax_core.memberships FOR SELECT TO timeax_issued_archive_owner USING (role='agency_admin' AND state='active' AND organization_kind='agency');
CREATE POLICY issued_archive_only ON timeax_core.organizations FOR SELECT TO timeax_issued_archive_owner USING (kind='agency' AND state='active');
CREATE POLICY issued_archive_only ON timeax_core.internal_timecards FOR SELECT TO timeax_issued_archive_owner USING (snapshot->>'source'='internal-agency' AND snapshot->>'status'='archived');
CREATE POLICY issued_archive_only ON timeax_core.payroll_drafts FOR SELECT TO timeax_issued_archive_owner USING (kind='internal');
CREATE POLICY issued_archive_only ON timeax_core.payroll_publications FOR SELECT TO timeax_issued_archive_owner USING (document#>>'{source,kind}'='internal');

CREATE FUNCTION timeax_api.issued_internal_archive_amounts(p_issuer text,p_subject text,p_org uuid,p_archive uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $read$
DECLARE lv jsonb;
BEGIN
 WITH admin AS MATERIALIZED (
  SELECT m.id FROM timeax_core.identities i JOIN timeax_core.identity_issuers r ON r.issuer=i.issuer
  JOIN timeax_core.memberships m ON m.identity_id=i.id JOIN timeax_core.organizations g ON g.id=m.organization_id
  WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active AND r.active
    AND g.id=p_org AND g.kind='agency' AND g.state='active' AND m.state='active'
    AND m.organization_kind='agency' AND m.role='agency_admin'
 ), archive AS MATERIALIZED (
  SELECT a.id,a.worksite_id,a.date_from,a.date_to,a.snapshot FROM timeax_core.internal_timecards a
  WHERE EXISTS (SELECT 1 FROM admin) AND a.id=p_archive AND a.organization_id=p_org
    AND a.date_from BETWEEN date '2000-01-01' AND date '2099-12-01'
    AND a.date_from=date_trunc('month',a.date_from::timestamp)::date
    AND a.date_to=(a.date_from+interval '1 month -1 day')::date
    AND a.snapshot @> jsonb_build_object('organizationId',p_org,'worksiteId',a.worksite_id,'version',1,
     'source','internal-agency','status','archived','timeZone','Europe/Warsaw','dateFrom',a.date_from,'dateTo',a.date_to)
    AND (CASE WHEN jsonb_typeof(a.snapshot->'rows')='array'
          THEN jsonb_array_length(a.snapshot->'rows') BETWEEN 1 AND 10000 ELSE false END)
 ), lines AS MATERIALIZED (
  SELECT v AS js FROM archive a CROSS JOIN LATERAL jsonb_array_elements(a.snapshot->'rows') v
 ), roster AS MATERIALIZED (
  SELECT l.js->>'membershipId' w,
    jsonb_agg(jsonb_build_array(l.js->'id',l.js->'membershipId',l.js->'revision',l.js->'data') ORDER BY l.js->>'id') AS proof
  FROM lines l CROSS JOIN archive a
  GROUP BY l.js->>'membershipId'
  HAVING bool_and(((l.js->>'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    AND l.js->>'membershipId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    AND l.js->>'revision' ~ '^[1-9][0-9]{0,8}$'
    AND jsonb_typeof(l.js->'revision')='number'
    AND l.js#>>'{data,localDate}' BETWEEN to_char(a.date_from,'YYYY-MM-DD') AND to_char(a.date_to,'YYYY-MM-DD')) IS TRUE))
 ), issued AS MATERIALIZED (
  SELECT q.member_id,d.document->'calculation' c
  FROM archive a JOIN timeax_core.payroll_drafts q ON q.agency_id=p_org AND q.kind='internal' AND q.source_id=a.id
    JOIN timeax_core.payroll_publications d ON d.id=q.id JOIN roster r ON r.w=q.member_id::text
  WHERE (SELECT count(*)=count(DISTINCT js->>'id') FROM lines)
    AND q.source @> jsonb_build_object('kind','internal','agencyId',p_org,'sourceId',p_archive,
      'siteId',a.worksite_id,'workerKey',q.member_id,'dateFrom',a.date_from,'dateTo',a.date_to,'timeZone','Europe/Warsaw')
    AND d.document @> jsonb_build_object('id',d.id,'version',1,'type','timeax-payslip','sourceSha256',q.source_sha256)
    AND q.source_sha256=encode(sha256(convert_to(q.source::text,'UTF8')),'hex')
    AND d.document->'source'=q.source
    AND d.sha256=encode(sha256(convert_to(d.document::text,'UTF8')),'hex')
    AND r.proof=CASE WHEN jsonb_typeof(q.source->'rows')='array' THEN
      (SELECT jsonb_agg(jsonb_build_array(v->'id',v->'membershipId',v->'revision',v->'data') ORDER BY v->>'id')
       FROM jsonb_array_elements(q.source->'rows') v) END
 ), amount AS MATERIALIZED (
  SELECT member_id, CASE WHEN c->>'currency'='PLN' AND c->>'method'='actual-canonical-v1' AND jsonb_typeof(c->'grossCents')='number'
   AND jsonb_typeof(c->'netCents')='number' AND jsonb_typeof(c->'deductionCents')='number'
   AND c->>'grossCents' ~ '^[0-9]{1,10}$' AND c->>'netCents' ~ '^[0-9]{1,10}$' AND c->>'deductionCents' ~ '^[0-9]{1,10}$'
   THEN CASE WHEN (c->>'grossCents')::bigint BETWEEN 0 AND 1000000000
    AND (c->>'netCents')::bigint=(c->>'grossCents')::bigint-(c->>'deductionCents')::bigint
    THEN jsonb_build_object('workerKey',member_id,'grossCents',c->'grossCents','netCents',c->'netCents') END END AS value
  FROM issued
 )
 SELECT jsonb_build_object('organizationId',p_org,'membershipId',admin.id,'role','agency_admin',
    'sourceId',a.id,'kind','internal','siteId',a.worksite_id,
    'dateFrom',to_char(a.date_from,'YYYY-MM-DD'),'dateTo',to_char(a.date_to,'YYYY-MM-DD'),
    'amounts',COALESCE((SELECT jsonb_agg(v.value ORDER BY v.member_id) FROM amount v WHERE v.value IS NOT NULL),'[]'))
 INTO lv FROM archive a CROSS JOIN admin;
 IF lv IS NULL THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 RETURN lv;
END;
$read$;
-- PostgreSQL 17 requires SET membership and target CREATE for non-superuser ownership transfer.
GRANT timeax_issued_archive_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE GRANTED BY CURRENT_USER;
GRANT CREATE ON SCHEMA timeax_api TO timeax_issued_archive_owner;
ALTER FUNCTION timeax_api.issued_internal_archive_amounts(text,text,uuid,uuid) OWNER TO timeax_issued_archive_owner;
SET LOCAL ROLE timeax_issued_archive_owner;
REVOKE ALL ON FUNCTION timeax_api.issued_internal_archive_amounts(text,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION timeax_api.issued_internal_archive_amounts(text,text,uuid,uuid) TO timeax_issued_archive_login;
RESET ROLE;
REVOKE CREATE ON SCHEMA timeax_api FROM timeax_issued_archive_owner;
REVOKE timeax_issued_archive_owner FROM CURRENT_USER GRANTED BY CURRENT_USER;
COMMIT;
