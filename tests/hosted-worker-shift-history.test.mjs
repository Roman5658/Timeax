import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {workerHistoryDays,workerHistoryMonth} from '../src/hosted/worker-shift-history.ts';
import {calendarDayRecords,workerCalendarRecords,workerCalendarTotals} from '../src/hosted/worker-calendar-data.ts';

const shift=(id,source,day,startTime,status)=>({id,source,status,data:{localDate:day,startTime}});

test('shift history contains recorded manual, connected and pending shifts, newest day first',()=>{
 const rows=[
  shift('manual','internal','2026-11-11','14:00','recorded'),
  shift('needs-review','factory','2026-11-11','06:00','needs-review'),
  shift('card','factory','2026-11-21','06:00','ready'),
  shift('worker-confirm','factory','2026-11-21','14:00','needs-confirmation'),
  shift('old','internal','2026-10-31','13:00','archived'),
 ];
 const records={
  shifts:rows,
  absences:[{id:'range',from:'2026-11-29',to:'2026-12-02'}],
  plans:[{id:'plan-only',day:'2026-11-20',start:'08:00'},{id:'both',day:'2026-11-11',start:'08:00'}],
 };
 const result=workerHistoryDays('2026-11',records);
 assert.deepEqual(result.map(r=>r.day),['2026-11-21','2026-11-11']);
 assert.deepEqual(result[0].shifts.map(s=>[s.id,s.status]),[['card','ready'],['worker-confirm','needs-confirmation']]);
 assert.deepEqual(result[1].shifts.map(s=>[s.id,s.status]),[['needs-review','needs-review'],['manual','recorded']]);
 for(const day of result)assert.deepEqual(Object.keys(day).sort(),['day','shifts']);
 assert.deepEqual(workerHistoryDays('2026-12',records),[]);
 assert.deepEqual(calendarDayRecords('2026-11-20',records).plans.map(v=>v.id),['plan-only'],'home calendar keeps scheduled context');
 assert.equal(calendarDayRecords('2026-11-30',records).absences[0].id,'range');
 assert.equal(rows[0].id,'manual','history sorting does not mutate input');
});

test('invalid period or dates do not create rows and standalone schedule plans stay on the schedule route',async()=>{
 assert.equal(workerHistoryMonth('2026-13'),false);
 assert.equal(workerHistoryMonth('2026-1'),false);
 assert.deepEqual(workerHistoryDays('2026-01',{shifts:[]}),[]);
 assert.deepEqual(workerHistoryDays('2026-02',{shifts:[shift('invalid','internal','2026-02-31','12:00','recorded')]}),[]);
 const workload=await readFile(new URL('../src/hosted/TeamWorkflow.tsx',import.meta.url),'utf8');
 assert.match(workload,/workerSchedule&&<WorkerSchedule/);
});

test('worker review uses exact server eligibility for manual or card shifts and explains unavailable ones',()=>{
 const organizationId='agency',membershipId='own',site='factory';
 const base={worksite_id:site,membership_id:membershipId,agency_id:organizationId,source:'self',revision:1,state:'ready',sent:false,workerCanRequestReview:true,
  data:{localDate:'2026-12-10',startTime:'06:00',endTime:'14:00',paidMinutes:480}};
 const factory={role:'worker',organizationId,membershipId,sites:[{id:site,name:'Factory'}],assignments:[{worksiteId:site,membershipId,agencyId:organizationId}],shifts:[
   {...base,id:'manual'},{...base,id:'card',data:{...base.data,nfcTaps:{}}},
   {...base,id:'requested',state:'needs-review',reviewRequest:'Check end time'},
   {...base,id:'future',state:'needs-review',tentative:true},
   {...base,id:'sent',sent:true},{...base,id:'foreign',membership_id:'foreign'},
 ]};
 const result=workerCalendarRecords({organizationId,membershipId,factory});
 assert.deepEqual(result.shifts.map(s=>[s.id,s.canRequestReview===true,s.reviewUnavailable]),[
  ['manual',true,undefined],['card',true,undefined],['requested',false,'requested'],['future',false,'unfinished'],['sent',false,'closed']]);
 assert.equal(workerCalendarTotals(result.shifts).confirmed,1440);
 assert.equal(workerCalendarTotals(result.shifts).estimated,480);
});
