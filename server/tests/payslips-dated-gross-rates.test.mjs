import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createPayslipsHandler,createPayslipsStore,validCanonicalPayslipInput} from '../lib/payslips.server.mjs';
import {factoryDatedRateSnapshot} from '../../src/hosted/factory-dated-payroll.ts';
import {simplePayValues,existingSimpleValues,SIMPLE_PAY_NOTE} from '../../src/hosted/payslips-send.ts';

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),other=id(2),worker=id(3),draftId=id(4),sourceId=id(5),admin=id(6),adminIdentity=id(7),accountant=id(8),workerIdentity=id(9),accountantIdentity=id(10);
const origin='https://timeax.example.test',url=origin+'/api/payslips/'+org+'/save';
const period=(effectiveOn,cents)=>({effectiveOn,cents});
const periods=[period('2025-11-01',3101),period('2025-11-14',3503),period('2025-11-28',3101)];
const overriden={mode:'gross-periods',amountCents:null,knownNetCents:null,ratePeriods:periods,deductions:[{name:'Monthly deduction',cents:1000}],note:SIMPLE_PAY_NOTE};
const req=(revision=1,values=overriden,operation=id(20),doc=draftId)=>({id:doc,revision,operationId:operation,values});
const row=(n,date,paidMinutes)=>({id:id(n),membershipId:worker,revision:1,data:{localDate:date,paidMinutes,startAt:date+'T06:00:00Z',endAt:date+'T14:00:00Z'}});
const source={kind:'factory',factoryMonthly:true,sourceId,agencyId:org,workerKey:worker,siteId:id(15),siteName:'Plant 1 / Plant 2',
 receiptIds:[id(16),id(17)],dateFrom:'2025-11-01',dateTo:'2025-11-30',paidMinutes:138,
 rows:[row(11,'2025-11-11',61),row(12,'2025-11-14',62),row(13,'2025-11-28',15)]};
const snapshot=()=>factoryDatedRateSnapshot(source,periods);
const gross=Math.floor((61*3101+62*3503+15*3101+30)/60);
test('dated worker rates include the boundary day and return to base; one deduction survives reopening',()=>{
 assert.deepEqual(snapshot().map(x=>[x.date,x.cents,x.effectiveOn]),[['2025-11-11',3101,'2025-11-01'],['2025-11-14',3503,'2025-11-14'],['2025-11-28',3101,'2025-11-28']]);
 const expected={grossCents:gross,netCents:gross-1000,deductionCents:1000};
 const reopened=existingSimpleValues(undefined,{...overriden,...expected,paidMinutes:138,currency:'PLN',method:'actual-canonical-v1',rateSnapshot:snapshot()});
 assert.deepEqual(reopened.datedGrossRates,periods.map(r=>({from:r.effectiveOn,rate:(r.cents/100).toFixed(2)})));
 assert.deepEqual(simplePayValues({source},reopened),{values:overriden,rateSnapshot:snapshot(),...expected});
 assert.equal(simplePayValues({source:{...source,kind:'internal'}},reopened),undefined);
 assert.equal(factoryDatedRateSnapshot(source,[period('2025-11-08',2900)]),undefined);
 assert.equal(factoryDatedRateSnapshot(source,[...periods,period('2025-12-01',2900)]),undefined);
 assert.equal(factoryDatedRateSnapshot(source,[periods[0],periods[1],periods[1]]),undefined);
 assert.equal(factoryDatedRateSnapshot({...source,rows:[source.rows[0],source.rows[0]]},periods),undefined);
});
test('existing authenticated save input allows only an additive dated method, not forged amounts',()=>{
 assert.ok(validCanonicalPayslipInput('save',req()));
 assert.ok(validCanonicalPayslipInput('save',req(1,{mode:'gross-rate',amountCents:3100,knownNetCents:null,deductions:[],note:'Legacy calc'})));
 assert.equal(validCanonicalPayslipInput('save',req(1,{...overriden,knownNetCents:5000})),false);
 assert.equal(validCanonicalPayslipInput('save',req(1,{...overriden,grossCents:gross})),false);
 assert.equal(validCanonicalPayslipInput('save',req(1,{...overriden,mode:'gross-rate',amountCents:3500})),false);
 assert.equal(validCanonicalPayslipInput('save',req(1,{...overriden,ratePeriods:[period('2025-11-31',3456)]})),false);
 assert.equal(validCanonicalPayslipInput('save',req(1,{...overriden,ratePeriods:[periods[0],periods[0]]})),false);
 assert.equal(validCanonicalPayslipInput('save',req(1,{...overriden,ratePeriods:[periods[1],periods[0]]})),false);
 assert.equal(validCanonicalPayslipInput('save',req(1,{...overriden,ratePeriods:[period('2025-11-01',3.3)]})),false);
 const days=Array.from({length:31},(_,i)=>period('2024-01-'+String(i+1).padStart(2,'0'),3100+i));
 assert.ok(validCanonicalPayslipInput('save',req(1,{...overriden,ratePeriods:days})));
});

