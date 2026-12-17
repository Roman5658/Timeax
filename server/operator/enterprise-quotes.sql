-- Additive, quotes only. This migration cannot charge or activate a subscription.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
CREATE ROLE timeax_enterprise_quote_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1;
CREATE TABLE timeax_core.enterprise_quotes (
 organization_id uuid PRIMARY KEY REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0),
 stage text NOT NULL CHECK(stage IN ('requested','offered','accepted')),
 seats integer NOT NULL CHECK(seats BETWEEN 1001 AND 1000000),
 gross integer CHECK(gross BETWEEN 100 AND 100000000),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((gross IS NULL)=(stage='requested'))
);
CREATE INDEX enterprise_quote_queue ON timeax_core.enterprise_quotes(stage,updated_at,organization_id);
CREATE TABLE timeax_core.enterprise_quote_audit (
 organization_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 revision integer NOT NULL,
 stage text NOT NULL,
 seats integer NOT NULL,
 gross integer,
 changed_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,revision)
);
ALTER TABLE timeax_core.enterprise_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.enterprise_quote_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.enterprise_quotes,timeax_core.enterprise_quote_audit FROM PUBLIC,anon,authenticated,service_role,timeax_enterprise_quote_login;
CREATE FUNCTION timeax_api.enterprise_quote(p_action text,p_org uuid,p_issuer text,p_subject text,p_revision integer,p_seats integer,p_gross integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v timeax_core.enterprise_quotes%ROWTYPE;
DECLARE lock_needed boolean:=p_action IN ('request','offer','accept');
BEGIN
 IF session_user<>'timeax_enterprise_quote_login' THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 IF p_action IN ('list','offer') THEN
  -- Owner identity and origin are checked by the separate server admin route.
  IF p_issuer IS NOT NULL OR p_subject IS NOT NULL THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
  IF p_action='list' THEN
   RETURN jsonb_build_object('pending',(SELECT count(*) FROM timeax_core.enterprise_quotes e JOIN timeax_core.organizations o ON o.id=e.organization_id WHERE o.state='active' AND e.stage='requested'),
    'requests',coalesce((SELECT jsonb_agg(q.data ORDER BY q.sort_stage,q.updated_at DESC,q.org_id) FROM (
     SELECT jsonb_build_object('organizationId',e.organization_id,'name',o.name,'revision',e.revision,'stage',e.stage,'seats',e.seats,'gross',e.gross) AS data,
      CASE e.stage WHEN 'requested' THEN 0 WHEN 'offered' THEN 1 ELSE 2 END AS sort_stage,e.updated_at,e.organization_id AS org_id
     FROM timeax_core.enterprise_quotes e JOIN timeax_core.organizations o ON o.id=e.organization_id
     WHERE o.state='active' AND o.kind IN ('agency','factory')
     ORDER BY sort_stage,e.updated_at DESC,e.organization_id LIMIT 100
    ) q),'[]'::jsonb));
  END IF;
 ELSIF p_action IN ('view','request','accept') THEN
  IF p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1' THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM timeax_core.identities i JOIN timeax_core.identity_issuers u ON u.issuer=i.issuer
   JOIN timeax_core.memberships m ON m.identity_id=i.id JOIN timeax_core.organizations o ON o.id=m.organization_id
   WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active AND u.active AND m.state='active'
    AND o.state='active' AND o.id=p_org AND ((o.kind='agency' AND m.role='agency_admin') OR (o.kind='factory' AND m.role='factory_admin'))
   FOR SHARE OF i,u,m;
  IF NOT FOUND THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 ELSE RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 IF lock_needed THEN
  PERFORM 1 FROM timeax_core.organizations o WHERE o.id=p_org AND o.state='active' AND o.kind IN ('agency','factory') FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 END IF;
 SELECT * INTO v FROM timeax_core.enterprise_quotes WHERE organization_id=p_org;
 IF lock_needed THEN
  IF p_revision IS NULL OR p_revision NOT BETWEEN 0 AND 2147483646 OR p_revision<>coalesce(v.revision,0) THEN
   RETURN jsonb_build_object('state','changed'); END IF;
  IF p_action='request' AND (v.stage IS NULL OR v.stage='requested') THEN
   IF p_seats IS NULL OR p_seats NOT BETWEEN 1001 AND 1000000 THEN RAISE EXCEPTION 'Invalid' USING ERRCODE='22023'; END IF;
   INSERT INTO timeax_core.enterprise_quotes(organization_id,revision,stage,seats,gross) VALUES(p_org,p_revision+1,'requested',p_seats,NULL)
    ON CONFLICT(organization_id) DO UPDATE SET revision=excluded.revision,seats=excluded.seats,updated_at=clock_timestamp()
    RETURNING * INTO v;
  ELSIF p_action='offer' AND v.stage IN ('requested','offered') THEN
   IF p_gross IS NULL OR p_gross NOT BETWEEN 100 AND 100000000 THEN RAISE EXCEPTION 'Invalid' USING ERRCODE='22023'; END IF;
   UPDATE timeax_core.enterprise_quotes SET revision=revision+1,stage='offered',gross=p_gross,updated_at=clock_timestamp()
    WHERE organization_id=p_org RETURNING * INTO v;
  ELSIF p_action='accept' AND v.stage='offered' THEN
   UPDATE timeax_core.enterprise_quotes SET revision=revision+1,stage='accepted',updated_at=clock_timestamp()
    WHERE organization_id=p_org RETURNING * INTO v;
  ELSE RETURN jsonb_build_object('state','changed'); END IF;
  INSERT INTO timeax_core.enterprise_quote_audit VALUES(p_org,v.revision,v.stage,v.seats,v.gross,v.updated_at);
 END IF;
 RETURN jsonb_build_object('organizationId',p_org,'revision',coalesce(v.revision,0),'stage',v.stage,'seats',v.seats,'gross',v.gross);
END $$;
ALTER FUNCTION timeax_api.enterprise_quote(text,uuid,text,text,integer,integer,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_api.enterprise_quote(text,uuid,text,text,integer,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_enterprise_quote_login;
GRANT EXECUTE ON FUNCTION timeax_api.enterprise_quote(text,uuid,text,text,integer,integer,integer) TO timeax_enterprise_quote_login;
