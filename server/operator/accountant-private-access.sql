-- Persistent accountant links are revocable credentials, not public workspace URLs.
-- Run only against the pinned Team function, after a private test migration.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='40s';

CREATE TABLE timeax_core.accountant_links(
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES timeax_core.organizations(id),
 identity_id uuid NOT NULL UNIQUE REFERENCES timeax_core.identities(id),
 membership_id uuid NOT NULL UNIQUE REFERENCES timeax_core.memberships(id),
 created_by uuid NOT NULL REFERENCES timeax_core.identities(id),
 display_name text NOT NULL CHECK(length(btrim(display_name)) BETWEEN 2 AND 100),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revoked_at timestamptz
);
CREATE INDEX accountant_links_company ON timeax_core.accountant_links(organization_id,created_at,id);
CREATE TABLE timeax_core.accountant_chat(
 link_id uuid NOT NULL REFERENCES timeax_core.accountant_links(id),
 operation_id uuid NOT NULL,
 sender_identity uuid NOT NULL REFERENCES timeax_core.identities(id),
 from_company boolean NOT NULL,
 message text NOT NULL CHECK(length(btrim(message)) BETWEEN 1 AND 2000),
 sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(link_id,operation_id)
);
CREATE INDEX accountant_chat_recent ON timeax_core.accountant_chat(link_id,sent_at DESC,operation_id DESC);
ALTER TABLE timeax_core.accountant_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeax_core.accountant_chat ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON timeax_core.accountant_links,timeax_core.accountant_chat FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO timeax_core.identity_issuers(issuer,active) VALUES('timeax:accountant-link:v1',true);

CREATE FUNCTION timeax_core.accountant_link_operation(p_issuer text,p_subject text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,pg_temp AS $body$
DECLARE
 v_org uuid; v_actor uuid; v_id uuid; v_membership uuid; v_identity uuid;
 v_link timeax_core.accountant_links%ROWTYPE; v_msg timeax_core.accountant_chat%ROWTYPE;
 v_name text; v_text text; v_op uuid; v_company boolean;
 v_link_issuer constant text:='timeax:accountant-link:v1';
BEGIN
 IF session_user<>'timeax_team_login' THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 v_company:=p_issuer<>'timeax:accountant-link:v1';
 IF v_company THEN
  v_org:=(p_input->>'organizationId')::uuid;
  SELECT i.id INTO v_actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers s ON s.issuer=i.issuer
   JOIN timeax_core.memberships m ON m.identity_id=i.id JOIN timeax_core.organizations o ON o.id=m.organization_id
   WHERE i.issuer=p_issuer AND i.subject=p_subject AND i.active AND s.active AND o.id=v_org
    AND o.kind='agency' AND o.state='active' AND m.state='active' AND m.role='agency_admin' AND m.organization_kind='agency'
   FOR SHARE OF i,s,m,o;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
  IF p_action='accountant-links-list' THEN
   RETURN jsonb_build_object('organizationId',v_org,'links',COALESCE((SELECT jsonb_agg(q.item)
     FROM (SELECT jsonb_build_object('id',l.id,'memberId',l.membership_id,'name',l.display_name,'revoked',l.revoked_at IS NOT NULL) item
       FROM timeax_core.accountant_links l WHERE l.organization_id=v_org order by l.created_at DESC,l.id LIMIT 100) q),'[]'::jsonb));
  END IF;
  v_id:=(p_input->>'id')::uuid;
  IF p_action='accountant-links-create' THEN
   v_name:=btrim(p_input->>'name');
   IF v_name IS NULL OR length(v_name) NOT BETWEEN 2 AND 100 OR v_name~'[[:cntrl:]‪-‮⁦-⁩]' THEN
    RAISE EXCEPTION 'Name required' USING ERRCODE='22023';
   END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('accountant-links/'||v_org,0));
   SELECT * INTO v_link FROM timeax_core.accountant_links WHERE id=v_id AND organization_id=v_org AND display_name=v_name AND created_by=v_actor;
   IF FOUND THEN RETURN jsonb_build_object('id',v_link.id,'memberId',v_link.membership_id,'name',v_link.display_name,'revoked',v_link.revoked_at IS NOT NULL); END IF;
   IF (SELECT count(*) FROM timeax_core.accountant_links WHERE organization_id=v_org AND revoked_at IS NULL)>=20 THEN
    RAISE EXCEPTION 'Too many active links' USING ERRCODE='22023';
   END IF;
   INSERT INTO timeax_core.identities(issuer,subject) VALUES(v_link_issuer,v_id::text) RETURNING id INTO v_identity;
   INSERT INTO timeax_core.memberships(organization_id,organization_kind,identity_id,role)
     VALUES(v_org,'agency',v_identity,'accountant') RETURNING id INTO v_membership;
   INSERT INTO timeax_core.accountant_links(id,organization_id,identity_id,membership_id,display_name,created_by)
     VALUES(v_id,v_org,v_identity,v_membership,v_name,v_actor);
   RETURN jsonb_build_object('id',v_id,'memberId',v_membership,'name',v_name,'revoked',false);
  END IF;
  SELECT * INTO v_link FROM timeax_core.accountant_links WHERE id=v_id AND organization_id=v_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
  IF p_action='accountant-links-revoke' THEN
   UPDATE timeax_core.identities SET active=false WHERE id=v_link.identity_id AND issuer=v_link_issuer;
   UPDATE timeax_core.memberships SET state='revoked' WHERE id=v_link.membership_id AND identity_id=v_link.identity_id
     AND organization_id=v_org AND role='accountant' AND state='active';
   UPDATE timeax_core.accountant_links SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE id=v_id;
   RETURN jsonb_build_object('id',v_id,'revoked',true);
  END IF;
 ELSE
  v_id:=p_subject::uuid;
  IF p_action NOT IN ('accountant-links-session','accountant-links-thread','accountant-links-send') THEN
   RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';
  END IF;
  SELECT l.* INTO v_link FROM timeax_core.accountant_links l
    JOIN timeax_core.identities i ON i.id=l.identity_id JOIN timeax_core.identity_issuers s ON s.issuer=i.issuer
    JOIN timeax_core.memberships m ON m.id=l.membership_id AND m.identity_id=i.id AND m.organization_id=l.organization_id
    JOIN timeax_core.organizations o ON o.id=l.organization_id
    WHERE l.id=v_id AND l.revoked_at IS NULL AND i.issuer=v_link_issuer AND i.subject=p_subject AND i.active AND s.active
      AND m.state='active' AND m.role='accountant' AND m.organization_kind='agency' AND o.kind='agency' AND o.state='active'
    FOR SHARE OF l,i,s,m,o;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
  v_org:=v_link.organization_id;v_actor:=v_link.identity_id;
  IF p_input ? 'organizationId' AND (p_input->>'organizationId')::uuid IS DISTINCT FROM v_org THEN
   RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';
  END IF;
 END IF;
 IF v_link.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 IF p_action='accountant-links-session' AND NOT v_company THEN
  RETURN jsonb_build_object('id',v_id,'organizationId',v_org,'memberId',v_link.membership_id,
   'name',v_link.display_name,'companyName',(SELECT name FROM timeax_core.organizations WHERE id=v_org));
 END IF;
 IF p_action='accountant-links-copy' AND v_company THEN
  IF NOT EXISTS(SELECT 1 FROM timeax_core.identities i JOIN timeax_core.memberships m ON m.identity_id=i.id
    WHERE i.id=v_link.identity_id AND i.issuer=v_link_issuer AND i.active AND m.id=v_link.membership_id AND m.state='active'
      AND m.organization_id=v_org AND m.role='accountant') THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';END IF;
  RETURN jsonb_build_object('id',v_id);
 END IF;
 IF p_action='accountant-links-thread' THEN
  RETURN jsonb_build_object('id',v_id,'messages',COALESCE((SELECT jsonb_agg(q.item ORDER BY q.sent_at,q.operation_id)
   FROM (SELECT c.sent_at,c.operation_id,jsonb_build_object('id',c.operation_id,'at',c.sent_at,'text',c.message,'fromCompany',c.from_company) item
     FROM timeax_core.accountant_chat c WHERE c.link_id=v_id ORDER BY c.sent_at DESC,c.operation_id DESC LIMIT 50) q),'[]'::jsonb));
 END IF;
 IF p_action='accountant-links-send' THEN
  v_op:=(p_input->>'operationId')::uuid;v_text:=btrim(p_input->>'text');
  IF v_op IS NULL OR v_text IS NULL OR length(v_text) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Message required' USING ERRCODE='22023'; END IF;
  INSERT INTO timeax_core.accountant_chat(link_id,operation_id,sender_identity,from_company,message)
   VALUES(v_id,v_op,v_actor,v_company,v_text) ON CONFLICT DO NOTHING;
  SELECT * INTO STRICT v_msg FROM timeax_core.accountant_chat WHERE link_id=v_id AND operation_id=v_op;
  IF v_msg.sender_identity<>v_actor OR v_msg.message<>v_text THEN RAISE EXCEPTION 'Message conflict' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('id',v_op,'sent',true);
 END IF;
 RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';
