-- Factory admins can read the login email of their active leader at an owned site.
-- Read-only. Does not expose worker emails, pending invitations, or auth credentials.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
CREATE ROLE timeax_leader_contact_login NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1;
CREATE FUNCTION timeax_api.leader_contact(p_org uuid,p_site uuid,p_leader uuid,p_issuer text,p_subject text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_email text;
BEGIN
 IF session_user<>'timeax_leader_contact_login'
  OR p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1' THEN
  RAISE EXCEPTION 'Leader contact denied' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM timeax_core.identities i JOIN timeax_core.identity_issuers j ON j.issuer=i.issuer
  JOIN timeax_core.memberships m ON m.identity_id=i.id JOIN timeax_core.organizations o ON o.id=m.organization_id
  JOIN timeax_core.worksites w ON w.owner_organization_id=o.id
  WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active AND j.active
   AND m.state='active' AND m.role='factory_admin' AND m.organization_kind='factory' AND o.kind='factory' AND o.state='active'
   AND o.id=p_org AND w.id=p_site AND w.active
  FOR SHARE OF i,j,m,o,w;
 IF NOT FOUND THEN RAISE EXCEPTION 'Leader contact denied' USING ERRCODE='42501'; END IF;
 SELECT CASE WHEN a.email_confirmed_at IS NOT NULL AND COALESCE(a.is_anonymous,false)=false THEN a.email ELSE NULL END INTO v_email
  FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id AND i.issuer=p_issuer AND i.active
  JOIN timeax_core.worksite_membership_grants g ON g.membership_id=m.id AND g.worksite_id=p_site AND g.organization_id=p_org
  LEFT JOIN auth.users a ON a.id::text=i.subject
  WHERE m.id=p_leader AND m.organization_id=p_org AND m.organization_kind='factory' AND m.role='team_leader' AND m.state='active'
    AND g.state='active' AND g.valid_from<=statement_timestamp() AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp())
  FOR SHARE OF m,i,g;
 IF NOT FOUND THEN RAISE EXCEPTION 'Leader contact denied' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('organizationId',p_org,'siteId',p_site,'leaderId',p_leader,'email',v_email);
END $$;
ALTER FUNCTION timeax_api.leader_contact(uuid,uuid,uuid,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION timeax_api.leader_contact(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA timeax_api TO timeax_leader_contact_login;
GRANT EXECUTE ON FUNCTION timeax_api.leader_contact(uuid,uuid,uuid,text,text) TO timeax_leader_contact_login;
