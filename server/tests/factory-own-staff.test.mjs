import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {assembleAgencyOperations} from '../lib/agency-operations.mjs';
import {INTEGRATED_LANES} from '../lib/integrated.contract.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {WORKER_TERMS_ROLE,WORKER_TERMS_SHA256,WORKER_TERMS_VERSION} from '../lib/worker-terms.mjs';
import {ownStaffAllowed,ownStaffInput} from '../lib/factory-own-staff.server.mjs';

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const factory=id(1),agency=id(2),external=id(3),site=id(4),siteB=id(5),otherSite=id(6),admin=id(7),foreman=id(8),connectedForeman=id(9),worker=id(10),workerB=id(11),agencyWorker=id(12),externalAdmin=id(13),foremanB=id(14);
const origin='https://timeax.example.test',month='2025-11';
const identities={
 admin:{tenant:factory,kind:'factory',role:'factory_admin',member:admin},leader:{tenant:factory,kind:'factory',role:'team_leader',member:foreman},
 leaderB:{tenant:factory,kind:'factory',role:'team_leader',member:foremanB},
 connected:{tenant:factory,kind:'factory',role:'team_leader',member:connectedForeman},worker:{tenant:factory,kind:'factory',role:'worker',member:worker},
 coworker:{tenant:factory,kind:'factory',role:'worker',member:workerB},agency:{tenant:agency,kind:'agency',role:'worker',member:agencyWorker},
 external:{tenant:external,kind:'factory',role:'factory_admin',member:externalAdmin}
};
const base=Object.fromEntries(INTEGRATED_LANES.filter(l=>['factoryTimecards','worker'].includes(l.id)).map((l,i)=>[l.id,{
 password:String(i+1).repeat(43),hashes:Object.fromEntries(l.functions.map(f=>[f.signature,'f'.repeat(64)]))
}]));
const fixture=async invoke=>{
 const binder=await assembleAgencyOperations({origin,selfService:true,workspaceReadPassword:'w'.repeat(43),agencyOperations:{...base,workerTerms:{password:'p'.repeat(43),sha:'a'.repeat(64)}}},
 ({role})=>({async preflight(){},async query(sql,args){
   const f=identities[args[1]];
   if(role==='timeax_workspace_read_login')return {rows:f?.tenant===args[2]?[{membership_id:f.member,organization_id:f.tenant,organization_kind:f.kind,role:f.role,worksites:[]}]:[]};
   if(role===WORKER_TERMS_ROLE)return {rows:[{value:{version:WORKER_TERMS_VERSION,documentSha256:WORKER_TERMS_SHA256,accepted:true,acceptedAt:'2026-11-27T10:00:00Z'}}]};
   assert.equal(role,'timeax_factory_timecards_login');assert.equal(args[0],ISSUER);
   return invoke(sql,args);
 }}),{now:()=>1});
 const ops=binder(async r=>r.headers.has('cookie')?{state:'verified',issuer:ISSUER,subject:r.headers.get('cookie').split('=')[1],
  email:'fixture@example.test',emailConfirmed:true,isAnonymous:false,expiresAt:5000,isActive:async()=>true}:{state:'anonymous'});
 return async(action,body,actor='admin',tenant=factory)=>{
  const path='/api/factory-timecards/'+tenant+'/'+action;
  const route=ops.find(path);assert.equal(typeof route,'function',path);
  return route(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,...(actor?{cookie:'fixture='+actor}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}));
 };
};
const manual=(operationId,worksiteId=site,localDate='2025-11-03')=>({worksiteId,operationId,localDate,startTime:'06:00',endTime:'14:00',breakStatus:'not-taken',breakMinutes:0,breakTreatment:'unpaid',comment:''});
test('factory-only own staff verbs retain scope and role before SQL; worker never supplies an ID',async()=>{
 assert.equal(ownStaffAllowed('team_leader','own-staff-issue-payslip','POST'),false);
 assert.equal(ownStaffAllowed('worker','own-staff-sheet-read','GET'),false);
 assert.equal(ownStaffInput('own-staff-record',{...manual(id(25)),workerId:agencyWorker},'worker'),undefined);
 const route=await fixture(async(_s,args)=>{
  const b=JSON.parse(args[3]);assert.equal(args[2],'own-staff-context');assert.equal(b.organizationId,factory);
  const a=identities[args[1]];
  return {rows:[{value:{organizationId:factory,membershipId:a.member,role:a.role,month,ownStaffEnabled:true,sites:[],workers:[],shifts:[],drafts:[],deliveries:[]}}]};
 });
 assert.equal((await route('own-staff-context',{month})).status,200);
 assert.equal((await route('own-staff-context',{month},'worker')).status,200);
 assert.equal((await route('own-staff-context',{month},'agency',agency)).status,401);
 assert.equal((await route('own-staff-context',{month},'external',factory)).status,401);
 assert.equal((await route('own-staff-context',{month},'')).status,401);
 assert.equal((await route('own-staff-issue-payslip',{id:id(70),revision:1,confirmed:true,operationId:id(71)},'leader')).status,401);
});
const pglite=process.env.TIMEAX_PGLITE_MODULE,before=process.env.TIMEAX_FACTORY_OWN_PREDECESSOR;
const migration=readFileSync(new URL('../operator/factory-own-staff.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const ddl=migration.slice(migration.indexOf('-- These tables serve factory employee'),migration.indexOf('CREATE TEMP TABLE factory_own_staff_role_lease'));
test('factory direct lifecycle with real gateway and disposable PostgreSQL: record, return, approve, archive, issue one payslip', {skip:!pglite},async()=>{
 const {PGlite}=await import(pathToFileURL(pglite).href);const db=new PGlite();
 try{
  await db.exec([
   'CREATE ROLE anon','CREATE ROLE authenticated','CREATE ROLE service_role','CREATE ROLE timeax_factory_timecards_login','CREATE ROLE timeax_factory_timecards_owner',
   'CREATE SCHEMA timeax_core','CREATE SCHEMA timeax_api',
   'CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text)',
   'CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,active boolean,issuer text,subject text)',
   'CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean)',
   'CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,identity_id uuid,role text,state text,organization_kind text)',
   'CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean,name text)',
   'CREATE TABLE timeax_core.worksite_membership_grants(worksite_id uuid,organization_id uuid,membership_id uuid,state text,valid_from timestamptz,valid_until timestamptz)',
   'CREATE TABLE timeax_core.member_display_names(organization_id uuid,membership_id uuid,display_name text)',
   'CREATE TABLE timeax_core.factory_timecard_shifts(id uuid PRIMARY KEY)',
   'CREATE TABLE timeax_core.factory_timecard_events(id uuid PRIMARY KEY)',
   'CREATE TABLE timeax_core.factory_timecard_modes(id uuid PRIMARY KEY)',
   'CREATE TABLE timeax_core.factory_worker_placements(id uuid PRIMARY KEY)',
   'CREATE TABLE timeax_core.received_factory_timecards(id uuid PRIMARY KEY)',
   'CREATE TABLE timeax_core.payroll_drafts(id uuid PRIMARY KEY)',
   'CREATE TABLE timeax_core.payroll_publications(id uuid PRIMARY KEY)',
   "CREATE FUNCTION timeax_core.leader_is_own_staff(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT $1 IN (''"+foreman+"''::uuid,''"+foremanB+"''::uuid)'",
   "CREATE FUNCTION timeax_core.leader_team_has_worker(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT (($1=''"+foreman+"''::uuid AND $2=''"+worker+"''::uuid) OR ($1=''"+foremanB+"''::uuid AND $2=''"+workerB+"''::uuid)) AND $3=''"+site+"''::uuid'",
   "CREATE FUNCTION timeax_core.leader_team_for_worker(uuid,uuid) RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid'",
   'GRANT USAGE ON SCHEMA timeax_core,timeax_api TO timeax_factory_timecards_owner,timeax_factory_timecards_login',
   'GRANT SELECT, UPDATE ON ALL TABLES IN SCHEMA timeax_core TO timeax_factory_timecards_owner'
  ].join(';\n')+';');
  for(const [x,kind] of [[factory,'factory'],[agency,'agency'],[external,'factory']])
   await db.query("INSERT INTO timeax_core.organizations VALUES($1,$2,'active')",[x,kind]);
  for(const [x,org,name] of [[site,factory,'Plant 1'],[siteB,factory,'Plant 2'],[otherSite,external,'Other plant']])
   await db.query("INSERT INTO timeax_core.worksites VALUES($1,$2,true,$3)",[x,org,name]);
  await db.exec("INSERT INTO timeax_core.identity_issuers VALUES('fixture',true)");
  for(const [subject,{tenant,role,kind,member}] of Object.entries(identities)){
   const principal=id(300+Object.keys(identities).indexOf(subject));
   await db.query("INSERT INTO timeax_core.identities VALUES($1,true,'fixture',$2)",[principal,subject]);
   await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,$4,'active',$5)",[member,tenant,principal,role,kind]);
   await db.query("INSERT INTO timeax_core.member_display_names VALUES($1,$2,$3)",[tenant,member,subject]);
  }
  for(const [siteId,member,tenant] of [[site,foreman,factory],[site,foremanB,factory],[site,connectedForeman,factory],[site,worker,factory],[siteB,worker,factory],[site,workerB,factory],[site,agencyWorker,agency]])
   await db.query("INSERT INTO timeax_core.worksite_membership_grants VALUES($1,$2,$3,'active','2025-01-01',NULL)",[siteId,tenant,member]);
  if(before){
   await db.exec(readFileSync(before,'utf8'));
   await db.exec('ALTER FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) OWNER TO timeax_factory_timecards_owner; REVOKE ALL ON FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) FROM PUBLIC; GRANT EXECUTE ON FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) TO timeax_factory_timecards_login;');
   await db.exec(migration);
  }else{
   await db.exec(ddl);
   await db.exec("CREATE FUNCTION timeax_api.factory_timecards(text,text,text,jsonb) RETURNS jsonb LANGUAGE sql AS 'SELECT timeax_core.factory_own_staff_action(m.organization_id,m.id,m.role,i.id,$3,$4) FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id WHERE i.subject=$2 AND m.organization_kind=''factory'' AND m.organization_id=($4->>''organizationId'')::uuid'");
  }
  const route=await fixture(async(sql,args)=>{
   if(!before)return db.query(sql,['fixture',...args.slice(1)]);
   try{return await db.transaction(async tx=>{await tx.exec('SET LOCAL SESSION AUTHORIZATION timeax_factory_timecards_login');return tx.query(sql,['fixture',...args.slice(1)])})}
   finally{await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;')}
  });
  const result=async(...args)=>{const r=await route(...args);const body=await r.json();assert.equal(r.status,200,JSON.stringify({action:args[0],body}));return body};
  const get=await result('own-staff-context',{month});
  assert.deepEqual(get.workers.map(w=>w.id).sort(),[worker,workerB].sort());
  assert.equal((await route('own-staff-context',{month},'connected')).status,403);
  const original=await result('own-staff-record',manual(id(20)),'worker');
  assert.equal(original.source,'manual');assert.equal(original.status,'pending');
  assert.equal((await route('own-staff-record',{...manual(id(21)),workerId:agencyWorker})).status,403);
  assert.equal((await route('own-staff-record',{...manual(id(22),otherSite),workerId:worker})).status,403);
  const own=await result('own-staff-context',{month},'worker');assert.deepEqual(own.shifts.map(s=>s.id),[original.id]);
  assert.equal((await result('own-staff-context',{month},'coworker')).shifts.length,0);
  const pick={month,worksiteId:site,workerIds:[worker]};
  const preview=await result('own-staff-delivery-preview',pick,'leader');assert.equal(preview.paidMinutes,480);
  const first=await result('own-staff-send-sheet',{...pick,expectedDigest:preview.digest,operationId:id(23)},'leader');
  assert.equal(first.state,'pending');
  assert.equal((await route('own-staff-correct',{...manual(id(24)),id:original.id,revision:1,reason:'Revise recorded end'},'worker')).status,409);
  const returned=await result('own-staff-return-delivery',{id:first.id,revision:1,operationId:id(25),reason:'Confirm departure'});
  assert.equal(returned.state,'returned');assert.deepEqual(returned.rows,first.rows);
  const edit={...manual(id(26)),id:original.id,revision:1,workerId:worker,reason:'Confirmed in office'};
  const updated=await result('own-staff-correct',edit,'leader');assert.equal(updated.revision,2);
  assert.equal((await route('own-staff-send-sheet',{...pick,expectedDigest:preview.digest,operationId:id(27)},'leader')).status,409);
  const preview2=await result('own-staff-delivery-preview',pick,'leader');
  const second=await result('own-staff-send-sheet',{...pick,expectedDigest:preview2.digest,operationId:id(27)},'leader');
  const approved=await result('own-staff-approve-delivery',{id:second.id,revision:1,operationId:id(28)});
  assert.equal(approved.state,'approved');assert.equal(approved.rows[0].revision,2); // archived delivery unchanged

  const shiftB=await result('own-staff-record',{...manual(id(120),site,'2025-11-04'),workerId:workerB},'leaderB');
  assert.equal((await route('own-staff-record',{...manual(id(121),site,'2025-11-06'),workerId:workerB},'leader')).status,403);
  const reviewB=await result('own-staff-delivery-preview',{month,worksiteId:site},'leaderB');
  assert.deepEqual(reviewB.rows.map(row=>row.id),[shiftB.id]);
  const sentB=await result('own-staff-send-sheet',{month,worksiteId:site,expectedDigest:reviewB.digest,operationId:id(122)},'leaderB');
  const incoming=await result('own-staff-context',{month});
  assert.equal(incoming.deliveries.some(d=>d.id===sentB.id&&d.state==='pending'),true);
  assert.equal((await result('own-staff-context',{month},'leader')).deliveries.some(d=>d.id===sentB.id),false);
  const beforeApproval=await result('own-staff-sheet-preview',{month});
  assert.equal(beforeApproval.paidMinutes,480);
  assert.equal(beforeApproval.pendingCount,1);
  assert.notEqual((await route('own-staff-save-sheet',{month,expectedDigest:beforeApproval.digest,operationId:id(123)})).status,200);
  assert.equal((await result('own-staff-approve-delivery',{id:sentB.id,revision:1,operationId:id(124)})).state,'approved');
  const combined=await result('own-staff-sheet-preview',{month});
  assert.deepEqual(combined.workerIds.sort(),[worker,workerB].sort());
  assert.equal(combined.paidMinutes,960);
  assert.equal(combined.pendingCount,0);
  const allStaff=await result('own-staff-save-sheet',{month,expectedDigest:combined.digest,operationId:id(125)});
  assert.equal(allStaff.rows.length,2);
  assert.deepEqual(allStaff.workerIds.sort(),[worker,workerB].sort());
  const another=await result('own-staff-record',{...manual(id(29),siteB,'2025-11-05'),startTime:'06:00',endTime:'12:00',workerId:worker});
  await result('own-staff-approve',{id:another.id,revision:1,operationId:id(30)});
  const current=await result('own-staff-sheet-preview',{month,workerIds:[worker]});
  assert.equal(current.paidMinutes,840);assert.equal(current.pendingCount,0);
  const sheet=await result('own-staff-save-sheet',{month,workerIds:[worker],expectedDigest:current.digest,operationId:id(31)});
  assert.equal(sheet.state,'saved');
  const draft=await result('own-staff-save-payslip',{month,workerId:worker,sheetId:sheet.id,rateCents:3100,deductions:[{name:'Monthly deduction',cents:1000}],revision:0,operationId:id(32)});
  assert.equal(draft.grossCents,43400);assert.equal(draft.netCents,42400);assert.equal(draft.state,'draft');
  assert.equal((await route('own-staff-payslip-read/'+draft.id,undefined,'worker')).status,403);
 const datedMigration=readFileSync(new URL('../operator/factory-own-staff-dated-rates.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n');
 const rpcDefinition=async()=>(await db.query("SELECT pg_get_functiondef('timeax_api.factory_timecards(text,text,text,jsonb)'::regprocedure) AS d")).rows[0].d;
 const predecessor=await rpcDefinition();
 if(before){
  const projection=readFileSync(new URL('../operator/factory-admin-worker-foreman-read.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  await db.exec('GRANT timeax_factory_timecards_owner TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET FALSE GRANTED BY postgres');
  await db.exec(projection);await db.exec(projection);
  const grant=(await db.query("SELECT admin_option,inherit_option,set_option FROM pg_auth_members WHERE roleid='timeax_factory_timecards_owner'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole" )).rows;
  assert.deepEqual(grant,[{admin_option:false,inherit_option:false,set_option:false}]);
  assert.match(await rpcDefinition(),/jsonb_build_object\('leaderId',timeax_core\.leader_team_for_worker\(m\.id,g\.worksite_id\)\)/);
 }
 const payrollBaseline=await rpcDefinition();
 await db.exec(datedMigration);
 assert.equal(await rpcDefinition(),payrollBaseline);
 if(before)assert.notEqual(payrollBaseline,predecessor);
 assert.equal((await result('own-staff-context',{month})).datedRatesEnabled,true);
 assert.deepEqual((await result('own-staff-context',{month})).drafts,[draft]);
 assert.equal((await result('own-staff-context',{month},'worker')).datedRatesEnabled,undefined);
 const rateOverrides=[{from:'2025-11-05',to:'2025-11-05',rateCents:3703},{from:'2025-11-06',to:'2025-11-06',rateCents:4200}];
 const editDraft={month,workerId:worker,sheetId:sheet.id,rateCents:3101,deductions:[{name:'Monthly deduction',cents:1000}],revision:1,operationId:id(37)};
 const saveWithRates={...editDraft,rateOverrides};
 const invalidRanges=[
  [{from:'2025-11-03',to:'2025-11-05',rateCents:3200},rateOverrides[0]],
  [{from:'2025-11-31',to:'2025-11-31',rateCents:3200}],
  [{from:'2025-10-31',to:'2025-11-05',rateCents:3200}],
  [{...rateOverrides[0],paidMinutes:12}]
 ];
 for(const ranges of invalidRanges){
  assert.equal((await route('own-staff-save-payslip',{...editDraft,rateOverrides:ranges})).status,400);
  await assert.rejects(db.query("SELECT timeax_core.factory_own_staff_rate_periods('[]','2025-11-01',$1::jsonb)",[JSON.stringify(ranges)]));
 }
 assert.equal((await route('own-staff-save-payslip',saveWithRates,'leader')).status,401);
 const dated=await result('own-staff-save-payslip',saveWithRates);
 assert.equal(dated.grossCents,47026);assert.equal(dated.netCents,46026);
 assert.deepEqual(dated.rateOverrides,rateOverrides.map((r,i)=>({...r,paidMinutes:i===0?360:0})));
 assert.deepEqual(await result('own-staff-save-payslip',saveWithRates),dated);
 assert.equal((await route('own-staff-save-payslip',{...editDraft,operationId:id(38),revision:2})).status,409);
 const reset=await result('own-staff-save-payslip',{...editDraft,operationId:id(39),revision:2,rateOverrides:[]});
 assert.equal(reset.grossCents,43414);assert.equal(reset.rateOverrides,undefined);
 const latest=await result('own-staff-save-payslip',{...saveWithRates,operationId:id(40),revision:3});
 assert.deepEqual((await result('own-staff-context',{month})).drafts,[latest]);
 const sent=await result('own-staff-issue-payslip',{id:latest.id,revision:4,operationId:id(33),confirmed:true});
  assert.equal(sent.state,'issued');
 assert.deepEqual(sent.rateOverrides,dated.rateOverrides);
  assert.deepEqual(await result('own-staff-payslip-read/'+sent.id,undefined,'worker'),sent);
  assert.equal((await route('own-staff-payslip-read/'+sent.id,undefined,'coworker')).status,403);
  assert.equal((await route('own-staff-payslip-read/'+sent.id,undefined,'external',external)).status,403);
  assert.equal((await route('own-staff-record',{...manual(id(34),siteB,'2025-11-06'),workerId:worker})).status,409);
  assert.equal((await route('own-staff-return-delivery',{id:second.id,revision:2,operationId:id(35),reason:'Would reopen issued month'})).status,409);
  assert.equal((await result('own-staff-history',{kind:'payslips'},'worker')).items.length,1);
  assert.equal((await result('own-staff-history',{kind:'payslips'},'coworker')).items.length,0);
  assert.equal((await result('own-staff-history',{kind:'deliveries'},'leader')).items.length,2);
  assert.equal((await db.query('SELECT count(*)::int AS num FROM timeax_core.payroll_publications')).rows[0].num,0);
 }finally{await db.close()}
});
