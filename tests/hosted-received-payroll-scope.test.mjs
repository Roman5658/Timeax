import test from 'node:test';
import assert from 'node:assert/strict';
import {receiptPayrollRequest,receivedPayrollWorkers,receivedPayrollScopes,payrollNameMatches} from '../src/hosted/received-payroll-scope.ts';
import {scopeCanonicalMonthPayroll} from '../src/hosted/site-sheet-payroll-scope.ts';
const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),receipt=id(2),worker=id(3),other=id(4),zero=id(5),dec='2026-12',jan='2027-01';
const row=(member,localDate,paidMinutes=60)=>({membershipId:member,data:{localDate,paidMinutes}});
const detail={id:receipt,agencyApproval:'approved',snapshot:{source:'connected-factory',status:'received',organizationId:org,worksiteName:'Carrier',dateFrom:dec+'-01',dateTo:jan+'-05',
 rows:[row(worker,dec+'-08'),row(worker,dec+'-09'),row(other,jan+'-02'),row(zero,dec+'-03',0)]}};
test('the exact approved delivery only selects its payable workers in each month',()=>{
 assert.deepEqual(receivedPayrollScopes(detail,org).map(s=>[s.month,s.workerIds]),[[dec,[worker]],[jan,[other]]]);
 for(const state of ['pending','returned',undefined])assert.deepEqual(receivedPayrollScopes({...detail,agencyApproval:state},org),[]);
 assert.deepEqual(receivedPayrollScopes(detail,id(999)),[]);
 assert.throws(()=>receivedPayrollWorkers(detail,org,{id:id(90),month:dec}));
 assert.throws(()=>receivedPayrollWorkers(detail,org,{id:receipt,month:'2026-11'}));
});
test('rejects attempts to combine direct receipt with different payroll selections',()=>{
 const url='?factoryMonth='+dec+'&receipt='+receipt;
 assert.deepEqual(receiptPayrollRequest(url),{id:receipt,month:dec});
 assert.equal(receiptPayrollRequest('?factoryMonth='+dec),undefined);
 for(const tail of ['&factoryMonth='+jan,'&receipt='+receipt,'&siteSheet='+receipt,'&timecard='+receipt])assert.equal(receiptPayrollRequest(url+tail),null);
});
test('the delivery never becomes a second payroll source or pulls in another month',()=>{
 const view=receivedPayrollWorkers(detail,org,{id:receipt,month:dec});
 const group=(month,kind='factory')=>({kind,factoryMonthly:kind==='factory',dateFrom:month+'-01',targets:[{source:{workerKey:worker,paidMinutes:120}},{source:{workerKey:other,paidMinutes:900}}]});
 const [visible]=scopeCanonicalMonthPayroll([group(dec),group(jan),group(dec,'internal')],view.month,view.workerIds);
 assert.equal(visible.dateFrom,dec+'-01');
 assert.deepEqual(visible.targets,[{source:{workerKey:worker,paidMinutes:120}}]);
});
test('search tolerates reversed names, accents and extra whitespace',()=>{
 assert.equal(payrollNameMatches('Łukasz Żółć','zolc  lukasz'),true);
 assert.equal(payrollNameMatches('Roman Pysanyi','  PYSANYI '),true);
 assert.equal(payrollNameMatches('Roman Pysanyi','Alina'),false);
});
