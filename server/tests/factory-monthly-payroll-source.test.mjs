import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const fixture=process.env.TIMEAX_MONTHLY_PAYROLL_BASE_SQL;
const u=n=>'70000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=u(1),worker=u(2),s1=u(3),s2=u(4),r1=u(5),r2=u(6),r3=u(7),r4=u(8),rOther=u(9),other=u(10),foreignWorker=u(11);
const base=`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE ROLE timeax_payroll_login NOLOGIN; CREATE ROLE timeax_factory_timecards_login NOLOGIN;
 CREATE ROLE timeax_payroll_owner NOLOGIN;
 CREATE SCHEMA timeax_core;
 GRANT USAGE,CREATE ON SCHEMA timeax_core TO timeax_payroll_owner;
 CREATE TABLE timeax_core.internal_timecards(id uuid,organization_id uuid,worksite_id uuid,date_from date,date_to date,snapshot jsonb);
 CREATE TABLE timeax_core.received_factory_timecards(id uuid PRIMARY KEY,agency_id uuid,worksite_id uuid,date_from date,date_to date,snapshot jsonb,leader_membership_id uuid);
 CREATE TABLE timeax_core.factory_receipt_agency_approvals(receipt_id uuid PRIMARY KEY,agency_id uuid,approved_at timestamptz,approved_by uuid,reconciled_snapshot jsonb);
 CREATE TABLE timeax_core.factory_timecard_shifts(id uuid,agency_id uuid,membership_id uuid,local_date date,worksite_id uuid,cancelled_at timestamptz);
 CREATE TABLE timeax_core.organizations(id uuid,name text);
 CREATE TABLE timeax_core.memberships(id uuid,organization_id uuid,role text);
 CREATE TABLE timeax_core.payroll_settings(agency_id uuid,enabled boolean,auto_draft boolean);
 CREATE TABLE timeax_core.payroll_drafts(id uuid DEFAULT gen_random_uuid(),agency_id uuid,member_id uuid,kind text,source_id uuid,source jsonb,source_sha256 text,
 rate_snapshot jsonb,assignee_id uuid,calculation jsonb,revision int DEFAULT 1, UNIQUE(kind,source_id,member_id));
 CREATE TABLE timeax_core.payroll_publications(id uuid PRIMARY KEY,document jsonb);
 CREATE FUNCTION timeax_core.payroll_rate_snapshot(uuid,uuid,jsonb) RETURNS jsonb LANGUAGE sql AS 'SELECT ''[]''::jsonb';
 CREATE FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid) RETURNS boolean LANGUAGE sql AS
  'SELECT EXISTS(SELECT 1 FROM timeax_core.received_factory_timecards WHERE agency_id=$2 AND worksite_id=$1 AND snapshot->''rows'' @> jsonb_build_array(jsonb_build_object(''id'',$4)))';
 GRANT SELECT ON ALL TABLES IN SCHEMA timeax_core TO timeax_payroll_owner;
 GRANT INSERT,UPDATE ON timeax_core.payroll_drafts TO timeax_payroll_owner;
 GRANT UPDATE ON timeax_core.payroll_settings TO timeax_payroll_owner;
 `;
const shift=(n,member,day,start,end,minutes)=>({id:u(n),membershipId:member,revision:1,state:'ready',data:{localDate:day,startAt:day+'T'+start+':00Z',endAt:day+'T'+end+':00Z',paidMinutes:minutes}});

