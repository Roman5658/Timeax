import test from 'node:test';
import assert from 'node:assert/strict';
import {scopeCanonicalMonthPayroll,siteSheetPayrollRequest,siteSheetPayrollWorkers} from '../src/hosted/site-sheet-payroll-scope.ts';
import {buildSimpleIssuePlan,simpleSourceGroups} from '../src/hosted/payslips-send.ts';
import {factoryReceiptPayrollGroup,saveFactoryReceiptGrossRate} from '../src/hosted/factory-receipt-payroll-rate.ts';
const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),worker=id(2),other=id(3),report=id(4),site=id(5),sender=id(6),sourceId=id(7),draftId=id(8);
const month='2026-12',from=month+'-01',to=month+'-31';
const url='?factoryMonth='+month+'&siteSheet='+report;
const row=(n,m,mins,place=site)=>({id:id(n),membershipId:m,revision:1,worksiteId:place,data:{localDate:month+'-10',paidMinutes:mins,startAt:month+'-10T10:00:00Z',endAt:month+'-10T14:00:00Z'}});
const main={kind:'factory',factoryMonthly:true,sourceId,agencyId:org,siteId:site,siteName:'Plant and other sites',workerKey:worker,dateFrom:from,dateTo:to,paidMinutes:720,rows:[row(10,worker,480),row(11,worker,240,id(9))]};
const another={...main,workerKey:other,paidMinutes:240,rows:[row(12,other,240)]};
const otherMonth={...main,dateFrom:'2026-11-01',dateTo:'2026-11-30',sourceId:id(15)};
const context={organizationId:org,membershipId:sender,role:'agency_admin',settings:{enabled:true},sources:[main,another,otherMonth],drafts:[],published:[],rates:[],groupAssignments:[]};
const saved={id:report,organizationId:org,worksiteId:site,month,worksiteName:'Plant A',workerCount:1,
 snapshot:{organizationId:org,worksiteId:site,month,rows:[main.rows[0],row(13,worker,180)]}};
test('site payroll recognizes one exact month and one saved report parameter; no mixed receipt mode',()=>{
 assert.deepEqual(siteSheetPayrollRequest(url),{id:report,month});
 assert.equal(siteSheetPayrollRequest('?factoryMonth=2026-12'),undefined);
 for(const malformed of ['?siteSheet=', '?siteSheet='+report, '?siteSheet=forged&factoryMonth=2026-12',
  url+'&siteSheet='+report,url+'&factoryMonth=2026-11',url+'&timecard='+id(40),'?siteSheet='+report+'&factoryMonth=2026-13'])
  assert.equal(siteSheetPayrollRequest(malformed),null,malformed);
});
test('saved report verifies exact organization, report, month, site and deduplicated worker roster',()=>{
 const request=siteSheetPayrollRequest(url);
 assert.deepEqual(siteSheetPayrollWorkers(saved,org,request),{id:report,month,name:'Plant A',workerIds:[worker]});
 for(const wrong of [{...saved,id:other},{...saved,organizationId:other},{...saved,month:'2026-11'},
  {...saved,workerCount:2},{...saved,snapshot:{...saved.snapshot,worksiteId:other}},{...saved,snapshot:{...saved.snapshot,rows:[]}}])
  assert.throws(()=>siteSheetPayrollWorkers(wrong,org,request),/unavailable/);
});
test('site limits recipients only; canonical sources and approved hours stay full, not another month or worker',()=>{
 const groups=simpleSourceGroups(context,true),scoped=scopeCanonicalMonthPayroll(groups,month,[worker,worker]);
 assert.equal(scoped.length,1); assert.equal(scoped[0].targets.length,1); assert.equal(scoped[0].targets[0].source,main);
 const input={grossRateOverride:'32.00',deductions:[]};
 const plan=buildSimpleIssuePlan(scoped[0],context,new Map([[worker,input]]));
 assert.equal(plan[0].target.source,main);
 assert.equal(plan[0].pay.grossCents,38400);
 assert.equal(buildSimpleIssuePlan(scoped[0],context,new Map([[other,input]])),undefined);
 assert.deepEqual(scopeCanonicalMonthPayroll(groups,null,[worker]),[]);
 assert.deepEqual(scopeCanonicalMonthPayroll(groups,month,[]),[]);
 assert.deepEqual(scopeCanonicalMonthPayroll(groups,month,['forged']),[]);
 assert.equal(scopeCanonicalMonthPayroll(groups,month).at(0).targets.length,2);
});
test('individual rate from saved site worklist writes a single canonical monthly draft and cannot write another worker',async()=>{
 const scope={organizationId:org,month,workerIds:[worker]},read={context,defaults:[]};
 assert.equal(factoryReceiptPayrollGroup(scope,context)?.targets[0]?.source,main);
 assert.equal(await saveFactoryReceiptGrossRate(scope,read,read,other,'33',()=>assert.fail('wrong worker write')),'conflict');
 const events=[],draft={id:draftId,agency_id:org,member_id:worker,kind:'factory',source_id:sourceId,source:main,source_sha256:'source-hash',assignee_id:null,revision:1,rate_snapshot:[],calculation:null};
 const savedRate=await saveFactoryReceiptGrossRate(scope,read,read,worker,'32',async(action,body)=>{
  events.push(action);
  if(action==='create'){
   assert.deepEqual([body.kind,body.sourceId,body.memberId],['factory',sourceId,worker]);
   return draft;
  }
  assert.equal(action,'save');assert.equal(body.id,draftId);
  return {...draft,revision:2,calculation:{...body.values,method:'actual-canonical-v1',currency:'PLN',paidMinutes:720,rateSnapshot:[],
   grossCents:38400,deductionCents:0,netCents:38400}};
 },()=>id(18));
 assert.deepEqual([savedRate,events],['saved',['create','save']]);
 const issued={...context,published:[{document:{source:{...main,siteId:id(9)}}}]};
 assert.equal(scopeCanonicalMonthPayroll(simpleSourceGroups(issued,true),month,[worker])[0].targets.length,0);
 assert.equal(factoryReceiptPayrollGroup(scope,issued),undefined);
});
