import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createFactorySetupHandler} from '../lib/factory-enrollment.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const factory=id(1),other=id(2),agency=id(3),site=id(10),foreignSite=id(11),hidden=id(4);
const owner=id(20),otherOwner=id(21),agencyAdmin=id(22),worker=id(23),worker2=id(24),withoutTerms=id(25),foreman=id(26);
const origin='https://timeax.example.test',nip='1234563218';
const hash=x=>createHash('sha256').update(x).digest('hex');
const input={factoryId:factory,nip,firstName:'Worker',lastName:'Fixture'};
const makeRequest=(subject,action,body)=>new Request(origin+'/api/factory-setup/'+action,{
 method:body===undefined?'GET':'POST',
 headers:{Origin:origin,Cookie:'fixture='+subject,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},
 body:body===undefined?undefined:JSON.stringify(body),
});
const auth=async r=>({state:'verified',issuer:ISSUER,subject:r.headers.get('cookie')?.slice(8)??'',
 emailConfirmed:true,isAnonymous:false,expiresAt:50,isActive:async()=>true});

test('direct application gateway requires only the exact existing scoped inputs',async()=>{
 const store={invoke:async()=>assert.fail('wrong payload must not reach SQL')};
 const handler=createFactorySetupHandler({origin,resolveSession:auth,store,now:()=>1,productionRoles:true});
 for(const [action,body] of [['worker-factory-search',{nip:'1234567890'}],['worker-factory-status',{factoryId:factory}],
  ['worker-factory-apply',{...input,firstName:'hi\nthere'}],['worker-factory-apply',{...input,agencyId:agency}],
  ['factory-worker-decide',{organizationId:factory,id:id(50),decision:'approve',worksiteId:site,confirmed:false}],
  ['factory-worker-decide',{organizationId:factory,id:id(50),decision:'reject',worksiteId:site,confirmed:true}]]){
  assert.equal((await handler(makeRequest(worker,action,body))).status,400);
 }
 const staging=createFactorySetupHandler({origin,resolveSession:auth,store,now:()=>1,agencyOnly:true});
 assert.equal((await staging(makeRequest(worker,'worker-factory-apply',input))).status,404);
});

test('verified worker self-application requires actual target-factory approval before direct workplace writes',async()=>{
 const db=new PGlite({username:'postgres'});
 try{
  const sql=(await readFile(new URL('../operator/direct-factory-worker-applications.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
   CREATE ROLE timeax_factory_setup_login LOGIN NOINHERIT; CREATE ROLE timeax_factory_setup_owner NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api; CREATE SCHEMA auth;
   GRANT USAGE ON SCHEMA timeax_api,timeax_core TO timeax_factory_setup_owner;
   GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_setup_login;
   CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz NOT NULL DEFAULT now(),email text NOT NULL DEFAULT 'mock@example.test',is_anonymous boolean NOT NULL DEFAULT false,deleted_at timestamptz,banned_until timestamptz);
   CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),issuer text,subject text,active boolean DEFAULT true,UNIQUE(issuer,subject));
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,name text,kind text,state text);
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,organization_kind text,identity_id uuid,role text,state text DEFAULT 'active',UNIQUE(organization_id,identity_id));
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean);
   CREATE TABLE timeax_core.worksite_membership_grants(organization_id uuid,worksite_id uuid,membership_id uuid,valid_from timestamptz,valid_until timestamptz,state text DEFAULT 'active');
   CREATE TABLE timeax_core.factory_owned_worker_invitations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),factory_id uuid,worksite_id uuid,issued_by uuid,code_digest bytea,expires_at timestamptz,starts_at timestamptz,claimed_identity uuid,membership_id uuid,claimed_at timestamptz,revoked boolean DEFAULT false);
   CREATE TABLE timeax_core.member_display_names(organization_id uuid,membership_id uuid,display_name text,revision integer DEFAULT 1,checked_by uuid,checked_at timestamptz);
   CREATE FUNCTION timeax_core.fixture_seed_name() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN INSERT INTO timeax_core.member_display_names(organization_id,membership_id) VALUES(NEW.organization_id,NEW.id);RETURN NEW;END $f$;
   CREATE TRIGGER fixture_seed_name AFTER INSERT ON timeax_core.memberships FOR EACH ROW EXECUTE FUNCTION timeax_core.fixture_seed_name();
   CREATE FUNCTION timeax_core.worker_terms_current(text,text) RETURNS boolean LANGUAGE sql AS $terms$
    SELECT $1='${ISSUER}' AND $2 IN ('${worker}','${worker2}') $terms$;
   CREATE FUNCTION timeax_core.company_connection_candidates(v_kind text,v_nip text) RETURNS TABLE(org_id uuid,org_name text,business_address text,declared boolean)
   LANGUAGE sql AS $candidate$ SELECT '${factory}'::uuid,'Factory Visible','Business address',true WHERE v_kind='factory' AND v_nip='${nip}' $candidate$;

   CREATE FUNCTION timeax_api.factory_setup(p_issuer text,p_subject text,p_action text,p_input jsonb) RETURNS jsonb
   LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $old$