test('two weekly deliveries produce one payroll per worker and month, keep deductions on refresh, and cannot issue a stale or duplicate slip',{skip:!fixture},async()=>{
 const {PGlite}=await import(process.env.TIMEAX_PGLITE_MODULE?pathToFileURL(process.env.TIMEAX_PGLITE_MODULE).href:'@electric-sql/pglite');
 const db=new PGlite();await db.waitReady;
 try{
  await db.exec(base);await db.exec(await readFile(fixture,'utf8'));
  await db.exec(`ALTER VIEW timeax_core.payroll_sources OWNER TO timeax_payroll_owner;
    ALTER FUNCTION timeax_core.payroll_make_drafts(text,uuid,uuid) OWNER TO timeax_payroll_owner;
    ALTER FUNCTION timeax_core.factory_receipt_auto_draft_after_approval() OWNER TO timeax_payroll_owner;
    CREATE TRIGGER fixture_auto_draft AFTER UPDATE OF approved_at ON timeax_core.factory_receipt_agency_approvals
    FOR EACH ROW WHEN(OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL)
    EXECUTE FUNCTION timeax_core.factory_receipt_auto_draft_after_approval();`);
  await db.exec((await readFile(new URL('../operator/factory-monthly-payroll-source.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  await db.exec((await readFile(new URL('../operator/factory-monthly-payroll-issue-reasons.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  await db.exec('DROP FUNCTION timeax_core.factory_receipt_locks_shift(uuid,uuid,date,uuid)');
  await db.query("INSERT INTO timeax_core.organizations VALUES($1,'Agency'),($2,'Other')",[org,other]);
  await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,'worker'),($3,$4,'worker')",[worker,org,foreignWorker,other]);
  await db.query('INSERT INTO timeax_core.payroll_settings VALUES($1,true,true)',[org]);
  const a=shift(20,worker,'2026-02-01','08:00','12:00',240),b=shift(21,worker,'2026-02-08','06:00','14:00',480);
  const c=shift(22,worker,'2026-03-01','07:00','12:00',300),d=shift(23,foreignWorker,'2026-02-09','09:00','10:00',60);
  async function send(id,agency,site,row,approved){
   const day=row.data.localDate,s={status:'received',worksiteName:site===s1?'Line 1':'Line 2',rows:[row]};
   await db.query('INSERT INTO timeax_core.received_factory_timecards VALUES($1,$2,$3,$4,$4,$5)',[id,agency,site,day,s]);
   await db.query('INSERT INTO timeax_core.factory_receipt_agency_approvals VALUES($1,$2,null,null,null)',[id,agency]);
   if(approved)await approve(id);
  }
  const approve=id=>db.query('UPDATE timeax_core.factory_receipt_agency_approvals SET approved_at=now(),approved_by=$2 WHERE receipt_id=$1',[id,u(55)]);
  const sources=async()=> (await db.query('SELECT payload FROM timeax_core.payroll_sources WHERE agency_id=$1 ORDER BY payload->>\'dateFrom\'',[org])).rows.map(r=>r.payload);
  const draft=async()=> (await db.query("SELECT * FROM timeax_core.payroll_drafts WHERE member_id=$1 AND source->>'dateFrom'='2026-02-01'",[worker])).rows[0];
  const issue=(id,s)=>db.query('INSERT INTO timeax_core.payroll_publications VALUES($1,$2)',[id,{source:s}]);
  await send(r1,org,s1,a,true);
  const [first]=await sources();const firstDraft=await draft();
  assert.equal(first.paidMinutes,240);
  const settings={mode:'gross-rate',amountCents:3000,deductions:[{name:'Monthly deduction',cents:10000}]};
  await db.query("UPDATE timeax_core.payroll_drafts SET calculation=$2,revision=revision+1 WHERE id=$1",[firstDraft.id,settings]);
  await send(r2,org,s2,b,false);
  await assert.rejects(issue(firstDraft.id,first),/deliveries have not been approved/);
  await approve(r2);
  await send(r3,org,s1,a,true); // old migrated duplicate deliveries must not duplicate hours.
  await send(r4,org,s1,c,true);
  await send(rOther,other,s1,d,true);
  const [month,march]=await sources();
  assert.equal(month.sourceId,first.sourceId);assert.notEqual(march.sourceId,month.sourceId);
  assert.deepEqual(month.rows.map(x=>x.id),[a.id,b.id]);assert.equal(month.paidMinutes,720);assert.equal(month.dateTo,'2026-02-28');
  assert.deepEqual(month.receiptIds,[r1,r2,r3]);assert.equal(march.paidMinutes,300);
  await assert.rejects(issue(firstDraft.id,first),{code:'23505'});
  await assert.rejects(issue(u(80),{...month,sourceId:r1,factoryMonthly:false}),{code:'23505'});
  await db.query("SELECT timeax_core.payroll_make_drafts('factory',$1,$2)",[month.sourceId,worker]);
  const refreshed=await draft();assert.equal(refreshed.id,firstDraft.id);assert.equal(refreshed.calculation,null);
  assert.deepEqual(refreshed.prior_monthly_calculation,settings);assert.equal(refreshed.source.paidMinutes,720);
  const once={...settings,paidMinutes:720,grossCents:36000,netCents:26000,deductionCents:10000};
  await db.query('UPDATE timeax_core.payroll_drafts SET calculation=$2 WHERE id=$1',[refreshed.id,once]);
  await db.query("INSERT INTO timeax_core.factory_timecard_shifts VALUES ($1,$2,$3,'2026-02-20',$4,NULL)",[u(82),org,worker,s1]);
  await assert.rejects(issue(refreshed.id,refreshed.source),/shifts have not been sent/);
  await db.query('UPDATE timeax_core.factory_timecard_shifts SET cancelled_at=now() WHERE id=$1',[u(82)]);
  await issue(refreshed.id,refreshed.source);
  await assert.rejects(issue(u(81),refreshed.source),{code:'23505'});
  const rec=await db.query("SELECT snapshot->'rows' AS rows FROM timeax_core.received_factory_timecards WHERE id=$1",[r1]);
  assert.deepEqual(rec.rows[0].rows,[a]);
 }finally{await db.close()}
});