const pglite=process.env.TIMEAX_PGLITE_MODULE,before=process.env.TIMEAX_PAYSLIP_DATED_PREDECESSOR;
const migration=readFileSync(new URL('../operator/payslips-dated-gross-rates.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const ddl=migration.slice(migration.indexOf('-- Pure calculation'),migration.indexOf('CREATE TEMP TABLE payslip_dated_rate_lease'));
test('disposable PostgreSQL: canonical worker draft recalculates trusted approved hours, keeps sealed document and legacy mode',{skip:!pglite},async()=>{
 const {PGlite}=await import(pathToFileURL(pglite).href);const db=new PGlite();
 try{
  await db.exec([
   'CREATE ROLE anon','CREATE ROLE authenticated','CREATE ROLE service_role','CREATE ROLE timeax_payroll_login','CREATE ROLE timeax_payroll_owner',
   'CREATE SCHEMA timeax_core','CREATE SCHEMA timeax_api',
   'CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text)',
   'CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,active boolean,issuer text,subject text)',
   'CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean)',
   'CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,identity_id uuid,role text,state text,organization_kind text)',
   'CREATE TABLE timeax_core.payroll_settings(agency_id uuid,enabled boolean,auto_draft boolean,revision integer)',
   'CREATE TABLE timeax_core.payroll_drafts(id uuid PRIMARY KEY,agency_id uuid,kind text,member_id uuid,source_id uuid,source jsonb,source_sha256 text,rate_snapshot jsonb,calculation jsonb,assignee_id uuid,revision integer,created_at timestamptz DEFAULT clock_timestamp())',
   "CREATE TABLE timeax_core.payroll_publications(id uuid PRIMARY KEY,document jsonb,sha256 text,issued_by uuid,issued_at timestamptz,delivery text DEFAULT 'cabinet',notification text DEFAULT 'disabled')",
   'CREATE TABLE timeax_core.payroll_events(agency_id uuid,actor_id uuid,operation_id uuid,action text,input jsonb,result jsonb,UNIQUE(actor_id,operation_id))',
   'CREATE TABLE timeax_core.payroll_sources(kind text,source_id uuid,member_id uuid,agency_id uuid,payload jsonb)',
   'CREATE TABLE timeax_core.payroll_groups(agency_id uuid)',
   'CREATE TABLE timeax_core.payroll_rates(agency_id uuid,effective_on date,created_at timestamptz)',
   'CREATE TABLE timeax_core.payroll_group_assignments(agency_id uuid,effective_on date)',
   'GRANT USAGE ON SCHEMA timeax_core,timeax_api TO timeax_payroll_owner,timeax_payroll_login',
   'GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA timeax_core TO timeax_payroll_owner'
  ].join(';\n')+';');
  for(const tenant of [org,other])await db.query("INSERT INTO timeax_core.organizations VALUES($1,'agency','active')",[tenant]);
  await db.exec("INSERT INTO timeax_core.identity_issuers VALUES('fixture',true)");
  for(const [member,identity,kind,subject,tenant] of [[admin,adminIdentity,'agency_admin','owner',org],[worker,workerIdentity,'worker','worker',org],[accountant,accountantIdentity,'accountant','accountant',org],[id(40),id(41),'agency_admin','other',other]]){
   await db.query("INSERT INTO timeax_core.identities VALUES($1,true,'fixture',$2)",[identity,subject]);
   await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,$4,'active','agency')",[member,tenant,identity,kind]);
  }
  await db.query('INSERT INTO timeax_core.payroll_settings VALUES($1,true,false,1)',[org]);
  await db.query("INSERT INTO timeax_core.payroll_sources VALUES('factory',$1,$2,$3,$4)",[sourceId,worker,org,JSON.stringify(source)]);
  const putDraft=(doc,s=source,assignee=null)=>db.query("INSERT INTO timeax_core.payroll_drafts(id,agency_id,kind,member_id,source_id,source,source_sha256,rate_snapshot,assignee_id,revision) VALUES($1,$2,$3,$4,$5,$6,'fixture-hash','[]',$7,1)",[doc,org,s.kind,worker,sourceId,JSON.stringify(s),assignee]);
  await putDraft(draftId);
  if(!before){
   await db.exec(ddl);
   const v=(await db.query('SELECT timeax_core.factory_payroll_dated_gross($1,$2) AS v',[JSON.stringify(source),JSON.stringify(overriden)])).rows[0].v;
   assert.deepEqual(v,{grossCents:gross,rateSnapshot:snapshot()});return;
  }
  await db.exec(readFileSync(before,'utf8'));
  await db.exec(
   'ALTER FUNCTION timeax_api.payslips(text,text,text,jsonb) OWNER TO timeax_payroll_owner;'
   +' REVOKE ALL ON FUNCTION timeax_api.payslips(text,text,text,jsonb) FROM PUBLIC;'
   +' GRANT EXECUTE ON FUNCTION timeax_api.payslips(text,text,text,jsonb) TO timeax_payroll_login;'
  );
  await db.exec(migration);
  const asLane=async f=>{try{return await db.transaction(async tx=>{await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_payroll_login');return f(tx)})}
   finally{await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;')}};
  const store=createPayslipsStore({query:(sql,args)=>asLane(tx=>tx.query(sql,['fixture',...args.slice(1)]))});
  const route=subject=>createPayslipsHandler({origin,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject,emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+5000,isActive:async()=>true}),store});
  const call=(action,args,actor='owner',tenant=org)=>route(actor)(new Request(origin+'/api/payslips/'+tenant+'/'+action,args?{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(args)}:{}));
  const result=await call('save',req());assert.equal(result.status,200);
  const saved=await result.json();assert.equal(saved.revision,2);
  assert.deepEqual(saved.calculation.ratePeriods,periods);assert.deepEqual(saved.calculation.rateSnapshot,snapshot());
  assert.equal(saved.calculation.grossCents,gross);assert.equal(saved.calculation.deductionCents,1000);assert.equal(saved.calculation.netCents,gross-1000);
  assert.equal((await (await call('context')).json()).factoryRatePeriodsEnabled,true);
  assert.deepEqual(await (await call('save',req())).json(),saved);
  assert.equal((await call('save',req(1,overriden,id(21)))).status,409);
  assert.equal((await call('save',req(2,overriden,id(22)),'other',other)).status,403);
  assert.equal((await call('save',req(2,overriden,id(23)),'worker')).status,403);
  assert.equal((await call('save',req(2,overriden,id(24)),'accountant')).status,403);
  assert.equal((await call('save',req(2,{...overriden,ratePeriods:[period('2025-11-02',3101)]},id(25)))).status,400);
  const internal=id(28);await putDraft(internal,{...source,kind:'internal'});
  assert.equal((await call('save',req(1,overriden,id(27),internal))).status,400);
  const old=await call('save',req(1,{mode:'gross-rate',amountCents:3000,knownNetCents:null,deductions:[],note:'Legacy calc'},id(30),internal));
  assert.equal(old.status,200);assert.equal((await old.json()).calculation.grossCents,6900);
  const issuedResponse=await call('issue',{id:draftId,revision:2,operationId:id(32),confirmed:true});
  assert.equal(issuedResponse.status,200);const issued=await issuedResponse.json();
  assert.deepEqual(issued.document.calculation,saved.calculation);
  assert.equal((await call('save',req(2,overriden,id(33)))).status,409);
  assert.deepEqual(await (await call('read/'+draftId)).json(),issued);
 }finally{await db.close()}
});
