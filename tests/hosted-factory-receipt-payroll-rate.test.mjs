import assert from 'node:assert/strict';
import {test} from 'node:test';
import {factoryReceiptGrossRate,factoryReceiptPayrollGroup,saveFactoryReceiptGrossRate} from '../src/hosted/factory-receipt-payroll-rate.ts';
import {SIMPLE_PAY_NOTE} from '../src/hosted/payslips-send.ts';

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),admin=id(2),worker=id(3),other=id(4),receipt=id(5),site=id(6),draftId=id(7);
const date='2026-12-10',dateFrom='2026-12-01',dateTo='2026-12-31';
const row={id:id(10),membershipId:worker,revision:2,data:{localDate:date,paidMinutes:480,startAt:date+'T06:00:00Z',endAt:date+'T14:00:00Z'}};
const source={kind:'factory',sourceId:receipt,agencyId:org,siteId:site,dateFrom,dateTo,siteName:'Synthetic site',workerKey:worker,paidMinutes:480,rows:[row]};
const snapshot={source:'connected-factory',status:'received',organizationId:org,worksiteId:site,dateFrom,dateTo,rows:[row]};
const scope={organizationId:org,receiptId:receipt,snapshot};
const base={role:'agency_admin',membershipId:admin,organizationId:org,settings:{enabled:true},sources:[source],drafts:[],published:[],rates:[],groupAssignments:[]};
const initial={context:base,defaults:[{workerId:worker,effectiveMonth:'2026-12',basis:'gross',rateCents:2900,deductions:[{name:'Named deduction',cents:425}],revision:1}]};
const draft={id:draftId,agency_id:org,member_id:worker,kind:'factory',source_id:receipt,source,source_sha256:'fixture-source-hash',
 assignee_id:null,revision:1,rate_snapshot:[],calculation:null};
const calculations=(value,n=1)=>({...value,method:'actual-canonical-v1',currency:'PLN',paidMinutes:480,rateSnapshot:[],
 grossCents:value.amountCents*8,deductionCents:n,netCents:value.amountCents*8-n});

test('refuses other agency, mismatched receipt scope, missing approved canonical source, issued or assigned worker drafts',()=>{
 assert.equal(factoryReceiptPayrollGroup(scope,base)?.targets[0]?.source.workerKey,worker);
 for(const ctx of [
  {...base,role:'accountant'},{...base,organizationId:other},{...base,sources:[]},
  {...base,sources:[{...source,sourceId:other}]},{...base,sources:[{...source,siteId:other}]},
  {...base,sources:[{...source,rows:[{...row,revision:1}]}]},
  {...base,sources:[{...source,rows:[{...row,data:{...row.data,endAt:date+'T14:05:00Z'}}]}]},
  {...base,drafts:[{...draft,assignee_id:other}]},{...base,published:[{document:{source}}]},
 ]) assert.equal(factoryReceiptPayrollGroup(scope,ctx),undefined);
});

test('actual receipt gross rate prepares a canonical draft, keeps eligible monthly deductions, never issues',async()=>{
 const target=factoryReceiptPayrollGroup(scope,base).targets[0];
 assert.equal(factoryReceiptGrossRate(initial,target),'29.00');
 const writes=[];
 const outcome=await saveFactoryReceiptGrossRate(scope,initial,initial,worker,'31,25',async(action,body)=>{
  writes.push(action);
  if(action==='create'){
   assert.deepEqual([body.kind,body.sourceId,body.memberId],['factory',receipt,worker]);
   return draft;
  }
  assert.equal(action,'save');assert.equal(body.id,draftId);assert.equal(body.revision,1);
  assert.deepEqual(body.values,{mode:'gross-rate',amountCents:3125,knownNetCents:null,deductions:[{name:'Named deduction',cents:425}],note:SIMPLE_PAY_NOTE});
  return {...draft,revision:2,calculation:calculations(body.values,425)};
 },()=>id(writes.length+40));
 assert.deepEqual([outcome,writes],['saved',['create','save']]);
});

