import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {factoryMonthBounds,factoryMonthlyReport} from '../src/hosted/factory-monthly-report.ts';
import {factoryMonthlyCopy} from '../src/hosted/factory-monthly-copy.ts';
import {factoryReviewLabel} from '../src/hosted/timecard-document.ts';
import {buildAgencyTimecardWorkbook,timecardFileName} from '../src/hosted/timecard-xlsx.ts';

const id=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),foreign=id(2),site=id(3),otherSite=id(4),a=id(5),b=id(6),c=id(7);
const row=(shift,worker,day,revision=1)=>({id:id(shift),membershipId:worker,revision,state:'ready',data:{localDate:day,startTime:'06:00',endTime:'14:00',grossMinutes:480,breakMinutes:30,breakStatus:'taken',breakTreatment:'unpaid',paidMinutes:450,comment:''}});
const archive=(n,items,agency=org,worksiteId=site)=>({id:id(n),agencyId:agency,worksiteId,dateFrom:'2026-12-01',dateTo:'2026-12-10',snapshot:{organizationId:agency,worksiteId,worksiteName:worksiteId===site?'First factory':'Second factory',dateFrom:'2026-12-01',dateTo:'2026-12-10',rows:items}});
const live=(r,agency_id=org,worksite_id=otherSite)=>({id:r.id,membership_id:r.membershipId,revision:r.revision,state:'ready',data:r.data,agency_id,worksite_id,sent:false});
const copy={source:'Source',site:'Site',factory:'Factory',worker:'Worker',date:'Date',start:'Start',end:'End',gross:'Gross',break:'Break',paid:'Paid',comment:'Comment',total:'Total',worksheet:'Timecard',missingName:'Missing',reference:'No.',internal:'Internal',factorySource:'Factory',timeZone:'Time zone',
 locale:'en-GB',scope:'Scope',workerExtract:'Worker extract',breakState:'Break type',breakUnreported:'Not reported',breakNotTaken:'No break',breakPaid:'Paid',breakUnpaid:'Deducted',
 weekday:'Weekday',agency:'Agency',shifts:'Shifts',status:'Status',archived:'Archived',received:'Received',absences:'Absences',notInSnapshot:'Absences are not part of this timecard.',shiftLabel:'Shift',preview:{status:'Preview',source:'Live hours',notice:'Not finalized',total:'Site total',recorded:'Recorded'}};
const fixture=()=>{const first=row(50,a,'2026-12-02'),second=row(51,b,'2026-12-02'),third=row(52,c,'2026-12-03');
 return {first,second,third,context:{role:'agency_admin',organizationId:org,sites:[{id:site,name:'First factory'},{id:otherSite,name:'Second factory'}],
  archive:[archive(100,[first]),archive(101,[second],org,otherSite),archive(102,[first]),archive(103,[row(55,c,'2026-12-05')],foreign)],
  liveAgencyShifts:[live(third),live(first,org,site),live(row(53,c,'2026-11-30')),live(row(54,c,'2026-12-03'),foreign),live(row(56,c,'2026-12-03'),org,id(91)),{...live(row(57,c,'2026-12-03')),tentative:true}]}}};
const label=worker=>({name:'Worker '+worker.slice(-1),reference:null,revision:1,source:'current'});

