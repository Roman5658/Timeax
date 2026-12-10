import assert from 'node:assert/strict';
import test from 'node:test';
import {buildFactoryStaffMonthlyReport} from '../src/hosted/factory-staff-monthly-report.ts';
import {snapshotExportRows} from '../src/hosted/timecard-document.ts';

const id=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),foreign=id(2),foreman=id(3),admin=id(4),site=id(5),otherSite=id(6),foreignSite=id(7);
const agency=id(8),anotherAgency=id(9),worker=id(10),formerWorker=id(11),otherWorker=id(12);
const archivedLabel={name:'Historical label',reference:'2',revision:1,source:'archive'};
const row=(shift,membershipId=worker,localDate='2028-02-02',revision=1)=>({id:id(shift),membershipId,revision,
 data:{localDate,startTime:'06:00',endTime:'14:00',grossMinutes:480,breakMinutes:30,paidMinutes:450}});
const archive=(n,rows,changes={})=>{
 const {worksiteId=site,agencyId=agency,snapshot, ...rest}=changes;
 const dateFrom='2028-02-01',dateTo='2028-02-29';
 return {id:id(n),worksiteId,agencyId,dateFrom,dateTo,...rest,snapshot:{source:'connected-factory',status:'received',
  factoryId:org,organizationId:agencyId,worksiteId,worksiteName:'Historic name',dateFrom,dateTo,rows,...snapshot}};
};
const live=(r,changes={})=>({id:r.id,membership_id:r.membershipId,worksite_id:site,agency_id:agency,revision:r.revision,
 state:'needs-review',source:'self',sent:false,data:r.data,...changes});
const context=(overrides={})=>({role:'team_leader',membershipId:foreman,organizationId:org,sites:[
 {id:site,name:'First line',factoryId:org},{id:otherSite,name:'Second line',factoryId:org},{id:foreignSite,name:'Foreign line',factoryId:foreign}],
 agencies:[{id:agency,worksiteId:site},{id:anotherAgency,worksiteId:otherSite}],assignments:[],workers:[],placements:[],archive:[],shifts:[],...overrides});
const options=(overrides={})=>({role:'team_leader',membershipId:foreman,organizationId:org,month:'2028-02',title:'Factory timesheets',
 resolveWorkerName:member=>member===worker?' Worker One ':undefined,...overrides});

test('foreman merges own receipt and live rows, retaining historical workers and exact review/provisional markers',()=>{
 const history={...row(50,formerWorker),workerLabel:archivedLabel};
 const active=row(51),ready=row(52),sent=row(53),estimated=row(54);
 const c=context({archive:[archive(100,[history]),archive(101,[history])],shifts:[
  live(history,{sent:true}),live(active),live(ready,{state:'ready'}),live(sent,{sent:true}),live(estimated,{tentative:true,state:'ready'})]});
 const report=buildFactoryStaffMonthlyReport(c,options());
 assert.deepEqual(report.rows.map(r=>[r.id,r.factoryReview]),[[history.id,'checked'],[active.id,'pending'],[ready.id,'checked-unsent'],[sent.id,'checked']]);
 assert.equal(report.rows[0].workerLabel,archivedLabel);
 assert.equal(report.rows[0].worksiteName,'Historic name');
 assert.equal(report.rows[1].workerLabel.name,'Worker One');
 assert.deepEqual(report.provisionalRows.map(r=>[r.id,r.factoryReview]),[[estimated.id,'pending']]);
 assert.equal(report.checkedCount,3);
 assert.equal(report.paidMinutes,1800);
 assert.equal(report.grossMinutes,1920);
 assert.equal(report.dateTo,'2028-02-29');
 assert.deepEqual(snapshotExportRows(report).rows.map(r=>r.id),report.rows.map(r=>r.id));
 c.shifts.push(live({...history,revision:2}));
 assert.equal(buildFactoryStaffMonthlyReport(c,options()).rows[0].factoryReview,'pending');
});

test('a saved foreman correction still waits for the worker rather than the foreman',()=>{
 const corrected=live(row(59,worker,'2028-02-02',2),{state:'needs-confirmation'});
 const report=buildFactoryStaffMonthlyReport(context({shifts:[corrected]}),options());
 assert.equal(report.rows[0].factoryReview,'worker-correction');
 assert.equal(report.checkedCount,0);
 assert.equal(buildFactoryStaffMonthlyReport(context({shifts:[{...corrected,state:'ready',revision:3}]}),options()).rows[0].factoryReview,'checked-unsent');
});
test('foreman cannot mix sessions, organization role, mismatched snapshots, or leave exact site/agency scope',()=>{
 const c=context({archive:[
  archive(110,[row(61,otherWorker)],{agencyId:anotherAgency}),
  archive(111,[row(62,otherWorker)],{snapshot:{factoryId:foreign}}),
  archive(112,[row(63,otherWorker)],{snapshot:{organizationId:foreign}}),
  archive(113,[row(64,otherWorker)],{snapshot:{worksiteId:otherSite}}),
  archive(114,[row(65)],{snapshot:{dateTo:'2028-02-25'}})
 ],shifts:[live(row(60)),live(row(66,otherWorker),{agency_id:anotherAgency}),live(row(67,otherWorker),{worksite_id:foreignSite}),
  live(row(68,otherWorker),{worksite_id:otherSite,agency_id:anotherAgency}),live(row(69,otherWorker,'2028-03-01'))]});
 const resolved=[];
 const report=buildFactoryStaffMonthlyReport(c,options({siteId:site,resolveWorkerName:id=>{resolved.push(id)}}));
 assert.deepEqual(report.rows.map(r=>r.id),[id(60)]);
 assert.deepEqual(resolved,[worker]);
 assert.equal(report.worksiteId,site);
 assert.equal(buildFactoryStaffMonthlyReport(c,options({workerMembershipId:formerWorker})),undefined);
 assert.equal(buildFactoryStaffMonthlyReport(c,options({siteId:foreignSite})),undefined);
 assert.equal(buildFactoryStaffMonthlyReport(c,options({membershipId:admin})),undefined);
 assert.equal(buildFactoryStaffMonthlyReport(c,options({organizationId:foreign})),undefined);
 assert.equal(buildFactoryStaffMonthlyReport(c,options({role:'factory_admin'})),undefined);
 assert.equal(buildFactoryStaffMonthlyReport(c,options({month:'2028-13'})),undefined);
});