test('updates only an existing compatible draft, keeps its deductions and rejects stale or concurrently issued plans',async()=>{
 const values={mode:'gross-rate',amountCents:3000,knownNetCents:null,deductions:[{name:'Draft deduction',cents:101}],note:SIMPLE_PAY_NOTE};
 const previous={...draft,revision:2,calculation:calculations(values,101)};
 const observed={...initial,context:{...base,drafts:[previous]}};
 let calls=0;
 const actual=await saveFactoryReceiptGrossRate(scope,observed,observed,worker,'32',async(action,body)=>{
  calls++;assert.equal(action,'save');assert.equal(body.revision,2);
  assert.deepEqual(body.values.deductions,values.deductions);
  return {...previous,revision:3,calculation:calculations(body.values,101)};
 },()=>id(80));
 assert.deepEqual([actual,calls],['saved',1]);
 const never=()=>assert.fail('stale or ineligible draft must not be written');
 const stale={...observed,context:{...base,drafts:[{...previous,revision:3}]}};
 assert.equal(await saveFactoryReceiptGrossRate(scope,observed,stale,worker,'32',never),'invalid-or-changed');
 const issued={...observed,context:{...base,published:[{document:{source}}]}};
 assert.equal(await saveFactoryReceiptGrossRate(scope,observed,issued,worker,'32',never),'conflict');
 const replacedDefaults={...initial,defaults:[]};
 assert.equal(await saveFactoryReceiptGrossRate(scope,initial,replacedDefaults,worker,'32',never),'conflict');
 assert.equal(await saveFactoryReceiptGrossRate(scope,observed,observed,worker,'-1',never),'invalid-or-changed');
});

test('does not overwrite a calculation that appeared between context and create response',async()=>{
 const values={mode:'gross-rate',amountCents:4000,knownNetCents:null,deductions:[{name:'Other deduction',cents:50}],note:SIMPLE_PAY_NOTE};
 const actions=[];
 const result=await saveFactoryReceiptGrossRate(scope,initial,initial,worker,'30',async(action)=>{
  actions.push(action);
  return {...draft,revision:2,calculation:calculations(values,50)};
 },()=>id(85));
 assert.deepEqual([result,actions],['conflict',['create']]);
});

test('use the month source, preserving one common deduction from the old deliveries',async()=>{
 const secondReceipt=id(15),monthly=id(16),row2={...row,id:id(50),data:{...row.data,localDate:'2026-12-11',paidMinutes:240}};
 const monthlySource={...source,sourceId:monthly,factoryMonthly:true,receiptIds:[receipt,secondReceipt],paidMinutes:720,rows:[row,row2]};
 const savedValues={mode:'gross-rate',amountCents:3000,knownNetCents:null,deductions:[{name:'One monthly deduction',cents:10000}],note:SIMPLE_PAY_NOTE};
 const original1={...draft,calculation:calculations(savedValues,10000)};
 const original2={...original1,id:id(51),source_id:secondReceipt,source:{...source,sourceId:secondReceipt,rows:[row2],paidMinutes:240}};
 const current={context:{...base,drafts:[original1,original2],sources:[monthlySource]},defaults:[]};
 const monthlyScope={organizationId:org,month:'2026-12'};
 const target=factoryReceiptPayrollGroup(monthlyScope,current.context).targets[0];
 assert.equal(factoryReceiptGrossRate(current,target),'30.00');
 const canonicalDraft={...draft,id:id(17),source_id:monthly,source:monthlySource};
 const expected={...savedValues,amountCents:3200};
 const outcome=await saveFactoryReceiptGrossRate(monthlyScope,current,current,worker,'32',async(action,body)=>{
  if(action==='create'){assert.equal(body.sourceId,monthly);return canonicalDraft;}
  assert.equal(action,'save');assert.deepEqual(body.values,expected);
  return {...canonicalDraft,revision:2,calculation:{...calculations(expected,10000),paidMinutes:720,grossCents:38400,netCents:28400}};
 },()=>id(83));
 assert.equal(outcome,'saved');
});

test('quick single-rate edits cannot replace an existing dated monthly draft',async()=>{
 const monthlySource={...source,sourceId:id(16),factoryMonthly:true,receiptIds:[receipt]};
 const dated={...draft,source_id:monthlySource.sourceId,source:monthlySource,
  calculation:{...calculations({mode:'gross-periods',amountCents:3000,knownNetCents:null,deductions:[],note:SIMPLE_PAY_NOTE}),
   amountCents:null,ratePeriods:[{effectiveOn:dateFrom,cents:3000},{effectiveOn:'2026-12-12',cents:3500}]}};
 const current={...initial,context:{...base,drafts:[dated],sources:[monthlySource]}};
 const monthlyScope={organizationId:org,month:'2026-12'};
 const never=()=>assert.fail('dated monthly draft must not be overwritten by quick rate');
 assert.equal(await saveFactoryReceiptGrossRate(monthlyScope,current,current,worker,'32',never),'conflict');
});
