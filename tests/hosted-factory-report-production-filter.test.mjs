import assert from 'node:assert/strict';
import {test} from 'node:test';
import {factoryReportProductions,projectFactoryProductions} from '../src/hosted/factory-report-production-filter.ts';
import {buildAgencyTimecardWorkbook} from '../src/hosted/timecard-xlsx.ts';
import ExcelJS from 'exceljs';

const row=(id,worksiteId,worksiteName,membershipId,name,paidMinutes,factoryReview='checked')=>({
 id,worksiteId,worksiteName,membershipId,workerLabel:{name},revision:1,factoryReview,
 data:{localDate:'2026-12-10',startTime:'06:00',endTime:'14:00',grossMinutes:paidMinutes+15,
  paidMinutes,breakMinutes:15,breakStatus:'taken',breakTreatment:'unpaid',comment:''}
});
const rows=[row('a','1','Production A','w1','Alice',480),row('b','2','Production B','w1','Alice',360,'pending'),
 row('c','3','Production C','w2','Bob',240)];
const provisionalRows=[row('p','3','Production C','w1','Alice',180,'pending'),row('p2','4','Production D','w3','Carol',120,'pending')];
const workbookCopy={source:'Source',site:'Site',factory:'Factory',worker:'Worker',date:'Date',start:'Start',end:'End',gross:'Gross',break:'Break',paid:'Paid',comment:'Comment',total:'Site total',worksheet:'Timecard',missingName:'Unknown',reference:'No.',internal:'Internal',factorySource:'Factory',timeZone:'Time zone',locale:'en',scope:'Scope',workerExtract:'Worker extract',breakState:'Break type',breakUnreported:'Not reported',breakNotTaken:'No break',breakPaid:'Paid',breakUnpaid:'Deducted',weekday:'Weekday',agency:'Agency',shifts:'Shifts',status:'Status',archived:'Archived',received:'Received',absences:'Absences',notInSnapshot:'Absences are not in the timecard.',shiftLabel:'Shift',preview:{status:'Preview',source:'Live hours',notice:'Not finalized',total:'Site total',recorded:'Recorded'}};
const report={source:'factory-monthly',status:'preview',organizationId:'fixture',worksiteId:'',worksiteName:'All productions',
 dateFrom:'2026-12-01',dateTo:'2026-12-31',timeZone:'Europe/Warsaw',paidMinutes:1080,grossMinutes:1125,
 checkedCount:2,rows,provisionalRows,exportRoster:[{id:'w1',name:'Alice'},{id:'w2',name:'Bob'},{id:'w3',name:'Carol'}]};

test('production multi-select intersects selected worker and keeps only scoped records and totals',()=>{
 assert.deepEqual(factoryReportProductions(report,'en').map(s=>s.id),['1','2','3','4']);
 const answer=projectFactoryProductions(report,['2','3','unrecognized','2'],'w1','en','Selected');
 assert.deepEqual(answer.siteIds,['2','3']);
 assert.deepEqual(answer.workerIds,['w1']);
 assert.equal(answer.workersNarrowed,true);
 assert.equal(projectFactoryProductions(report,['2','3']).workersNarrowed,false);
 assert.deepEqual(answer.report.rows.map(r=>r.id),['b']);
 assert.deepEqual(answer.report.provisionalRows.map(r=>r.id),['p']);
 assert.equal(answer.report.paidMinutes,360);assert.equal(answer.report.checkedCount,0);
 assert.equal(answer.report.worksiteName,'Selected');
 assert.deepEqual(answer.report.exportRoster.map(r=>r.id),['w1']);
 assert.equal(report.rows.length,3);assert.equal(report.provisionalRows.length,2);
});
test('explicit empty/vanished production or incompatible worker never widens the report',()=>{
 for(const bad of [[],['removed']]){
  const narrowed=projectFactoryProductions(report,bad);
  assert.deepEqual(narrowed.siteIds,[]);assert.deepEqual(narrowed.workerIds,[]);assert.deepEqual(narrowed.report.rows,[]);
 }
 const noMatch=projectFactoryProductions(report,['1'],'w2','en');
 assert.equal(noMatch.report.worksiteName,'Production A');
 assert.equal(noMatch.report.paidMinutes,0);
 assert.deepEqual(noMatch.workerIds,[]);
});
test('multiple workers can be selected across all sites without widening explicit empty or vanished selections',()=>{
 const selected=projectFactoryProductions(report,null,['w1','w3','w1'],'en');
 assert.equal(selected.workersNarrowed,true);
 assert.equal(selected.report.worksiteName,report.worksiteName);
 assert.deepEqual(selected.report.rows.map(r=>r.id),['a','b']);
 assert.deepEqual(selected.report.provisionalRows.map(r=>r.id),['p','p2']);
 assert.deepEqual(selected.workerIds,['w1','w3']); // A pending-only selected worker must not be bypassed by scoped saving.
 assert.deepEqual(selected.report.exportRoster.map(worker=>worker.id),['w1']);
 assert.equal(selected.report.paidMinutes,840);
 const sitePending=projectFactoryProductions(report,['2','4'],['w1','w3'],'en');
 assert.deepEqual(sitePending.workerIds,['w1','w3']);
 assert.deepEqual(sitePending.report.rows.map(r=>r.id),['b']);
 assert.deepEqual(sitePending.report.provisionalRows.map(r=>r.id),['p2']);
 for(const empty of [[],['vanished']]){
  const filtered=projectFactoryProductions(report,null,empty);
  assert.equal(filtered.workersNarrowed,true);
  assert.deepEqual(filtered.report.rows,[]);assert.deepEqual(filtered.report.provisionalRows,[]);
 }
 const intersection=projectFactoryProductions(report,['2','3'],['w1','w2']);
 assert.deepEqual(intersection.workerIds,['w1','w2']);
 assert.deepEqual(intersection.report.rows.map(r=>r.id),['b','c']);
 assert.equal(intersection.report.paidMinutes,600);
 assert.deepEqual(intersection.report.provisionalRows.map(r=>r.id),['p']);
});
test('Excel uses the same multiple-worker and production intersection',async()=>{
 const selected=projectFactoryProductions(report,['2','3'],['w1','w2'],'en').report;
 const book=buildAgencyTimecardWorkbook(selected,workbookCopy);
 const decoded=new ExcelJS.Workbook();await decoded.xlsx.load(await book.xlsx.writeBuffer());
 const [summary]=decoded.worksheets,values=[];
 summary.eachRow(r=>r.eachCell(cell=>values.push(cell.value)));
 for(const value of ['Production B','Production C','Alice','Bob'])assert.ok(values.includes(value));
 for(const value of ['Production A','Production D','Carol'])assert.ok(!values.includes(value));
});
test('the real Excel workbook only contains selected production rows',async()=>{
 const selected=projectFactoryProductions(report,['2','3'],'w1','en').report;
 const book=buildAgencyTimecardWorkbook(selected,workbookCopy,'w1');
 const decoded=new ExcelJS.Workbook();await decoded.xlsx.load(await book.xlsx.writeBuffer());
 const [summary]=decoded.worksheets,values=[];
 summary.eachRow(r=>r.eachCell(cell=>values.push(cell.value)));
 assert.ok(values.includes('Production B'));
 assert.ok(!values.includes('Production A')&&!values.includes('Production C')&&!values.includes('Bob'));
});
