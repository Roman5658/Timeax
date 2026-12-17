import {receiptWagePreview,receiptWageValues,receiptWageScope} from '../src/hosted/received-wage-preview.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {buildAgencyTimecardWorkbook,snapshotExportRows,timecardFileName} from '../src/hosted/timecard-xlsx.ts';
const copy={source:'Source',site:'Worksite',factory:'Factory',worker:'Worker',date:'Date',start:'Start',end:'End',gross:'Gross hours',break:'Break',paid:'Paid time',comment:'Comment',total:'Worksite total',worksheet:'Monthly timecard',missingName:'Name not recorded',reference:'No.',internal:'Internal',factorySource:'Factory',timeZone:'Time zone',
 locale:'en-US',scope:'Scope',workerExtract:'Worker extract',breakState:'Break type',breakUnreported:'Not reported',breakNotTaken:'No break',breakPaid:'Paid',breakUnpaid:'Deducted',
 weekday:'Weekday',agency:'Agency',shifts:'Shifts',status:'Status',archived:'Archived',received:'Received',absences:'Absences',notInSnapshot:'Absences are not part of this timecard.',shiftLabel:'Shift'};
const monday='2026-11-02',sunday='2026-11-01';
const snapshot={source:'internal-agency',status:'archived',worksiteId:'10000000-0000-4000-8000-000000000000',worksiteName:'=External()',dateFrom:sunday,dateTo:monday,timeZone:'Europe/Warsaw',paidMinutes:930,rows:[
 {id:'bbb',membershipId:'a1000000-0000-4000-8000-000000000001',workerLabel:{name:'=HYPERLINK("https://example.test")',reference:'15'},data:{localDate:monday,startTime:'21:00',endTime:'05:00',grossMinutes:480,breakMinutes:30,breakStatus:'taken',breakTreatment:'unpaid',paidMinutes:450,comment:'@test'}},
 {id:'aaa',membershipId:'a2000000-0000-4000-8000-000000000002',data:{localDate:sunday,startTime:'08:00',endTime:'16:00',grossMinutes:480,breakMinutes:0,breakStatus:'not-reported',breakTreatment:'unpaid',paidMinutes:480,comment:''}}
]};
async function roundtrip(book){
 const bytes=Buffer.from(await book.xlsx.writeBuffer());
 assert.equal(bytes.subarray(0,2).toString(),'PK');
 const loaded=new ExcelJS.Workbook();await loaded.xlsx.load(bytes);return loaded;
}
function minutes(value){
 return value instanceof Date?Math.round((value.getTime()+2209161600000)/60000):Math.round(value*1440);
}
test('legacy visual workbook has worksite totals, separate workers and proper Excel dates/times',async()=>{
 const loaded=await roundtrip(buildAgencyTimecardWorkbook(snapshot,copy)),[summary,first,second]=loaded.worksheets;
 assert.equal(summary.name,'Worksite total');assert.equal(loaded.worksheets.length,3);
 assert.equal(summary.getCell('B3').value,'Internal');
 assert.match(summary.getCell('A2').value,/^=External\(\)/);
 assert.equal(summary.getCell('A2').type,ExcelJS.ValueType.String);
 assert.equal(summary.getCell('G6').value,'—');
 assert.equal(minutes(summary.getCell('F8').value),930);
 assert.equal(summary.getCell('F8').numFmt,'[h]:mm');
 assert.equal(summary.getCell('A5').fill.fgColor.argb,'FF385A48');
 assert.equal(summary.getCell('A8').fill.fgColor.argb,'FFDCE7F2');
 assert.ok([first.name,second.name].includes('Name not recorded'));
 const shiftSheet=[first,second].find(sheet=>sheet.name!=='Name not recorded'),
  sundaySheet=[first,second].find(sheet=>sheet.name==='Name not recorded');
 assert.equal(shiftSheet.getCell('A6').type,ExcelJS.ValueType.String);
 assert.match(shiftSheet.getCell('A6').value,/No. 15$/);
 assert.equal(shiftSheet.getCell('D5').value.toISOString().slice(0,10),sunday);
 assert.equal(shiftSheet.getCell('D6').value.toISOString().slice(0,10),monday);
 assert.equal(shiftSheet.getCell('E6').value,'Monday');
 assert.equal(minutes(shiftSheet.getCell('F6').value),21*60);
 assert.equal(minutes(shiftSheet.getCell('G6').value),5*60);
 assert.equal(minutes(shiftSheet.getCell('J6').value),450);
 assert.equal(shiftSheet.getCell('K6').value,'Deducted');
 assert.equal(shiftSheet.getCell('M6').value,'@test');
 assert.equal(shiftSheet.getCell('A6').fill.fgColor.argb,'FFDDF1DF');
 assert.equal(sundaySheet.getCell('A5').fill.fgColor.argb,'FFD5EBE9');
 assert.equal(sundaySheet.getCell('I5').value,'Not reported');
 assert.equal(shiftSheet.autoFilter,'A4:M6');
 assert.equal(snapshot.rows[0].id,'bbb','does not mutate server snapshot');
 assert.match(timecardFileName(snapshot),/^Timeax-agency-.*\.xlsx$/);
});
test('factory-supplied tab shows intact factory and recipient labels, source and receipt',()=>{
 const source={...snapshot,source:'connected-factory',status:'received',factoryName:'Example factory',agencyName:'Example recipient'};
 const [summary,worker]=buildAgencyTimecardWorkbook(source,copy).worksheets;
 assert.equal(summary.getCell('B3').value,'Factory');
 assert.equal(summary.getCell('D3').value,'Received');
 assert.equal(summary.getCell('B4').value,'Example factory');
 assert.equal(summary.getCell('D4').value,'Example recipient');
 assert.equal(worker.getCell('B5').value,'Example recipient');
 assert.equal(worker.getCell('D5').value.toISOString().slice(0,10),sunday);
 assert.equal(worker.getCell('F5').value,null);
 assert.match(timecardFileName(source),/^Timeax-factory-.*\.xlsx$/);
});
test('single-worker file isolates membership and marks its scope without changing the whole saved timecard',async()=>{
 const first=snapshot.rows[0],second={...snapshot.rows[1],workerLabel:first.workerLabel};
 const original={...snapshot,rows:[first,second]};
 const full=await roundtrip(buildAgencyTimecardWorkbook(original,copy));
 assert.equal(full.worksheets.length,3);
 assert.notEqual(full.worksheets[1].name,full.worksheets[2].name);
 const extract=await roundtrip(buildAgencyTimecardWorkbook(original,copy,first.membershipId));
 assert.equal(extract.worksheets.length,2);
 const [summary,sheet]=extract.worksheets;
 assert.equal(summary.getCell('B4').value,'Worker extract');
 assert.equal(sheet.getCell('D5').value.toISOString().slice(0,10),sunday);
 assert.equal(sheet.getCell('D6').value.toISOString().slice(0,10),monday);
 assert.equal(minutes(summary.getCell('F8').value),450);
 assert.equal(minutes(full.worksheets[0].getCell('F8').value),930);
 assert.throws(()=>snapshotExportRows(original,'other-member'));
 assert.match(timecardFileName(original,first.membershipId),/-worker-a10000000000\.xlsx$/);
 assert.equal(original.rows.length,2);
});
test('December live export lists every calendar date, with explicit absences and separate same-day shifts',async()=>{
 const labels={...copy,emptyDay:'No entries',preview:{status:'Preview',source:'Live',notice:'Live records',total:'Live total',recorded:'Recorded',absences:'Reported absence'}};
 const shift=snapshot.rows[0],member=shift.membershipId,worksiteId=snapshot.worksiteId;
 const report={...snapshot,source:'internal-live',status:'preview',dateFrom:'2026-12-01',dateTo:'2026-12-31',paidMinutes:930,
  rows:[{...shift,liveState:'recorded',workerLabel:{name:'Recording worker'},data:{...shift.data,localDate:'2026-12-02'}},
   {...shift,id:'shift-two',liveState:'recorded',workerLabel:{name:'Recording worker'},data:{...shift.data,localDate:'2026-12-02',startTime:'08:00',endTime:'16:00',grossMinutes:480,breakMinutes:0,paidMinutes:480}}],
  absences:[{membershipId:member,worksiteId,worksiteName:'Example',name:'Recording worker',ranges:[{from:'2026-12-04',to:'2026-12-04'}]},
   {membershipId:'absence-only',worksiteId,worksiteName:'Example',name:'Absence only',ranges:[{from:'2026-12-03',to:'2026-12-03'}]}],
  exportRoster:[{id:'empty-roster',name:'No records'}]};
 const workbook=await roundtrip(buildAgencyTimecardWorkbook(report,labels));
 const dateAt=(sheet,row)=>sheet.getCell('D'+row).value.toISOString().slice(0,10);
 const recording=workbook.getWorksheet('Recording worker');
 assert.deepEqual([5,6,7,8,9,36].map(row=>dateAt(recording,row)),
  ['2026-12-01','2026-12-02','2026-12-02','2026-12-03','2026-12-04','2026-12-31']);
 for(const column of ['F','G','H','I','J','K','M'])assert.equal(recording.getCell(column+'5').value,null);
 assert.equal(minutes(recording.getCell('F6').value),8*60);
 assert.equal(minutes(recording.getCell('F7').value),21*60);
 assert.equal(recording.getCell('L8').value,'No entries');
 assert.equal(recording.getCell('L9').value,'Reported absence');
 assert.equal(recording.getCell('F9').value,null);
 assert.equal(minutes(recording.getCell('J37').value),930);
 const roster=workbook.getWorksheet('No records');
 assert.equal(dateAt(roster,5),'2026-12-01');
 assert.equal(dateAt(roster,35),'2026-12-31');
 assert.equal(roster.getCell('L5').value,'No entries');
 assert.equal(workbook.getWorksheet('Absence only').getCell('L7').value,'Reported absence');
 assert.ok(workbook.getWorksheet('Reported absence'));
 const extract=await roundtrip(buildAgencyTimecardWorkbook(report,labels,'absence-only'));
 assert.equal(extract.worksheets[0].getCell('C4').value,'Absence only');
 assert.equal(extract.getWorksheet('Recording worker'),undefined);
 assert.equal(extract.getWorksheet('No records'),undefined);
 assert.equal(extract.getWorksheet('Absence only').getCell('L7').value,'Reported absence');
});
test('received timesheet preliminary estimates round-trip to a private worksheet, isolated from other receipts and workers',async()=>{
 const source={...snapshot,source:'connected-factory',status:'received',factoryName:'Factory',agencyName:'Recipient'};
 const [a,b]=source.rows, supplied=new Map([[a.membershipId,{rate:'30,50',deduction:'15,75'}],[b.membershipId,{rate:'25',deduction:''}],['other-org-worker',{rate:'100',deduction:'0'}]]);
 const estimate=receiptWagePreview(source,supplied);
 assert.deepEqual(estimate.byWorker.get(a.membershipId),{paidMinutes:450,rateCents:3050,grossCents:22875,deductionCents:1575,netCents:21300});
 assert.equal(estimate.byWorker.get(b.membershipId).netCents,undefined);
 assert.equal(estimate.byWorker.size,2);
 const file=await roundtrip(buildAgencyTimecardWorkbook(source,copy,a.membershipId,undefined,undefined,estimate));
 const summary=file.worksheets[0];
 let amountRow;
 summary.eachRow(r=>{if(r.getCell(8).value===228.75)amountRow=r});
 assert.ok(amountRow,'gross must be on the first sheet');
 assert.equal(amountRow.getCell(9).value,213,'net must be in the same worker row on the first sheet');
 const sheet=file.getWorksheet('Preliminary pay');
 assert.equal(sheet.getCell('C4').value,30.50);
 assert.equal(sheet.getCell('E4').value,228.75);
 assert.equal(sheet.getCell('F4').value,213);
 assert.equal(sheet.rowCount,4,'another worker must not be included in the exported preview');
 assert.equal(buildAgencyTimecardWorkbook({...source},copy,undefined,undefined,undefined,estimate).getWorksheet('Preliminary pay'),undefined);
 assert.equal(buildAgencyTimecardWorkbook(source,copy).getWorksheet('Preliminary pay'),undefined);
 assert.equal(receiptWagePreview(snapshot,supplied),undefined);
 assert.equal(receiptWagePreview({...source,rows:[a,a]},supplied),undefined);
 assert.equal(receiptWageValues(1,{rate:'0.3',deduction:'0'}).grossCents,1);
 assert.equal(receiptWageValues(60,{rate:'30',deduction:'600'}).netCents,undefined);
});

test('receipt preview inputs are scoped to one delivery and never reused on revised hours',()=>{
 const source={...snapshot,organizationId:'agency',source:'connected-factory',status:'received'};
 const other={...source,rows:source.rows.toReversed()};
 const scope=receiptWageScope(source,'first');
 assert.equal(receiptWageScope(other,'first'),scope);
 assert.notEqual(receiptWageScope(source,'second'),scope);
 assert.notEqual(receiptWageScope({...source,organizationId:'other'},'first'),scope);
 assert.notEqual(receiptWageScope({...source,rows:[{...source.rows[0],revision:2},source.rows[1]]},'first'),scope);
});