END
$body$;
REVOKE ALL ON FUNCTION timeax_core.accountant_link_operation(text,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION timeax_core.accountant_link_operation(text,text,text,jsonb) TO timeax_team_owner;

DO $patch$
DECLARE
 t constant regprocedure:='timeax_api.team_workflow(text,text,text,jsonb,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(t);
 anchor constant text:=$a$ SELECT i.id INTO v_actor FROM timeax_core.identities i JOIN timeax_core.identity_issuers s ON s.issuer=i.issuer$a$;
 insertion constant text:=$b$ IF p_action IN ('accountant-links-list','accountant-links-create','accountant-links-copy','accountant-links-revoke',
   'accountant-links-session','accountant-links-thread','accountant-links-send') THEN
  RETURN timeax_core.accountant_link_operation(p_issuer,p_subject,p_action,p_input);
 END IF;
$b$;
 prior record; borrowed boolean:=false;
BEGIN
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=t))<>'timeax_team_owner'
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'09f62b4b505b815390aeff16ac338095a497853d43869cc89f21b689d6f0180a'
  OR length(d)-length(replace(d,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'Unreviewed Team definition'; END IF;
 d:=replace(d,anchor,insertion||anchor);
 IF NOT pg_has_role(current_user,'timeax_team_owner','USAGE') THEN
  SELECT m.admin_option,m.inherit_option,m.set_option INTO prior FROM (SELECT 1) k LEFT JOIN pg_auth_members m
   ON m.roleid='timeax_team_owner'::regrole AND m.member='postgres'::regrole AND m.grantor='postgres'::regrole;
  EXECUTE 'GRANT timeax_team_owner TO postgres WITH INHERIT TRUE, SET TRUE GRANTED BY postgres';
  borrowed:=true;
 END IF;
 EXECUTE d;
 IF borrowed THEN
  IF prior.admin_option IS NULL THEN EXECUTE 'REVOKE timeax_team_owner FROM postgres GRANTED BY postgres';
  ELSE EXECUTE format('GRANT timeax_team_owner TO postgres WITH ADMIN %s, INHERIT %s, SET %s GRANTED BY postgres',prior.admin_option::text,prior.inherit_option::text,prior.set_option::text); END IF;
 END IF;
END
$patch$;
COMMIT;
