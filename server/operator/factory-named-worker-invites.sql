-- Separate email-bound own-factory invitations; the legacy opaque code actions are unchanged.
BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
DO $pre$
DECLARE target constant regprocedure:='timeax_api.factory_registration(text,text,text,jsonb)'::regprocedure;
BEGIN
 IF current_user<>'postgres'
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'timeax_factory_registration_owner'::regrole
  OR encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'80b228f9e3ef354f7e2aff1ece4ca92ff5059db59ff624fb63a9c645970991d7'
  OR to_regprocedure('timeax_core.worker_terms_current(text,text)') IS NULL
 THEN RAISE EXCEPTION 'Unexpected Timeax named factory invite predecessor';END IF;
END $pre$;

-- Only a keyed digest and a masked address are stored; invite IDs never authorize a different recipient.
CREATE TABLE timeax_core.factory_named_worker_pepper(
 singleton boolean PRIMARY KEY CHECK(singleton), secret text NOT NULL
);
INSERT INTO timeax_core.factory_named_worker_pepper VALUES(true,gen_random_uuid()::text||gen_random_uuid()::text);
CREATE TABLE timeax_core.factory_named_worker_invites(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 factory_id uuid NOT NULL REFERENCES timeax_core.organizations(id) ON DELETE CASCADE,
 worksite_id uuid NOT NULL, issued_by uuid NOT NULL,
 email_digest bytea NOT NULL, email_masked text, first_name text, last_name text,
 starts_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), revoked_at timestamptz,
 claimed_at timestamptz, claimed_identity uuid, membership_id uuid,
 CHECK((claimed_at IS NULL)=(claimed_identity IS NULL) AND (claimed_at IS NULL)=(membership_id IS NULL))
);
CREATE UNIQUE INDEX factory_named_worker_open_email ON timeax_core.factory_named_worker_invites(factory_id,email_digest)
 WHERE revoked_at IS NULL AND claimed_at IS NULL;
CREATE INDEX factory_named_worker_admin_page ON timeax_core.factory_named_worker_invites(factory_id,created_at DESC,id DESC);
CREATE INDEX factory_named_worker_own_email ON timeax_core.factory_named_worker_invites(email_digest,expires_at,id)
 WHERE revoked_at IS NULL AND claimed_at IS NULL;
ALTER TABLE timeax_core.factory_named_worker_pepper ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.factory_named_worker_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.factory_named_worker_pepper,timeax_core.factory_named_worker_invites FROM
 PUBLIC,anon,authenticated,service_role,timeax_factory_registration_login,timeax_factory_registration_owner;

