import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const pglite=process.env.TIMEAX_PGLITE_MODULE;
const sql=readFileSync(new URL('../operator/factory-receipt-history-page.sql',import.meta.url),'utf8');
const branch=sql.split('$to0$')[1].split(" IF p_action='context' THEN")[0];
const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const agency=id(1),other=id(2),factory=id(3),worksite=id(4),leader=id(5),otherLeader=id(6),admin=id(7);
const body=(org,opts={})=>JSON.stringify({organizationId:org,...opts});
test('disposable PostgreSQL: actual receipt SQL returns 10+2, filters overlap, and keeps agency and foreman scope separate',{skip:!pglite},async()=>{
 const {PGlite}=await import(pathToFileURL(pglite).href);
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text);
   CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,organization_id uuid,state text);
   CREATE TABLE timeax_core.received_factory_timecards(id uuid PRIMARY KEY,agency_id uuid,worksite_id uuid,leader_membership_id uuid,date_from date,date_to date,created_at timestamptz,snapshot jsonb);
   CREATE TABLE timeax_core.factory_receipt_agency_approvals(receipt_id uuid PRIMARY KEY,agency_id uuid,approved_at timestamptz,reconciled_snapshot jsonb);
   CREATE FUNCTION timeax_api.my_worksites(text,text,uuid) RETURNS TABLE(worksite_id uuid) LANGUAGE sql AS 'SELECT ''${worksite}''::uuid';
   CREATE FUNCTION timeax_core.factory_receipt_reconcile_ids(jsonb,timestamptz,uuid) RETURNS jsonb LANGUAGE sql AS 'SELECT ''["test"]''::jsonb';
   INSERT INTO timeax_core.organizations VALUES('${agency}','agency','active'),('${other}','agency','active');
   INSERT INTO timeax_core.worksite_organization_grants VALUES('${worksite}','${agency}','active'),('${worksite}','${other}','active');
   CREATE FUNCTION timeax_api.fixture_receipt_page(p_issuer text,p_subject text,p_action text,p_input jsonb) RETURNS jsonb
   LANGUAGE plpgsql AS $body$
   DECLARE org uuid:=(p_input->>'organizationId')::uuid; mem record;
   BEGIN
    SELECT case when org='${factory}' THEN 'team_leader' WHEN org='${agency}' THEN 'agency_admin' ELSE 'worker' END AS role,
      CASE WHEN org='${factory}' THEN 'factory' ELSE 'agency' END AS organization_kind,
      CASE WHEN org='${factory}' THEN '${leader}'::uuid ELSE '${admin}'::uuid END AS id INTO mem;
    ${branch}
    RETURN NULL;
   END
   $body$;`);
  const doc=JSON.stringify({worksiteName:'Test site',agencyName:'Test agency',factoryName:'Test factory',factoryId:factory,paidMinutes:480});
  const insert=(num,org,foreman,start='2026-12-01',end='2026-12-20')=>db.query(
   "INSERT INTO timeax_core.received_factory_timecards VALUES($1,$2,$3,$4,$5,$6,'2026-12-22 12:00:00.123456+00',$7)",
   [id(num),org,worksite,foreman,start,end,doc]);
  for(let n=100;n<112;n++)await insert(n,agency,leader,n===100?'2026-11-28':undefined);
  await insert(120,other,otherLeader);
  await insert(121,agency,otherLeader,'2026-11-01','2026-11-30');
  await db.query("INSERT INTO timeax_core.factory_receipt_agency_approvals VALUES($1,$2,NULL,NULL)",[id(110),agency]);
  const read=async(org,opts)=>(await db.query("SELECT timeax_api.fixture_receipt_page('fake','fake','receipt-history',$1) AS v",[body(org,opts)])).rows[0].v;
  const month={dateFrom:'2026-12-01',dateTo:'2026-12-31'};
  const a=await read(agency,month);
  assert.equal(a.items.length,10);
  assert.equal(a.items[0].id,id(111));
  assert.equal(a.items[1].needsReconciliation,true);
  assert.equal(a.next.createdAt,'2026-12-22T12:00:00.123456+00:00');
  const b=await read(agency,{...month,beforeId:a.next.id,beforeDateTo:a.next.dateTo,beforeCreatedAt:a.next.createdAt});
  assert.deepEqual(b.items.map(i=>i.id),[id(101),id(100)]);assert.equal(b.next,null);
  assert.ok(b.items.some(i=>i.dateFrom==='2026-11-28'));
  const leaderPage=await read(factory);
  assert.equal(leaderPage.items.length,10);
  assert.ok(leaderPage.items.every(i=>i.agencyId===agency&&i.agencyApproval===null&&!i.needsReconciliation));
  await assert.rejects(read(other),{code:'42501'});
 }finally{await db.close()}
});