BEGIN
 IF session_user<>'timeax_factory_setup_login' THEN RAISE EXCEPTION 'runtime unavailable' USING ERRCODE='42501'; END IF;
 IF p_action='context' THEN

 RETURN jsonb_build_object(
 'legacy',true);
 END IF;
 RAISE EXCEPTION 'unknown action' USING ERRCODE='22023';
END $old$;
   ALTER FUNCTION timeax_api.factory_setup(text,text,text,jsonb) OWNER TO timeax_factory_setup_owner;
   REVOKE ALL ON FUNCTION timeax_api.factory_setup(text,text,text,jsonb) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION timeax_api.factory_setup(text,text,text,jsonb) TO timeax_factory_setup_login;
   INSERT INTO timeax_core.identity_issuers VALUES('${ISSUER}',true);
   INSERT INTO auth.users(id) VALUES('${worker}'),('${worker2}'),('${withoutTerms}');
   INSERT INTO timeax_core.identities(id,issuer,subject) VALUES
    ('${id(31)}','${ISSUER}','${owner}'),('${id(32)}','${ISSUER}','${otherOwner}'),
    ('${id(33)}','${ISSUER}','${agencyAdmin}'),('${id(34)}','${ISSUER}','${foreman}');
   INSERT INTO timeax_core.organizations VALUES('${factory}','Factory Visible','factory','active'),('${other}','Other','factory','active'),
    ('${hidden}','Hidden','factory','active'),('${agency}','Agency','agency','active');
   INSERT INTO timeax_core.memberships(organization_id,organization_kind,identity_id,role) VALUES
    ('${factory}','factory','${id(31)}','factory_admin'),('${other}','factory','${id(32)}','factory_admin'),
    ('${agency}','agency','${id(33)}','agency_admin'),('${factory}','factory','${id(34)}','team_leader');
   INSERT INTO timeax_core.worksites VALUES ('${site}','${factory}',true),('${foreignSite}','${other}',true);
  `);
  const query=async (statement,args=[])=>db.query(statement,args).then(x=>x.rows);
  const old=(await query("SELECT pg_get_functiondef('timeax_api.factory_setup(text,text,text,jsonb)'::regprocedure) def"))[0].def;
  const before=sql.split('$a0$')[1],after=sql.split('$b0$')[1];
  assert.equal(old.split(before).length,2);
  let hashIndex=0;
  await db.exec(sql.replace(/'[0-9a-f]{64}'/g,()=>"'"+[hash(old),hash(old.replace(before,()=>after))][hashIndex++]+"'"));
  assert.equal(hashIndex,2);
  const invoke=async(actor,action,body)=>{
   await db.exec('SET SESSION AUTHORIZATION timeax_factory_setup_login');
   try{return (await query('SELECT timeax_api.factory_setup($1,$2,$3,$4::jsonb) value',[actor.issuer,actor.subject,action,JSON.stringify(body)]))[0].value}
   finally{await db.exec('SET SESSION AUTHORIZATION postgres')}
  };
  const handler=createFactorySetupHandler({origin,resolveSession:auth,now:()=>1,productionRoles:true,store:{invoke}});
  const call=(who,action,body)=>handler(makeRequest(who,action,body));
  const result=async(who,action,body)=>{const response=await call(who,action,body);assert.equal(response.status,200,action);return response.json()};
  assert.equal((await result(owner,'context')).factoryWorkerApplications,true);
  assert.equal((await call(withoutTerms,'worker-factory-search',{nip})).status,403);
  assert.deepEqual((await result(worker,'worker-factory-search',{nip})).matches,[{id:factory,name:'Factory Visible',address:'Business address'}]);
  assert.equal((await call(worker,'worker-factory-apply',{...input,factoryId:hidden})).status,403);
  const {id:applicationId,state}=await result(worker,'worker-factory-apply',input);
  assert.equal(state,'pending');
  assert.equal((await result(worker,'worker-factory-apply',input)).id,applicationId);
  assert.equal((await query("SELECT count(*)::int as n FROM timeax_core.memberships WHERE role='worker'"))[0].n,0);
  assert.equal((await result(worker2,'worker-factory-status',{})).applications.length,0);
  assert.equal((await result(otherOwner,'factory-worker-applications',{organizationId:other})).applications.length,0);
  assert.equal((await call(foreman,'factory-worker-applications',{organizationId:factory})).status,403);
  assert.equal((await call(agencyAdmin,'factory-worker-applications',{organizationId:factory})).status,403);
  assert.deepEqual(Object.keys((await result(owner,'factory-worker-applications',{organizationId:factory})).applications[0]).sort(),['createdAt','firstName','id','lastName']);

  const decision={id:applicationId,organizationId:factory,worksiteId:site,decision:'approve',confirmed:true};
  assert.equal((await call(owner,'factory-worker-decide',{...decision,worksiteId:foreignSite})).status,403);
  assert.equal((await call(otherOwner,'factory-worker-decide',{...decision,organizationId:other,worksiteId:foreignSite})).status,403);
  assert.deepEqual(await result(owner,'factory-worker-decide',decision),{id:applicationId,state:'approved'});
  assert.deepEqual(await result(owner,'factory-worker-decide',decision),{id:applicationId,state:'approved'});
  assert.equal((await result(worker,'worker-factory-status',{})).applications[0].active,true);
  assert.equal((await result(owner,'factory-worker-applications',{organizationId:factory})).applications.length,0);
  const data=await query(`SELECT m.organization_id,m.organization_kind,m.role,g.worksite_id,n.display_name,v.claimed_identity=m.identity_id claimed
   FROM timeax_core.memberships m JOIN timeax_core.worksite_membership_grants g ON g.membership_id=m.id
   JOIN timeax_core.member_display_names n ON n.membership_id=m.id
   JOIN timeax_core.factory_owned_worker_invitations v ON v.membership_id=m.id AND v.claimed_at IS NOT NULL AND NOT v.revoked`);
  assert.deepEqual(data,[{organization_id:factory,organization_kind:'factory',role:'worker',worksite_id:site,display_name:'Worker Fixture',claimed:true}]);
  await query("UPDATE timeax_core.worksite_membership_grants SET state='revoked' WHERE organization_id=$1",[factory]);
  assert.equal((await result(worker,'worker-factory-status',{})).applications[0].active,false);

  const otherApplication=await result(worker2,'worker-factory-apply',input);
  assert.deepEqual(await result(owner,'factory-worker-decide',{...decision,id:otherApplication.id,worksiteId:null,decision:'reject'}),{id:otherApplication.id,state:'rejected'});
  assert.equal((await result(worker2,'worker-factory-status',{})).applications[0].state,'rejected');
  assert.equal((await query("SELECT count(*)::int as n FROM timeax_core.worksite_membership_grants"))[0].n,1);
  assert.equal((await query("SELECT has_function_privilege('timeax_factory_setup_login','timeax_core.factory_worker_application(text,text,text,jsonb)','EXECUTE') AS direct"))[0].direct,false);
 }finally{await db.close()}
});
