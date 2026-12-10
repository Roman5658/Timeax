import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createFactorySetupHandler} from '../lib/factory-enrollment.server.mjs';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),foreign=id(2),agency=id(3),otherAgency=id(4),site=id(10),second=id(11),remote=id(12),disabled=id(13);
const me=id(20),other=id(21),agencyAdmin=id(22),foreman=id(23),worker=id(24),ownWorker=id(25),oldLeader=id(26);
const connection=id(31),sameAgencyOtherSite=id(32),foreignConnection=id(33),pending=id(34),disabledConnection=id(35),anotherAgency=id(36);
const origin='https://timeax.example.test',factAction='factory-revoke-connection';
const hash=x=>createHash('sha256').update(x).digest('hex');
const input={organizationId:org,worksiteId:site,id:connection,confirmed:true};
const request=(action,body,subject='factory',headers={})=>new Request(origin+'/api/factory-setup/'+action,{
 method:body===undefined?'GET':'POST',
 headers:{Origin:origin,Cookie:'fixture='+subject,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin',...headers},
 body:body===undefined?undefined:JSON.stringify(body),
});
const resolveSession=async req=>({state:'verified',issuer:ISSUER,subject:req.headers.get('cookie')?.slice(8)??'',
 emailConfirmed:true,isAnonymous:false,expiresAt:50,isActive:async()=>true});

test('factory disconnect requires an exact cabinet, site, connection, and confirmation',async()=>{
 const store={invoke:async()=>assert.fail('wrong input must not reach SQL')};
 const handler=createFactorySetupHandler({origin,resolveSession,store,now:()=>1,productionRoles:true});
 for(const bad of [{id:connection},{...input,confirmed:false},{...input,worksiteId:'broken'},{...input,anotherField:true}]){
  assert.equal((await handler(request(factAction,bad))).status,400);
 }
 assert.equal((await handler(request(factAction,input,'factory',{Origin:'https://elsewhere.test'}))).status,403);
 assert.equal((await handler(request(factAction,input,'factory',{'X-Role':'factory_admin'}))).status,403);
 const agencyOnly=createFactorySetupHandler({origin,resolveSession,store,now:()=>1,agencyOnly:true});
 assert.equal((await agencyOnly(request(factAction,input))).status,404);
 const mismatch=createFactorySetupHandler({origin,resolveSession,now:()=>1,productionRoles:true,store:{invoke:async()=>({id:foreignConnection,state:'revoked'})}});
 assert.equal((await mismatch(request(factAction,input))).status,503);
});

test('same production handler and migrated branch scope disconnect and preserve other access',async()=>{
 const db=new PGlite({username:'postgres'});
 try{
  const [migrationFile,previous]=await Promise.all([
   readFile(new URL('../operator/factory-disconnect-agency.sql',import.meta.url),'utf8'),
   readFile(new URL('../operator/agency-worksite-details.sql',import.meta.url),'utf8')
  ]);
  const migration=migrationFile.replace(/\r\n/g,'\n');
  const older=previous.replace(/\r\n/g,'\n');
  const start=older.indexOf(" IF p_action IN ('approve-connection','decline-connection','revoke-connection') THEN");
  const end=older.indexOf(" IF p_action='invite-leader' THEN",start);
  assert.ok(start>=0&&end>start);
  const oldBranch=older.slice(start,end);
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
   CREATE ROLE timeax_stationary_registry_owner NOLOGIN;
   CREATE ROLE timeax_factory_setup_login LOGIN NOINHERIT;
   CREATE ROLE timeax_factory_setup_owner NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
   GRANT USAGE ON SCHEMA timeax_core TO timeax_factory_setup_owner,timeax_stationary_registry_owner;
   GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_setup_owner,timeax_factory_setup_login;
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean);
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,state text);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,active boolean);
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,identity_id uuid,role text,state text);
   CREATE TABLE timeax_core.factory_connection_requests(id uuid PRIMARY KEY,factory_id uuid,worksite_id uuid,agency_id uuid,requested_by uuid,state text,decided_by uuid,decided_at timestamptz);
   CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,owner_organization_id uuid,organization_id uuid,state text DEFAULT 'active',UNIQUE(worksite_id,organization_id));
   CREATE TABLE timeax_core.factory_leader_invitations(worksite_id uuid,claimed_at timestamptz,revoked boolean);
   CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid,organization_id uuid,membership_id uuid,state text);
   CREATE TABLE timeax_core.factory_owned_worker_invitations(factory_id uuid,worksite_id uuid,membership_id uuid,claimed_at timestamptz,revoked boolean);
   CREATE TABLE timeax_core.received_factory_timecards(id uuid PRIMARY KEY,worksite_id uuid,agency_id uuid,snapshot jsonb);
   CREATE TABLE timeax_core.factory_worker_placements(worksite_id uuid,agency_id uuid,membership_id uuid,state text);
   CREATE TABLE timeax_core.nfc_calendar_cards(id uuid PRIMARY KEY,worksite_id uuid,organization_id uuid);
   CREATE TABLE timeax_core.nfc_calendar_open(card_id uuid,worker_secret text);
   ALTER TABLE timeax_core.nfc_calendar_cards ENABLE ROW LEVEL SECURITY;
   ALTER TABLE timeax_core.nfc_calendar_open ENABLE ROW LEVEL SECURITY;
   GRANT SELECT (id,worksite_id,organization_id) ON timeax_core.nfc_calendar_cards TO timeax_stationary_registry_owner;
   GRANT SELECT (card_id) ON timeax_core.nfc_calendar_open TO timeax_stationary_registry_owner;
   CREATE POLICY registry_cards ON timeax_core.nfc_calendar_cards FOR SELECT TO timeax_stationary_registry_owner USING (true);
   CREATE POLICY registry_open ON timeax_core.nfc_calendar_open FOR SELECT TO timeax_stationary_registry_owner USING (true);
   INSERT INTO timeax_core.nfc_calendar_cards VALUES
    ('${id(51)}','${site}','${agency}'), ('${id(52)}','${site}','${otherAgency}'), ('${id(53)}','${second}','${agency}');
   INSERT INTO timeax_core.nfc_calendar_open VALUES ('${id(51)}','not exposed'), ('${id(52)}','not exposed'), ('${id(53)}','not exposed');
   CREATE TABLE timeax_core.synthetic_admin(issuer text,subject text,org uuid,kind text,actor uuid);
   GRANT SELECT,UPDATE,INSERT ON ALL TABLES IN SCHEMA timeax_core TO timeax_factory_setup_owner;
   REVOKE ALL ON timeax_core.nfc_calendar_cards,timeax_core.nfc_calendar_open FROM timeax_factory_setup_owner;
   CREATE FUNCTION timeax_core.setup_admin(p_issuer text,p_subject text,p_org uuid,p_kind text) RETURNS uuid LANGUAGE plpgsql
   AS $admin$ DECLARE picked uuid; BEGIN
    SELECT actor INTO picked FROM timeax_core.synthetic_admin WHERE issuer=p_issuer AND subject=p_subject AND org=p_org AND kind=p_kind;
    IF NOT FOUND THEN RAISE EXCEPTION 'organization action unavailable' USING ERRCODE='42501'; END IF;
    RETURN picked;
   END $admin$;

   CREATE FUNCTION timeax_api.factory_setup(p_issuer text,p_subject text,p_action text,p_input jsonb) RETURNS jsonb
   LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $body$
   DECLARE actor uuid; conn timeax_core.factory_connection_requests%ROWTYPE; site timeax_core.worksites%ROWTYPE;
   BEGIN
    IF session_user<>'timeax_factory_setup_login' THEN RAISE EXCEPTION 'runtime unavailable' USING ERRCODE='42501'; END IF;
    IF p_action='context' THEN
      RETURN jsonb_build_object(
 'connections',COALESCE((SELECT jsonb_agg(id) FROM timeax_core.factory_connection_requests),'[]'));
    END IF;