test('a foreman retains their explicitly scoped receipt after all workers have left the current roster',()=>{
 const history=archive(125,[row(78,formerWorker)],{agencyId:anotherAgency,leaderMembershipId:foreman});
 const sibling=archive(126,[row(79,formerWorker)],{agencyId:anotherAgency,leaderMembershipId:admin});
 const foreignOwned=archive(127,[row(80)],{worksiteId:foreignSite,leaderMembershipId:foreman});
 const report=buildFactoryStaffMonthlyReport(context({agencies:[],archive:[history,sibling,foreignOwned]}),options());
 assert.deepEqual(report.rows.map(r=>r.id),[id(78)]);
 assert.equal(report.rows[0].factoryReview,'checked');
});

test('monthly preview, worker set, agency and date window share one data projection for table or Excel',()=>{
 const rows=[live(row(84,worker,'2028-02-02')),live(row(85,formerWorker,'2028-02-02')),live(row(86,otherWorker,'2028-02-03')),
  live(row(87,worker,'2028-02-05')),live(row(88,worker,'2028-02-02'),{agency_id:anotherAgency})];
 const c=context({agencies:[{id:agency,worksiteId:site},{id:anotherAgency,worksiteId:site}],shifts:rows});
 const filtered=buildFactoryStaffMonthlyReport(c,options({agencyId:agency,workerMembershipIds:[worker,otherWorker],range:{from:'2028-02-02',to:'2028-02-03'}}));
 assert.deepEqual(filtered.rows.map(x=>x.id),[id(84),id(86)]);
 assert.deepEqual(snapshotExportRows(filtered).rows.map(x=>x.id),[id(84),id(86)]);
 assert.equal(buildFactoryStaffMonthlyReport(c,options({workerMembershipIds:[]})),undefined);
});

test('authorized factory owner uses its factory-scoped response with no agency directory; a provisional-only worker cannot export',()=>{
 const c=context({role:'factory_admin',membershipId:admin,factoryAdminRead:true,agencies:[],
  archive:[archive(120,[row(70,formerWorker)],{agencyId:anotherAgency}),archive(121,[row(71)],{worksiteId:foreignSite})],
  shifts:[live(row(72),{tentative:true}),live(row(73),{worksite_id:foreignSite})]});
 const config=options({role:'factory_admin',membershipId:admin});
 const report=buildFactoryStaffMonthlyReport(c,config);
 assert.deepEqual(report.rows.map(r=>r.id),[id(70)]);
 assert.deepEqual(report.provisionalRows.map(r=>r.id),[id(72)]);
 const workerOnly=buildFactoryStaffMonthlyReport(c,{...config,workerMembershipId:worker});
 assert.equal(workerOnly.paidMinutes,0);
 assert.equal(workerOnly.grossMinutes,0);
 assert.equal(workerOnly.checkedCount,0);
 assert.throws(()=>snapshotExportRows(workerOnly),/No finished shifts to export/);
 assert.equal(buildFactoryStaffMonthlyReport({...c,factoryAdminRead:false},config),undefined);
});

test('observed and NFC hours remain one provisional row until a source is chosen',()=>{
 const original=row(90,worker,'2028-02-02',4);
 const nfc={...original.data,startTime:'05:00',grossMinutes:540,paidMinutes:510};
 const observed={...original.data};
 const staged=live(original,{state:'ready',data:{...nfc,nfcForemanProposal:{data:observed,nfc}}});
 const report=buildFactoryStaffMonthlyReport(context({shifts:[staged]}),options());
 assert.deepEqual(report.rows,[]);
 assert.deepEqual(report.provisionalRows.map(r=>r.id),[original.id]);
 assert.equal(report.paidMinutes,0);
 const chosen=buildFactoryStaffMonthlyReport(context({shifts:[{...staged,revision:5,data:{...observed,nfcPresence:'confirmed'}}]}),options());
 assert.deepEqual(chosen.rows.map(r=>[r.id,r.revision,r.data.startTime,r.data.endTime]),[[original.id,5,'06:00','14:00']]);
 assert.equal(chosen.paidMinutes,450);
});