CREATE FUNCTION timeax_core.factory_named_worker_action(p_issuer text,p_subject text,p_principal uuid,p_action text,p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $body$
DECLARE target_org uuid; target_site uuid; invitation uuid; actor uuid; claimant uuid; recipient text; requester_email text; masked text;
 pepper text; addr_digest bytea; first_nm text; last_nm text; starts timestamptz; at_now timestamptz:=clock_timestamp();
 after_time timestamptz; after_id uuid; pending timeax_core.factory_named_worker_invites%ROWTYPE; worker_member timeax_core.memberships%ROWTYPE;
BEGIN
 IF session_user<>'timeax_factory_registration_login'
  OR p_issuer IS DISTINCT FROM 'https://rohgpgogsdtiltbocdao.supabase.co/auth/v1'
  OR p_subject IS NULL OR p_subject!~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
 THEN RAISE EXCEPTION 'Named factory worker action unavailable' USING ERRCODE='42501';END IF;
 claimant:=p_subject::uuid;
 SELECT lower(btrim(u.email)) INTO requester_email FROM auth.users u
 WHERE u.id=claimant AND u.email_confirmed_at IS NOT NULL AND u.is_anonymous IS FALSE AND u.deleted_at IS NULL
  AND (u.banned_until IS NULL OR u.banned_until<=at_now) FOR SHARE;
 IF requester_email IS NULL THEN RAISE EXCEPTION 'Verified email required' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM timeax_core.identity_issuers i WHERE i.issuer=p_issuer AND i.active FOR SHARE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM timeax_core.identities i WHERE i.issuer=p_issuer AND i.subject=p_subject AND NOT i.active)
 THEN RAISE EXCEPTION 'Verified account required' USING ERRCODE='42501';END IF;
 SELECT secret INTO STRICT pepper FROM timeax_core.factory_named_worker_pepper WHERE singleton;

 IF p_action IN ('invite-named-worker','list-named-worker-invites','revoke-named-worker-invite') THEN
  target_org:=(p_input->>'organizationId')::uuid;
  SELECT m.id INTO actor FROM timeax_core.memberships m
   JOIN timeax_core.organizations o ON o.id=m.organization_id AND o.kind='factory' AND o.state='active'
   JOIN timeax_core.identities i ON i.id=m.identity_id AND i.issuer=p_issuer AND i.subject=p_subject AND i.active
  WHERE m.organization_id=target_org AND m.organization_kind='factory' AND m.role='factory_admin' AND m.state='active' AND i.id=p_principal
  FOR SHARE OF m,o,i;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own factory administrator required' USING ERRCODE='42501';END IF;
  IF p_action='list-named-worker-invites' THEN
   IF (p_input-ARRAY['organizationId','before'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Invalid named invite list' USING ERRCODE='22023';END IF;
   IF p_input ? 'before' THEN
    after_time:=(p_input#>>'{before,createdAt}')::timestamptz;after_id:=(p_input#>>'{before,id}')::uuid;
    IF jsonb_typeof(p_input->'before') IS DISTINCT FROM 'object' OR ((p_input->'before')-ARRAY['createdAt','id'])<>'{}'::jsonb
      OR after_time IS NULL OR after_id IS NULL THEN RAISE EXCEPTION 'Invalid named invite cursor' USING ERRCODE='22023';END IF;
   END IF;
   RETURN (WITH picked AS MATERIALIZED(
    SELECT w.id,w.worksite_id,s.name,w.first_name,w.last_name,w.email_masked,w.starts_at,w.created_at,w.expires_at
    FROM timeax_core.factory_named_worker_invites w JOIN timeax_core.worksites s ON s.id=w.worksite_id AND s.owner_organization_id=target_org
    WHERE w.factory_id=target_org AND w.claimed_at IS NULL AND w.revoked_at IS NULL AND w.expires_at>at_now
      AND (after_time IS NULL OR (w.created_at,w.id)<(after_time,after_id))
    ORDER BY w.created_at DESC,w.id DESC LIMIT 11
   ), limited AS MATERIALIZED(SELECT * FROM picked ORDER BY created_at DESC,id DESC LIMIT 10)
   SELECT jsonb_build_object('organizationId',target_org,'items',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'organizationId',target_org,
    'worksiteId',worksite_id,'worksiteName',name,'firstName',first_name,'lastName',last_name,'emailMasked',email_masked,
    'startsAt',starts_at,'createdAt',created_at,'expiresAt',expires_at,'state','pending') ORDER BY created_at DESC,id DESC) FROM limited),'[]'),
    'next',CASE WHEN (SELECT count(*) FROM picked)>10 THEN
      (SELECT jsonb_build_object('createdAt',created_at,'id',id) FROM limited ORDER BY created_at,id LIMIT 1) END));
  END IF;
  IF p_action='revoke-named-worker-invite' THEN
   IF NOT(p_input ? 'invitationId') OR (p_input-ARRAY['organizationId','invitationId'])<>'{}'::jsonb
    THEN RAISE EXCEPTION 'Invalid named invite revoke' USING ERRCODE='22023';END IF;
   invitation:=(p_input->>'invitationId')::uuid;
   UPDATE timeax_core.factory_named_worker_invites w SET revoked_at=at_now,first_name=NULL,last_name=NULL,email_masked=NULL
   WHERE w.id=invitation AND w.factory_id=target_org AND w.claimed_at IS NULL AND w.revoked_at IS NULL RETURNING * INTO pending;
   IF NOT FOUND THEN
    SELECT * INTO pending FROM timeax_core.factory_named_worker_invites w
     WHERE w.id=invitation AND w.factory_id=target_org AND w.claimed_at IS NULL AND w.revoked_at IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Own pending named invite required' USING ERRCODE='42501';END IF;
   END IF;
   RETURN jsonb_build_object('organizationId',target_org,'id',pending.id,'state','revoked');
  END IF;
  IF NOT (p_input ?& ARRAY['organizationId','worksiteId','startsAt','firstName','lastName','email'])
   OR (p_input-ARRAY['organizationId','worksiteId','startsAt','firstName','lastName','email'])<>'{}'::jsonb
  THEN RAISE EXCEPTION 'Invalid named invite' USING ERRCODE='22023';END IF;
  target_site:=(p_input->>'worksiteId')::uuid;starts:=(p_input->>'startsAt')::timestamptz;
  first_nm:=btrim(p_input->>'firstName');last_nm:=btrim(p_input->>'lastName');recipient:=lower(btrim(p_input->>'email'));
  IF starts IS NULL OR NOT COALESCE(char_length(first_nm) BETWEEN 1 AND 59 AND char_length(last_nm) BETWEEN 1 AND 60,false)
   OR first_nm IS NULL OR last_nm IS NULL OR first_nm~'[[:cntrl:]@]' OR last_nm~'[[:cntrl:]@]' OR recipient IS NULL
   OR length(recipient)>254 OR recipient!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  THEN RAISE EXCEPTION 'Invalid named invite' USING ERRCODE='22023';END IF;
  PERFORM 1 FROM timeax_core.worksites w WHERE w.id=target_site AND w.owner_organization_id=target_org AND w.active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own site required' USING ERRCODE='42501';END IF;
  IF EXISTS(SELECT 1 FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id
     JOIN auth.users u ON i.subject=u.id::text AND i.issuer=p_issuer
      WHERE m.organization_id=target_org AND lower(btrim(u.email))=recipient)
  THEN RAISE EXCEPTION 'A member already exists in this factory' USING ERRCODE='23505';END IF;
  addr_digest:=sha256(convert_to(pepper||':'||recipient,'UTF8'));
  PERFORM pg_advisory_xact_lock(hashtextextended('factory-named-worker/'||target_org||'/'||encode(addr_digest,'hex'),0));
  -- Purge expired records from this new invite facility only, never real workers or grants.
  DELETE FROM timeax_core.factory_named_worker_invites w WHERE w.factory_id=target_org
   AND (w.claimed_at IS NULL AND w.expires_at<=at_now OR w.claimed_at<at_now-interval '30 days');
  IF EXISTS(SELECT 1 FROM timeax_core.factory_named_worker_invites w WHERE w.factory_id=target_org AND w.email_digest=addr_digest
   AND w.claimed_at IS NULL AND w.revoked_at IS NULL)
  THEN RAISE EXCEPTION 'A pending named invite already exists' USING ERRCODE='23505';END IF;
  masked:=left(split_part(recipient,'@',1),1)||'***@'||split_part(recipient,'@',2);
  INSERT INTO timeax_core.factory_named_worker_invites(factory_id,worksite_id,issued_by,email_digest,email_masked,first_name,last_name,starts_at,expires_at)
  VALUES(target_org,target_site,actor,addr_digest,masked,first_nm,last_nm,starts,at_now+interval '30 days') RETURNING * INTO pending;
  RETURN jsonb_build_object('id',pending.id,'organizationId',target_org,'worksiteId',target_site,'expiresAt',pending.expires_at,'state','pending');
 END IF;

 addr_digest:=sha256(convert_to(pepper||':'||requester_email,'UTF8'));
 IF p_action='self-named-worker-invites' THEN
  IF p_input<>'{}'::jsonb THEN RAISE EXCEPTION 'Invalid self invite list' USING ERRCODE='22023';END IF;
  RETURN (SELECT jsonb_build_object('items',COALESCE(jsonb_agg(q.doc ORDER BY q.expires_at,q.id),'[]')) FROM (
    SELECT w.id,w.expires_at,jsonb_build_object('id',w.id,'organizationId',w.factory_id,'organizationName',o.name,
      'worksiteId',w.worksite_id,'worksiteName',s.name,'startsAt',w.starts_at,'expiresAt',w.expires_at,
      'firstName',w.first_name,'lastName',w.last_name) AS doc
    FROM timeax_core.factory_named_worker_invites w
    JOIN timeax_core.organizations o ON o.id=w.factory_id AND o.kind='factory' AND o.state='active'
    JOIN timeax_core.worksites s ON s.id=w.worksite_id AND s.owner_organization_id=w.factory_id AND s.active
    JOIN timeax_core.memberships m ON m.id=w.issued_by AND m.organization_id=w.factory_id AND m.role='factory_admin' AND m.state='active'
    JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
    JOIN timeax_core.identity_issuers iss ON iss.issuer=i.issuer AND iss.active
    WHERE w.email_digest=addr_digest AND w.claimed_at IS NULL AND w.revoked_at IS NULL AND w.expires_at>at_now
    ORDER BY w.expires_at,w.id LIMIT 30
   ) q);
 END IF;

 IF p_action<>'claim-named-worker' OR NOT(p_input ? 'invitationId') OR (p_input-ARRAY['invitationId','confirmed'])<>'{}'::jsonb
   OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb
 THEN RAISE EXCEPTION 'Explicit invite acceptance required' USING ERRCODE='22023';END IF;
 IF NOT COALESCE(timeax_core.worker_terms_current(p_issuer,p_subject),false)
 THEN RAISE EXCEPTION 'Worker terms required' USING ERRCODE='42501';END IF;
 invitation:=(p_input->>'invitationId')::uuid;
 SELECT * INTO pending FROM timeax_core.factory_named_worker_invites w
  WHERE w.id=invitation AND w.email_digest=addr_digest AND w.revoked_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Named worker invite unavailable' USING ERRCODE='42501';END IF;
 IF pending.claimed_at IS NOT NULL THEN
  IF pending.claimed_identity IS DISTINCT FROM p_principal OR NOT EXISTS(
   SELECT 1 FROM timeax_core.worksite_membership_grants g JOIN timeax_core.memberships m ON m.id=g.membership_id
    AND m.id=pending.membership_id AND m.identity_id=p_principal AND m.role='worker' AND m.state='active'
   WHERE g.organization_id=pending.factory_id AND g.worksite_id=pending.worksite_id AND g.state='active')
  THEN RAISE EXCEPTION 'Named worker invite unavailable' USING ERRCODE='42501';END IF;
  RETURN jsonb_build_object('organizationId',pending.factory_id,'membershipId',pending.membership_id,'worksiteId',pending.worksite_id);
 END IF;
 IF pending.expires_at<=at_now THEN RAISE EXCEPTION 'Named worker invite unavailable' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('factory-worker/'||pending.factory_id||'/'||p_issuer||'/'||p_subject,0));
 PERFORM 1 FROM timeax_core.organizations o JOIN timeax_core.worksites s ON s.id=pending.worksite_id AND s.owner_organization_id=o.id AND s.active
 JOIN timeax_core.memberships m ON m.id=pending.issued_by AND m.organization_id=o.id AND m.role='factory_admin' AND m.state='active'
 JOIN timeax_core.identities i ON i.id=m.identity_id AND i.active
 JOIN timeax_core.identity_issuers iss ON iss.issuer=i.issuer AND iss.active
 WHERE o.id=pending.factory_id AND o.kind='factory' AND o.state='active' FOR SHARE OF o,s,m,i,iss;
 IF NOT FOUND THEN RAISE EXCEPTION 'Named worker invite unavailable' USING ERRCODE='42501';END IF;
 INSERT INTO timeax_core.identities(issuer,subject) VALUES(p_issuer,p_subject) ON CONFLICT(issuer,subject) DO NOTHING;
 SELECT i.id INTO actor FROM timeax_core.identities i WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Verified account required' USING ERRCODE='42501';END IF;
 INSERT INTO timeax_core.memberships(organization_id,organization_kind,identity_id,role)
 VALUES(pending.factory_id,'factory',actor,'worker') ON CONFLICT(organization_id,identity_id) DO NOTHING RETURNING * INTO worker_member;
 IF NOT FOUND THEN
  -- Another approved route may have won the same assignment; never reactivate or add an unrelated site.
  SELECT * INTO worker_member FROM timeax_core.memberships m WHERE m.organization_id=pending.factory_id AND m.organization_kind='factory'
   AND m.identity_id=actor AND m.role='worker' AND m.state='active' FOR SHARE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM timeax_core.worksite_membership_grants g
    WHERE g.organization_id=pending.factory_id AND g.worksite_id=pending.worksite_id AND g.membership_id=worker_member.id AND g.state='active')
  THEN RAISE EXCEPTION 'A different assignment already exists for this worker' USING ERRCODE='23505';END IF;
 ELSE
  INSERT INTO timeax_core.worksite_membership_grants(organization_id,worksite_id,membership_id,valid_from,state)
   VALUES(pending.factory_id,pending.worksite_id,worker_member.id,pending.starts_at,'active');
  UPDATE timeax_core.member_display_names n SET display_name=pending.first_name||' '||pending.last_name,
   revision=n.revision+1,checked_by=pending.issued_by,checked_at=at_now
  WHERE n.organization_id=pending.factory_id AND n.membership_id=worker_member.id AND n.display_name IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'New direct worker name slot unavailable' USING ERRCODE='22023';END IF;
  -- Canonical existing direct-worker proof; never make a bearer token recoverable.
  INSERT INTO timeax_core.factory_owned_worker_invitations(id,factory_id,worksite_id,issued_by,code_digest,expires_at,starts_at,claimed_identity,membership_id,claimed_at)
  VALUES(pending.id,pending.factory_id,pending.worksite_id,pending.issued_by,
   sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')),
   pending.expires_at,pending.starts_at,actor,worker_member.id,at_now);
 END IF;
 UPDATE timeax_core.factory_named_worker_invites SET claimed_at=at_now,claimed_identity=actor,membership_id=worker_member.id,
  first_name=NULL,last_name=NULL,email_masked=NULL WHERE id=pending.id;
 RETURN jsonb_build_object('organizationId',pending.factory_id,'membershipId',worker_member.id,'worksiteId',pending.worksite_id);