test('one agency month merges several leaders and sites, dedupes immutable shifts, and distinguishes not yet submitted hours',()=>{
 assert.deepEqual(factoryMonthBounds('2028-02'),{from:'2028-02-01',to:'2028-02-29'});
 assert.equal(factoryMonthBounds('2026-13'),undefined);
 const {first,second,third,context}=fixture();
 const report=factoryMonthlyReport(context,org,'2026-12','Factory timesheets',label);
 assert.deepEqual(report.rows.map(r=>[r.id,r.factoryReview]),[[first.id,'checked'],[second.id,'checked'],[third.id,'checked-unsent']]);
 assert.equal(report.checkedCount,3);assert.equal(report.paidMinutes,1350);assert.equal(report.dateTo,'2026-12-31');
 assert.deepEqual(report.provisionalRows.map(r=>r.id),[id(57)]);
 assert.equal(factoryMonthlyReport({...context,role:'team_leader'},org,'2026-12','Factory timesheets',label),undefined);
 assert.equal(factoryMonthlyReport(context,foreign,'2026-12','Factory timesheets',label),undefined);
 context.liveAgencyShifts.push(live({...first,revision:2},org,site));
 assert.equal(factoryMonthlyReport(context,org,'2026-12','Factory timesheets',label).rows[0].factoryReview,'checked-unsent');
});
test('corrections say who changed the hours and who still needs to confirm',async()=>{
 const {context}=fixture();
 const agency={...context,archive:[],liveAgencyShifts:[
  {...live(row(70,a,'2026-12-03',2)),state:'needs-confirmation'},
  {...live(row(71,b,'2026-12-03')),state:'needs-confirmation'},
  {...live(row(72,c,'2026-12-03',3)),state:'disputed'},
  {...live(row(73,c,'2026-12-04')),state:'needs-review'}
 ]};
 const report=factoryMonthlyReport(agency,org,'2026-12','Factory timesheets',label);
 const labels=factoryMonthlyCopy('en');
 assert.deepEqual(report.rows.map(s=>s.factoryReview),['worker-correction','worker-confirmation','disputed','pending']);
 assert.equal(factoryReviewLabel(report.rows,labels),labels.mixedReview);
 assert.equal(factoryReviewLabel([report.rows[0]],labels),labels.workerCorrection);
 assert.equal(report.checkedCount,0,'a correction does not silently count as worker acceptance');
 const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.load(await buildAgencyTimecardWorkbook(report,copy).xlsx.writeBuffer());
 assert.equal(workbook.worksheets[0].getCell('H6').value,labels.workerCorrection);
});
test('a provisional-only month opens as a preview but cannot export or accumulate forecast hours',()=>{
 const {context}=fixture();
 const preview=factoryMonthlyReport({...context,archive:[],liveAgencyShifts:context.liveAgencyShifts.filter(row=>row.tentative)},org,'2026-12','Factory timesheets',label);
 assert.equal(preview.rows.length,0);assert.equal(preview.paidMinutes,0);assert.equal(preview.grossMinutes,0);
 assert.deepEqual(preview.provisionalRows.map(r=>r.id),[id(57)]);
 assert.throws(()=>buildAgencyTimecardWorkbook(preview,copy),/No finished shifts to export/);
});
test('one actual XLSX includes all workers, reviewed and pending labels, and the complete selected month',async()=>{
 const {context}=fixture();
 const report=factoryMonthlyReport(context,org,'2026-12','Factory timesheets',label);
 const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.load(await buildAgencyTimecardWorkbook(report,copy).xlsx.writeBuffer());
 assert.equal(workbook.worksheets.length,4);
 const [summary,first,second,third]=workbook.worksheets;
 assert.equal(summary.getCell('H5').value,'Status');
 assert.equal(summary.getCell('H6').value,'Checked by foreman');
 assert.equal(summary.getCell('H8').value,'Ready, not yet sent by the foreman');
 assert.equal(first.getCell('L6').value,'Checked by foreman');
 assert.equal(second.getCell('L6').value,'Checked by foreman');
 assert.equal(third.getCell('L7').value,'Ready, not yet sent by the foreman');
 assert.ok(!JSON.stringify(workbook.model).includes('Estimated end time'));
 assert.equal(third.getCell('D35').value.toISOString().slice(0,10),'2026-12-31');
 assert.match(timecardFileName(report),/^Timeax-factory-monthly-2026-12-01/);
});

test('a returned snapshot cannot mark a shift checked after it is released for the foreman',()=>{
 const {first,context}=fixture();
 const returned={...context.archive[0],agencyApproval:'returned',returnReason:'Check the end time'};
 const current={...context,archive:[returned],liveAgencyShifts:[live(first,org,site)]};
 const report=factoryMonthlyReport(current,org,'2026-12','Factory timesheets',label);
 assert.equal(report.rows.length,1);
 assert.equal(report.rows[0].factoryReview,'checked-unsent');
 assert.equal(factoryMonthlyReport({...current,liveAgencyShifts:[]},org,'2026-12','Factory timesheets',label),undefined);
});
