import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createPayslipsHandler} from '../lib/payslips.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
const id=n=>'17000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),foreign=id(2),worker=id(3),other=id(4),actor=id(5),otherActor=id(6);
const base='https://timeax.pl',path=base+'/api/payslips/'+org;
const stamp='2026-12-10T09:00:00.123456Z',cursor=stamp+'~'+id(20);
const doc=(record,agencyId=org,workerKey=worker)=>({id:record,document:{source:{agencyId,workerKey}}});
const context=(props={})=>({organizationId:org,membershipId:worker,role:'worker',settings:null,published:[doc(id(20))],workerPublicationPage:{next:null},workers:[],accountants:[],groups:[],rates:[],groupAssignments:[],sources:[],drafts:[],...props});
function harness(value,role='worker'){
 const calls=[];
 const handler=createPayslipsHandler({origin:base,resolveSession:async()=>({issuer:ISSUER,subject:'subject',state:'verified',isAnonymous:false,emailConfirmed:true,isActive:async()=>true,expiresAt:Date.now()+10000,workspaceRole:role,workspaceMembershipId:worker}),store:{invoke:async(...params)=>{calls.push(params);return value}}});
 return {calls,get:suffix=>handler(new Request(path+suffix))};
}
test('worker history asks the pinned RPC for only one page, rejects duplicate or malformed queries',async()=>{
 const h=harness(context());
 assert.equal((await h.get('/context')).status,200);
 assert.equal(h.calls[0][2].workerPublicationPage,'first');
 assert.equal((await h.get('/context?workerPublicationPage='+encodeURIComponent(cursor))).status,200);
 assert.equal(h.calls[1][2].workerPublicationPage,cursor);
 for(const q of ['/context?workerPublicationPage=first','/context?workerPublicationPage=+','/context?workerPublicationPage='+cursor+'&workerPublicationPage='+cursor,'/read/'+id(20)+'?workerPublicationPage='+cursor,'/context?unknown='+cursor])
  assert.equal((await h.get(q)).status,404);
 assert.equal(h.calls.length,2);
 const agency=harness({},'agency_admin');
 assert.equal((await agency.get('/context?workerPublicationPage='+cursor)).status,403);
 assert.equal(agency.calls.length,0);
 assert.equal((await agency.get('/context')).status,200);
 assert.equal(agency.calls[0][2].workerPublicationPage,undefined);
});
test('worker history fails closed on bulk or foreign data; exact push read verifies both IDs',async()=>{
 for(const bad of [{published:Array.from({length:11},(_,n)=>doc(id(20+n)))},{published:[doc(id(20),foreign)]},
  {published:[doc(id(20),org,other)]},{workerPublicationPage:undefined},{workerPublicationPage:{next:cursor}}, {published:[doc(id(20)),doc(id(20))]}])
  assert.equal((await harness(context(bad)).get('/context')).status,503);
 assert.equal((await harness(doc(id(99))).get('/read/'+id(99))).status,200);
 assert.equal((await harness(doc(id(98))).get('/read/'+id(99))).status,503);
 assert.equal((await harness(doc(id(99),org,other)).get('/read/'+id(99))).status,503);
 assert.equal((await harness(doc(id(99),foreign)).get('/read/'+id(99))).status,503);
});
const baseline=process.env.TIMEAX_WORKER_PAYSLIPS_BASE_SQL;
const schema=`
 CREATE ROLE timeax_payroll_login;
 CREATE ROLE timeax_payroll_owner;
 CREATE SCHEMA timeax_core;
 CREATE SCHEMA timeax_api;
 CREATE TABLE timeax_core.payroll_drafts(id uuid PRIMARY KEY,agency_id uuid,member_id uuid,created_at timestamptz,assignee_id uuid);
 CREATE TABLE timeax_core.payroll_publications(id uuid PRIMARY KEY,issued_at timestamptz,document jsonb);
 CREATE TABLE timeax_core.payroll_events(id uuid PRIMARY KEY);
 CREATE TABLE timeax_core.payroll_sources(agency_id uuid,payload jsonb);
 CREATE TABLE timeax_core.payroll_settings(agency_id uuid PRIMARY KEY);
 CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,identity_id uuid,state text,organization_kind text,role text);
 CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text);
 CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean);
 CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean);
 CREATE TABLE timeax_core.payroll_groups(agency_id uuid);
 CREATE TABLE timeax_core.payroll_rates(agency_id uuid,effective_on date,created_at timestamptz);
 CREATE TABLE timeax_core.payroll_group_assignments(agency_id uuid,effective_on date);
 GRANT USAGE ON SCHEMA timeax_core,timeax_api TO timeax_payroll_owner;
 GRANT USAGE ON SCHEMA timeax_api TO timeax_payroll_login;
 GRANT SELECT,UPDATE ON ALL TABLES IN SCHEMA timeax_core TO timeax_payroll_owner;
`;
test('exact payroll migration pages by microsecond and id; preserves own full document and legacy reads',{skip:!baseline},async()=>{
 const {PGlite}=await import(process.env.TIMEAX_PGLITE_MODULE?pathToFileURL(process.env.TIMEAX_PGLITE_MODULE).href:'@electric-sql/pglite');
 const db=new PGlite();await db.waitReady;
 try{
  await db.exec(schema);
  await db.exec(await readFile(baseline,'utf8'));
  await db.exec('ALTER FUNCTION timeax_api.payslips(text,text,text,jsonb) OWNER TO timeax_payroll_owner; REVOKE EXECUTE ON FUNCTION timeax_api.payslips(text,text,text,jsonb) FROM PUBLIC; GRANT EXECUTE ON FUNCTION timeax_api.payslips(text,text,text,jsonb) TO timeax_payroll_login;');
  await db.exec((await readFile(new URL('../operator/worker-payslip-publication-pages.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  await db.query("INSERT INTO timeax_core.organizations VALUES ($1,'agency','active'),($2,'agency','active')",[org,foreign]);
  await db.query('INSERT INTO timeax_core.identity_issuers VALUES ($1,true)',[ISSUER]);
  await db.query("INSERT INTO timeax_core.identities VALUES($1,$2,'own',true),($3,$2,'foreign',true)",[actor,ISSUER,otherActor]);
  await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,'active','agency','worker'),($4,$2,$5,'active','agency','worker')",[worker,org,actor,other,otherActor]);
  for(let n=10;n<=32;n++){
   await db.query('INSERT INTO timeax_core.payroll_drafts VALUES($1,$2,$3,now(),NULL)',[id(n),org,worker]);
   await db.query('INSERT INTO timeax_core.payroll_publications VALUES($1,$2,$3)',[id(n),n===32?stamp.replace('123456','123457'):stamp,doc(id(n)).document]);
  }
  await db.query('INSERT INTO timeax_core.payroll_drafts VALUES($1,$2,$3,now(),NULL)',[id(99),org,other]);
  await db.query('INSERT INTO timeax_core.payroll_publications VALUES($1,$2,$3)',[id(99),stamp,doc(id(99),org,other).document]);
  await db.exec('SET SESSION AUTHORIZATION timeax_payroll_login');
  const get=async(action,input)=> (await db.query('SELECT timeax_api.payslips($1,$2,$3,$4) AS value',[ISSUER,'own',action,input])).rows[0].value;
  const first=await get('context',{organizationId:org,workerPublicationPage:'first'});
  const next=await get('context',{organizationId:org,workerPublicationPage:first.workerPublicationPage.next});
  const last=await get('context',{organizationId:org,workerPublicationPage:next.workerPublicationPage.next});
  assert.equal(first.published.length,10); assert.equal(next.published.length,10); assert.equal(last.published.length,3);
  assert.equal(last.workerPublicationPage.next,null);
  assert.equal(first.workerPublicationPage.next,stamp+'~'+id(23));
  assert.deepEqual([...first.published,...next.published,...last.published].map(p=>p.id),Array.from({length:23},(_,n)=>id(32-n)));
  assert.equal((await get('read',{organizationId:org,id:id(10)})).id,id(10));
  await assert.rejects(get('read',{organizationId:org,id:id(99)}),{code:'42501'});
  await assert.rejects(get('context',{organizationId:foreign,workerPublicationPage:'first'}),{code:'42501'});
  assert.equal((await get('context',{organizationId:org})).published.length,23);
 }finally{await db.close()}
});
