import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createPayslipsHandler} from '../lib/payslips.server.mjs';
const id=n=>'17000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),foreign=id(2),worker=id(3),otherWorker=id(4),owner=id(5),delegate=id(6),member=id(7),staffMember=id(8),workerIdentity=id(9);
const sourceId=id(60),unissued=id(65),site=id(61),otherSite=id(62);
const origin='https://timeax.pl',path=origin+'/api/payslips/'+org;
const stamp='2026-12-10T09:00:00.123456Z',cursor=stamp+'~'+id(20);
const contextIds={organizationId:org,membershipId:member,role:'agency_admin'};
const item={id:id(20),workerKey:worker,siteName:'Fixture plant',dateFrom:'2026-12-01',dateTo:'2026-12-31',issuedAt:stamp,netCents:10000,paidMinutes:480};
const page={...contextIds,items:[item],next:null};
function harness(value,role='agency_admin'){
 const calls=[];
 const handler=createPayslipsHandler({origin,resolveSession:async()=>({issuer:ISSUER,subject:'subject',state:'verified',isAnonymous:false,emailConfirmed:true,isActive:async()=>true,expiresAt:Date.now()+10000,workspaceRole:role,workspaceMembershipId:member}),store:{invoke:async(...params)=>{calls.push(params);return value}}});
 return {calls,post:(action,body)=>handler(new Request(path+'/'+action,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)})),get:action=>handler(new Request(path+'/'+action))};
}
test('staff archive API bounds and validates query/body; worker scope cannot read staff history',async()=>{
 const h=harness(page);
 for(const body of [{},{before:cursor}]){
  const res=await h.post('staff-publication-history',body);
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),page);
 }
 for(const body of [{before:'forged'},{limit:50},{before:cursor,workerId:otherWorker},null])
  assert.equal((await h.post('staff-publication-history',body)).status,400);
 assert.equal((await h.get('staff-publication-history')).status,405);
 assert.equal(h.calls.length,2);
 assert.equal((await harness(page,'worker').post('staff-publication-history',{})).status,403);
 assert.equal((await harness({...page,role:'accountant'},'accountant').post('staff-publication-history',{})).status,200);
 assert.equal((await harness(page,'accountant').post('staff-publication-period',{kind:'factory',sourceId,exactSource:false})).status,403);
 assert.equal((await harness({...page,organizationId:foreign}).post('staff-publication-history',{})).status,503);
 assert.equal((await harness({...page,items:Array.from({length:11},(_,n)=>({...item,id:id(20+n)}))}).post('staff-publication-history',{})).status,503);
});
test('selected period expects exact source and agency; staff context opts in but old response remains supported',async()=>{
 const doc={id:id(20),document:{source:{agencyId:org}}},input={kind:'factory',sourceId,exactSource:false};
 const result={...contextIds,sourceId,kind:'factory',documents:[doc]};
 assert.equal((await harness(result).post('staff-publication-period',input)).status,200);
 assert.equal((await harness({...result,sourceId:id(72)}).post('staff-publication-period',input)).status,503);
 assert.equal((await harness({...result,documents:[{...doc,document:{source:{agencyId:foreign}}}]}).post('staff-publication-period',input)).status,503);
 const fallback=harness({...contextIds,published:[doc]});
 assert.equal((await fallback.get('context')).status,200);
 assert.deepEqual(fallback.calls[0][2],{organizationId:org,staffArchive:true});
});
const baseline=process.env.TIMEAX_STAFF_PAYSLIPS_BASE_SQL;
const schema=`
 CREATE ROLE timeax_payroll_login;
 CREATE ROLE timeax_payroll_owner;
 CREATE SCHEMA timeax_core;
 CREATE SCHEMA timeax_api;
 CREATE TABLE timeax_core.payroll_drafts(id uuid PRIMARY KEY,agency_id uuid,member_id uuid,created_at timestamptz,assignee_id uuid);
 CREATE TABLE timeax_core.payroll_publications(id uuid PRIMARY KEY,issued_at timestamptz,document jsonb);
 CREATE TABLE timeax_core.payroll_events(id uuid PRIMARY KEY);
 CREATE TABLE timeax_core.payroll_sources(agency_id uuid,source_id uuid,member_id uuid,kind text,payload jsonb);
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
test('deployed baseline migrates to SQL keyset pages, exact assigned reads and full selected month without changing writes',{skip:!baseline},async()=>{
 const {PGlite}=await import(process.env.TIMEAX_PGLITE_MODULE?pathToFileURL(process.env.TIMEAX_PGLITE_MODULE).href:'@electric-sql/pglite');
 const db=new PGlite();await db.waitReady;
 try{
  await db.exec(schema);
  const old=await readFile(baseline,'utf8');
  await db.exec(old);
  await db.exec("ALTER FUNCTION timeax_api.payslips(text,text,text,jsonb) OWNER TO timeax_payroll_owner; REVOKE EXECUTE ON FUNCTION timeax_api.payslips(text,text,text,jsonb) FROM PUBLIC; GRANT EXECUTE ON FUNCTION timeax_api.payslips(text,text,text,jsonb) TO timeax_payroll_login; GRANT timeax_payroll_owner TO postgres WITH ADMIN TRUE, INHERIT FALSE, SET FALSE;");
  await db.exec((await readFile(new URL('../operator/staff-payslip-publication-pages.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  const check=(await db.query("SELECT pg_get_functiondef('timeax_api.payslips(text,text,text,jsonb)'::regprocedure) def, has_function_privilege('timeax_payroll_login','timeax_api.payslips(text,text,text,jsonb)','execute') can, (select not inherit_option and not set_option and admin_option from pg_auth_members where roleid='timeax_payroll_owner'::regrole and member='postgres'::regrole) restored")).rows[0];
  assert.ok(check.can&&check.restored);
  assert.equal(check.def.split(" IF p_action='read' THEN")[1],old.split(" IF p_action='read' THEN")[1]);
  await db.query("INSERT INTO timeax_core.organizations VALUES ($1,'agency','active'),($2,'agency','active')",[org,foreign]);
  await db.query('INSERT INTO timeax_core.identity_issuers VALUES ($1,true)',[ISSUER]);
  await db.query("INSERT INTO timeax_core.identities VALUES($1,$2,'owner',true),($3,$2,'accountant',true),($4,$2,'worker',true)",[owner,ISSUER,delegate,workerIdentity]);
  await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,'active','agency','agency_admin'),($4,$2,$5,'active','agency','accountant'),($6,$2,$7,'active','agency','worker')",[member,org,owner,staffMember,delegate,worker,workerIdentity]);
  const source=(kind,siteId,from,to,target=worker,sid=sourceId,orgId=org)=>({kind,agencyId:orgId,sourceId:sid,siteId,workerKey:target,factoryMonthly:kind==='factory',paidMinutes:480,siteName:'Fixture plant',dateFrom:from,dateTo:to});
  const december=source('factory',site,'2026-12-01','2026-12-31');
  await db.query('INSERT INTO timeax_core.payroll_sources VALUES($1,$2,$3,$4,$5),($1,$6,$7,$4,$8),($9,$2,$3,$4,$10)',[org,sourceId,worker,'factory',december,unissued,otherWorker,{...december,sourceId:unissued,workerKey:otherWorker},foreign,{...december,agencyId:foreign}]);
  for(let n=10;n<=34;n++){
   const snapshot=n<=31?{...december,siteId:n%2?site:otherSite,sourceId:n<15?id(77):sourceId}:source('factory',site,'2026-11-01','2026-11-30',worker,id(78));
   await db.query('INSERT INTO timeax_core.payroll_drafts VALUES($1,$2,$3,now(),$4)',[id(n),org,worker,n===10||n===33?staffMember:null]);
   await db.query('INSERT INTO timeax_core.payroll_publications VALUES($1,$2,$3)',[id(n),n===34?stamp.replace('123456','123457'):stamp,{source:snapshot,calculation:{netCents:10000}}]);
  }
  await db.query('INSERT INTO timeax_core.payroll_drafts VALUES($1,$2,$3,now(),$4)',[id(99),foreign,worker,staffMember]);
  await db.query('INSERT INTO timeax_core.payroll_publications VALUES($1,$2,$3)',[id(99),stamp,{source:{...december,agencyId:foreign},calculation:{netCents:10000}}]);
  await db.exec('SET SESSION AUTHORIZATION timeax_payroll_login');
  const get=async(action,input={},subject='owner')=>(await db.query('SELECT timeax_api.payslips($1,$2,$3,$4) AS value',[ISSUER,subject,action,{organizationId:org,...input}])).rows[0].value;
  const first=await get('staff-publication-history'),next=await get('staff-publication-history',{before:first.next}),last=await get('staff-publication-history',{before:next.next});
  assert.deepEqual([first.items.length,next.items.length,last.items.length],[10,10,5]);
  assert.deepEqual([...first.items,...next.items,...last.items].map(p=>p.id),Array.from({length:25},(_,n)=>id(34-n)));
  assert.equal(first.next,stamp+'~'+id(25));
  assert.equal(last.next,null);assert.ok(first.items.every(p=>!('document' in p)));
  assert.equal((await get('read',{id:id(10)})).document.source.paidMinutes,480);
  const compact=await get('context',{staffArchive:true});
  assert.deepEqual(compact.published,[]);
  assert.equal(compact.staffPublicationArchive,true);
  assert.deepEqual(compact.issuedSources,[{kind:'factory',sourceId,workerKey:worker}]);
  assert.equal(compact.sources.length,2);
  assert.equal((await get('context')).published.length,25);
  const month=await get('staff-publication-period',{kind:'factory',sourceId,exactSource:false});
  assert.equal(month.documents.length,22,'full selected month, including other active sites and legacy publications');
  assert.equal((await get('staff-publication-period',{kind:'factory',sourceId,exactSource:true})).documents.length,17);
  assert.equal((await get('staff-publication-history',{},'accountant')).items.length,2);
  assert.deepEqual((await get('context',{staffArchive:true},'accountant')).issuedSources,[]);
  assert.equal((await get('read',{id:id(10)},'accountant')).id,id(10));
  await assert.rejects(get('read',{id:id(12)},'accountant'),{code:'42501'});
  await assert.rejects(get('staff-publication-period',{kind:'factory',sourceId,exactSource:false},'accountant'),{code:'42501'});
  await assert.rejects(get('staff-publication-history',{},'worker'),{code:'42501'});
  await assert.rejects(get('staff-publication-history',{organizationId:foreign}),{code:'42501'});
  await assert.rejects(get('staff-publication-period',{kind:'internal',sourceId,exactSource:false}),{code:'42501'});
  assert.equal((await get('context',{workerPublicationPage:'first'},'worker')).published.length,10);
 }finally{await db.close()}
});