END $body$;
REVOKE ALL ON FUNCTION timeax_core.factory_named_worker_action(text,text,uuid,text,jsonb) FROM
 PUBLIC,anon,authenticated,service_role,timeax_factory_registration_login;
GRANT EXECUTE ON FUNCTION timeax_core.factory_named_worker_action(text,text,uuid,text,jsonb) TO timeax_factory_registration_owner;

CREATE TEMP TABLE factory_named_worker_role_lease ON COMMIT DROP AS
 SELECT m.admin_option,m.inherit_option,m.set_option FROM (SELECT 1) k LEFT JOIN pg_auth_members m
 ON m.roleid='timeax_factory_registration_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
DO $lease$
BEGIN
 IF NOT pg_has_role(current_user,'timeax_factory_registration_owner','USAGE') THEN
  EXECUTE 'GRANT timeax_factory_registration_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
 END IF;
END $lease$;
DO $rpc$
DECLARE target constant regprocedure:='timeax_api.factory_registration(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(target);
BEGIN
 IF cardinality(string_to_array(d,$from$ IF p_action='context' THEN$from$))<>2
  THEN RAISE EXCEPTION 'Unexpected named factory worker claim entry point'; END IF;
 d:=replace(d,$from$ IF p_action='context' THEN$from$,$to$ IF p_action IN ('invite-named-worker','list-named-worker-invites','self-named-worker-invites','claim-named-worker','revoke-named-worker-invite') THEN
  RETURN timeax_core.factory_named_worker_action(p_issuer,p_subject,principal,p_action,p_input);
 END IF;

 IF p_action='context' THEN$to$);
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'1b252d3ab4238354a57b542ed749a664a3f7e731172d15e4a4c474725702e557' THEN RAISE EXCEPTION 'Unexpected named worker claim definition';END IF;
 EXECUTE d;
 IF encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex')<>'1b252d3ab4238354a57b542ed749a664a3f7e731172d15e4a4c474725702e557'
  THEN RAISE EXCEPTION 'Unexpected persisted named worker claim definition';END IF;
END $rpc$;
DO $restore$
DECLARE prior record; current_options record;
BEGIN
 SELECT * INTO prior FROM pg_temp.factory_named_worker_role_lease;
 SELECT m.admin_option,m.inherit_option,m.set_option INTO current_options FROM pg_auth_members m
 WHERE m.roleid='timeax_factory_registration_owner'::regrole AND m.member=current_user::regrole AND m.grantor=current_user::regrole;
 IF prior IS NOT DISTINCT FROM current_options THEN RETURN;END IF;
 IF prior.admin_option IS NULL THEN
  EXECUTE 'REVOKE timeax_factory_registration_owner FROM postgres GRANTED BY postgres';
 ELSE
  EXECUTE format('GRANT timeax_factory_registration_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',
   prior.admin_option::text,prior.inherit_option::text,prior.set_option::text);
 END IF;
END $restore$;
COMMIT;