${oldBranch}
    RAISE EXCEPTION 'invalid action' USING ERRCODE='22023';
   END $body$;
   ALTER FUNCTION timeax_api.factory_setup(text,text,text,jsonb) OWNER TO timeax_factory_setup_owner;
   REVOKE ALL ON FUNCTION timeax_api.factory_setup(text,text,text,jsonb) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION timeax_api.factory_setup(text,text,text,jsonb) TO timeax_factory_setup_login;

   INSERT INTO timeax_core.synthetic_admin VALUES
    ('${ISSUER}','factory','${org}','factory','${me}'), ('${ISSUER}','other','${foreign}','factory','${other}'),
    ('${ISSUER}','agency','${agency}','agency','${agencyAdmin}');
   INSERT INTO timeax_core.worksites VALUES
    ('${site}','${org}',true), ('${second}','${org}',true), ('${remote}','${foreign}',true), ('${disabled}','${org}',false);
   INSERT INTO timeax_core.factory_connection_requests VALUES
    ('${connection}','${org}','${site}','${agency}','${me}','active','${agencyAdmin}',now()),
    ('${sameAgencyOtherSite}','${org}','${second}','${agency}','${me}','active','${agencyAdmin}',now()),
    ('${foreignConnection}','${foreign}','${remote}','${agency}','${other}','active','${agencyAdmin}',now()),
    ('${pending}','${org}','${site}','${otherAgency}','${me}','pending',null,null),
    ('${disabledConnection}','${org}','${disabled}','${agency}','${me}','active','${agencyAdmin}',now()),
    ('${anotherAgency}','${org}','${site}','${otherAgency}','${me}','revoked',null,null);
   INSERT INTO timeax_core.worksite_organization_grants VALUES
    ('${site}','${org}','${agency}','active'), ('${second}','${org}','${agency}','active'),
    ('${remote}','${foreign}','${agency}','active'), ('${disabled}','${org}','${agency}','active');
   INSERT INTO timeax_core.factory_leader_invitations VALUES ('${site}',null,false), ('${second}',null,false);
   INSERT INTO timeax_core.worksite_membership_grants VALUES
    ('${site}','${org}','${foreman}','active'), ('${site}','${org}','${ownWorker}','active'),
    ('${site}','${agency}','${worker}','active'), ('${second}','${org}','${oldLeader}','active');
   INSERT INTO timeax_core.factory_owned_worker_invitations VALUES ('${org}','${site}','${ownWorker}',now(),false);
   INSERT INTO timeax_core.received_factory_timecards VALUES ('${id(50)}','${site}','${agency}','{"original":true}');
   INSERT INTO timeax_core.factory_worker_placements VALUES ('${site}','${agency}','${worker}','approved');
  `);
  const query=async (statement,args=[])=>db.query(statement,args).then(x=>x.rows);
  const invoke=async(actor,action,body)=>{
   await db.exec('SET SESSION AUTHORIZATION timeax_factory_setup_login');
   try{return (await query('SELECT timeax_api.factory_setup($1,$2,$3,$4::jsonb) value',[actor.issuer,actor.subject,action,JSON.stringify(body)]))[0].value}
   finally{await db.exec('SET SESSION AUTHORIZATION postgres')}
  };
  const handler=createFactorySetupHandler({origin,resolveSession,now:()=>1,productionRoles:true,store:{invoke}});
  const action=(body,subject)=>handler(request(factAction,body,subject));
  assert.equal((await action(input,'factory')).status,400); // Old DB; no capability.
  const sig="timeax_api.factory_setup(text,text,text,jsonb)";
  const prior=(await query("SELECT pg_get_functiondef($1::regprocedure) d",[sig]))[0].d;
  let changed=prior;
  for(let i=0;i<3;i++){
   const source=migration.split('$a'+i+'$')[1],dest=migration.split('$b'+i+'$')[1];
   assert.equal(changed.split(source).length,2,'Anchor '+i);
   changed=changed.replace(source,()=>dest);
  }
  let i=0;
  await db.exec(migration.replace(/'[0-9a-f]{64}'/g,()=>"'"+[hash(prior),hash(changed)][i++]+"'"));
  assert.equal(i,2);assert.equal((await query("SELECT pg_get_functiondef($1::regprocedure) d",[sig]))[0].d,changed);
  const context=await handler(request('context',undefined));
  assert.equal((await context.json()).factoryConnectionDisconnect,true);
  for(const [body,actor] of [[input,'foreman'],[input,'worker'],[input,'agency'],[input,'other'],
   [{...input,worksiteId:second},'factory'],[{...input,id:foreignConnection},'factory'],
   [{...input,worksiteId:disabled,id:disabledConnection},'factory']])
   assert.equal((await action(body,actor)).status,403);
  assert.equal((await action({...input,id:pending},'factory')).status,400);
  const conflict=await action(input,'factory');
  assert.equal(conflict.status,409);
  assert.deepEqual(await conflict.json(),{error:'open-nfc-shift'});
  assert.deepEqual(await query('SELECT state FROM timeax_core.factory_connection_requests WHERE id=$1',[connection]),[{state:'active'}]);
  assert.deepEqual(await query('SELECT state FROM timeax_core.worksite_organization_grants WHERE worksite_id=$1 AND organization_id=$2',[site,agency]),[{state:'active'}]);
  assert.deepEqual((await query(`SELECT has_function_privilege('timeax_factory_setup_login','timeax_core.factory_connection_has_open_nfc(uuid,uuid)','EXECUTE') AS direct,
   has_table_privilege('timeax_factory_setup_owner','timeax_core.nfc_calendar_open','SELECT') AS data_access,
   has_schema_privilege('timeax_stationary_registry_owner','timeax_core','CREATE') AS schema_create`))[0],{direct:false,data_access:false,schema_create:false});
  await query('DELETE FROM timeax_core.nfc_calendar_open WHERE card_id=$1',[id(51)]);
  const revoked=await action(input,'factory');assert.equal(revoked.status,200);
  assert.deepEqual(await revoked.json(),{id:connection,state:'revoked'});
  assert.equal((await action(input,'factory')).status,200);
  const rows=await query('SELECT id,state FROM timeax_core.factory_connection_requests WHERE id IN ($1,$2,$3,$4) ORDER BY id',[connection,sameAgencyOtherSite,foreignConnection,pending]);
  assert.deepEqual(rows,[{id:connection,state:'revoked'},{id:sameAgencyOtherSite,state:'active'},{id:foreignConnection,state:'active'},{id:pending,state:'pending'}]);
  const grants=await query('SELECT state FROM timeax_core.worksite_organization_grants WHERE worksite_id=$1 AND organization_id=$2',[site,agency]);
  assert.deepEqual(grants,[{state:'revoked'}]);
  const access=await query(`SELECT EXISTS(SELECT 1 FROM timeax_core.factory_worker_placements p
    JOIN timeax_core.worksite_organization_grants g ON g.worksite_id=p.worksite_id AND g.organization_id=p.agency_id
    WHERE p.state='approved' AND g.state='active' AND p.membership_id=$1) allowed`,[worker]);
  assert.deepEqual(access,[{allowed:false}]);
  assert.deepEqual(await query('SELECT snapshot FROM timeax_core.received_factory_timecards'),[{snapshot:{original:true}}]);
  assert.deepEqual(await query('SELECT state FROM timeax_core.factory_worker_placements'),[{state:'approved'}]);
  assert.deepEqual(await query('SELECT state FROM timeax_core.worksite_membership_grants WHERE worksite_id=$1',[site]),[{state:'active'},{state:'active'},{state:'active'}]);
  assert.deepEqual(await query('SELECT revoked FROM timeax_core.factory_leader_invitations WHERE worksite_id=$1',[site]),[{revoked:false}]);

  // The legacy agency can still revoke one of its links and gets the same cleanup rules.
  assert.equal((await handler(request('revoke-connection',{id:sameAgencyOtherSite},'agency'))).status,200);
  assert.deepEqual(await query('SELECT revoked FROM timeax_core.factory_leader_invitations WHERE worksite_id=$1',[second]),[{revoked:true}]);
  assert.deepEqual(await query('SELECT state FROM timeax_core.worksite_membership_grants WHERE worksite_id=$1',[second]),[{state:'revoked'}]);
 }finally{await db.close()}
});
