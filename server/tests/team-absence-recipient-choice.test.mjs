import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createTeamHandler} from '../lib/team-workflow.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
const file=name=>readFile(new URL('../operator/'+name,import.meta.url),'utf8');
const sha=d=>createHash('sha256').update(d).digest('hex');
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const root=process.env.TIMEAX_ABSENCE_EXACT_FIXTURE;
test('exact Team RPC: single recipient, linked site, actual foreman, no-site agency, unchanged history',{skip:!root},async()=>{
 const workflow=await readFile(root+'/workflow.sql','utf8'),contact=await readFile(root+'/contact.sql','utf8');
 assert.equal(sha(workflow),'fdaf0961f8c1a5759829c84fb7507e908c1c3b9a93955d4976d9b666146ffb22');
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,name text NOT NULL,kind text NOT NULL,state text DEFAULT 'active');
   CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,organization_kind text,identity_id uuid,role text,state text DEFAULT 'active');
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,name text,owner_organization_id uuid,active boolean DEFAULT true);
   CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid,organization_id uuid,membership_id uuid,state text DEFAULT 'active',valid_from timestamptz DEFAULT '-infinity',valid_until timestamptz);
   CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,organization_id uuid,state text DEFAULT 'active');
   CREATE TABLE timeax_core.factory_worker_placements(worksite_id uuid,agency_id uuid,membership_id uuid,state text DEFAULT 'approved',starts_at timestamptz DEFAULT '-infinity');
   CREATE TABLE timeax_core.fixture_team(leader uuid,worker uuid,site uuid);
   CREATE FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS(SELECT 1 FROM timeax_core.fixture_team WHERE leader=$1 AND worker=$2 AND site=$3)$$;
   CREATE FUNCTION timeax_core.leader_team_display_name(uuid) RETURNS text LANGUAGE sql STABLE AS $$SELECT 'Assigned foreman'::text$$;
   INSERT INTO timeax_core.identity_issuers VALUES('fixture',true);
  `);
  await db.exec(await file('team-workflow.sql'));
  await db.exec(`
   CREATE FUNCTION timeax_api.fixture_revoke_foreman(uuid) RETURNS void SECURITY DEFINER LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$DELETE FROM timeax_core.fixture_team WHERE worker=$1$$;
   GRANT SELECT ON timeax_core.fixture_team TO timeax_team_owner;
   GRANT EXECUTE ON FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid),timeax_core.leader_team_display_name(uuid) TO timeax_team_owner;
   SET check_function_bodies=off;
   ${contact};
   ${workflow};
   SET check_function_bodies=on;
  `);
  const [a,b,f,g,s,other,aw,unassigned,aa,ba,lead,otherLead,prod,wrongProd,own]=[1,2,3,4,5,6,10,11,12,13,14,15,16,17,18].map(id);
  for(const [o,k] of [[a,'agency'],[b,'agency'],[f,'factory'],[g,'factory']])
   await db.query("INSERT INTO timeax_core.organizations VALUES($1,$2,$3,'active')",[o,k,k]);
  for(const [x,org,kind,role] of [[aw,a,'agency','worker'],[unassigned,a,'agency','worker'],[aa,a,'agency','agency_admin'],[ba,b,'agency','agency_admin'],
      [lead,f,'factory','team_leader'],[otherLead,f,'factory','team_leader'],[prod,f,'factory','factory_admin'],[wrongProd,g,'factory','factory_admin'],[own,f,'factory','worker']]){
   await db.query("INSERT INTO timeax_core.identities VALUES($1,'fixture',$1::uuid::text,true)",[x]);
   await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,$1,$4,'active')",[x,org,kind,role]);
  }
  await db.query("INSERT INTO timeax_core.worksites VALUES($1,'Site',$2,true),($3,'Other',$4,true)",[s,f,other,g]);
  await db.query("INSERT INTO timeax_core.worksite_organization_grants VALUES($1,$2,'active')",[s,a]);
  for(const [m,o] of [[aw,a],[lead,f],[otherLead,f],[own,f]])
   await db.query("INSERT INTO timeax_core.worksite_membership_grants(worksite_id,organization_id,membership_id) VALUES($1,$2,$3)",[s,o,m]);
  await db.query("INSERT INTO timeax_core.factory_worker_placements(worksite_id,agency_id,membership_id) VALUES($1,$2,$3)",[s,a,aw]);
  await db.query("INSERT INTO timeax_core.fixture_team VALUES($1,$2,$3)",[lead,aw,s]);
  const historical=id(80);
  await db.query("INSERT INTO timeax_team.entries(id,sender,site_id,kind,payload) VALUES($1,$2,$3,'absence','{\"dateFrom\":\"2026-12-01\",\"dateTo\":\"2026-12-01\"}')",[historical,aw,s]);
  await db.query("INSERT INTO timeax_team.deliveries(entry_id,recipient) VALUES($1,$2),($1,$3)",[historical,aa,lead]);
  await db.exec(await file('team-absence-recipient-choice.sql'));
  const rpc=async(actor,org,action,params={})=>{try{return await db.transaction(async tx=>{
   await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_team_login');
   return (await tx.query("SELECT timeax_api.team_workflow('fixture',$1,$2,$3,'{}') r",[actor,action,{...params,organizationId:org} ])).rows[0].r;
  })}finally{await db.exec('RESET SESSION AUTHORIZATION; RESET ROLE;')}};
  const call=(actor,org,action,data)=>{
   const origin='https://timeax.example.test';
   return createTeamHandler({origin,now:()=>1,
    resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:actor,emailConfirmed:true,isAnonymous:false,expiresAt:100,isActive:async()=>true}),
    store:{invoke:(session,kind,input)=>rpc(session.subject,org,kind,input)}})(
     new Request(origin+'/api/team/'+org+'/'+action,{method:data?'POST':'GET',headers:data?{Origin:origin,'Content-Type':'application/json'}:undefined,body:JSON.stringify(data)}));
  };
  const ctx=await rpc(aw,a,'context');
  assert.equal(ctx.absenceRecipientChoice,true);
  assert.deepEqual(ctx.absenceRecipients[s].map(r=>r.id),[aa,prod,lead]);
  assert.deepEqual(ctx.absenceRecipients.agency,[]);
  assert.deepEqual((await rpc(unassigned,a,'context')).absenceRecipients.agency.map(r=>r.id),[aa]);
  const old=ctx.entries.find(e=>e.id===historical);assert.equal(old.recipientCount,2);
  assert.deepEqual((await rpc(own,f,'context')).absenceRecipients[s].map(r=>r.id),[prod]);
  let n=100;
  const absence=(actor,org,recipients,siteId=s)=>call(actor,org,'absence',{operationId:id(++n),siteId,recipients,payload:{dateFrom:'2026-12-20',dateTo:'2026-12-20',comment:'Synthetic note'}});
  for(const [target,targetOrg] of [[aa,a],[lead,f],[prod,f]]){
   const sent=await absence(aw,a,[target]);assert.equal(sent.status,200,await sent.clone().text());
   const item=await sent.json(),received=(await rpc(target,targetOrg,'context')).entries.find(e=>e.id===item.id);
   assert.equal(received.payload.comment,'Synthetic note');assert.equal(received.outgoing,false);
   const otherInbox=target===prod?lead:prod;
   assert.ok(!(await rpc(otherInbox,f,'context')).entries.some(e=>e.id===item.id));
  }
  assert.equal((await absence(unassigned,a,[aa],null)).status,200);
  assert.equal((await absence(own,f,[prod])).status,200);
  assert.equal((await absence(aw,a,[aa,lead])).status,400);
  assert.equal((await absence(aw,a,[otherLead])).status,409);
  assert.equal((await absence(aw,a,[wrongProd])).status,409);
  assert.equal((await absence(aw,a,[ba])).status,409);
  assert.equal((await absence(aw,a,[aa],null)).status,409);
  assert.equal((await absence(aw,a,[prod],other)).status,403);
  assert.equal((await call(aa,a,'set-absence-routing',{mode:'agency'})).status,403);
  await db.query('SELECT timeax_api.fixture_revoke_foreman($1)',[aw]);
  assert.equal((await absence(aw,a,[lead])).status,409);
  assert.equal((await rpc(aw,a,'context')).entries.find(e=>e.id===historical).recipientCount,2);
 }finally{await db.close()}
});
