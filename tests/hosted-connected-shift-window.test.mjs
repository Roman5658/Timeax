import assert from 'node:assert/strict';
import {test} from 'node:test';
import {connectedTimeFloor,connectedShiftDefaults,connectedShiftIssue,connectedShiftHasFutureEnd} from '../src/hosted/connected-shift-window.ts';
import {personalPayCents} from '../src/hosted/personal-hourly-rate.ts';
import {leaderScheduleDays,leaderScheduleWeekdays} from '../src/hosted/leader-schedule.ts';
import {approvedCalendarShifts,workerCalendarRecords,workerCalendarTotals} from '../src/hosted/worker-calendar-data.ts';

const floor='2026-12-09T16:31:53.035Z',day='2026-12-09',now=Date.parse('2026-12-09T17:10:04Z');
test('connected shift entry starts with the first allowed local minute after a new assignment',()=>{
 assert.deepEqual(connectedTimeFloor(floor),{day,minute:'17:32'});
 const assigned={validFrom:floor};
 assert.deepEqual(connectedShiftDefaults(day,'06:00','14:00',assigned,now),{localDate:day,startTime:'17:32',endTime:'18:10'});
 assert.equal(connectedShiftIssue({localDate:day,startTime:'17:31',endTime:'18:08'},assigned,now),'outside-assignment-period');
 assert.equal(connectedShiftIssue({localDate:day,startTime:'17:32',endTime:'18:08'},assigned,now),'');
 assert.equal(connectedShiftIssue({localDate:day,startTime:'17:32',endTime:'18:11'},assigned,now),'future-connected');
 assert.deepEqual(connectedShiftDefaults('2026-12-08','06:00','14:00',assigned,now),{localDate:'2026-12-08',startTime:'06:00',endTime:'14:00'});
});
test('worker can record a running shift; actual hours and foreman attendance still require its end',()=>{
 const assigned={validFrom:floor},at=Date.parse('2026-12-09T17:30:00Z');
 const running={localDate:day,startTime:'18:00',endTime:'22:00'};
 assert.equal(connectedShiftIssue(running,assigned,at,'worker'),'');
 assert.equal(connectedShiftHasFutureEnd(running,at),true);
 assert.equal(connectedShiftIssue(running,assigned,at,'completed'),'future-connected');
 assert.equal(connectedShiftIssue({...running,startTime:'19:00'},assigned,at,'worker'),'');
 assert.equal(connectedShiftHasFutureEnd({...running,startTime:'19:00'},at),true);
 assert.equal(connectedShiftIssue({...running,startTime:'19:00'},assigned,at),'future-connected');
 assert.equal(connectedShiftIssue({...running,localDate:'2026-12-10'},assigned,at,'worker'),'');
 assert.equal(connectedShiftIssue({...running,localDate:'2026-12-11'},assigned,at,'worker'),'future-connected');
 assert.equal(connectedShiftIssue({...running,startTime:'05:00'},assigned,at,'worker'),'outside-assignment-period');
 assert.equal(connectedShiftIssue({...running,endTime:'06:00'},{...assigned,validUntil:'2026-12-09T20:00:00Z'},at,'worker'),'outside-assignment-period');
 assert.equal(connectedShiftHasFutureEnd(running,Date.parse('2026-12-09T21:00:00Z')),false);
});
test('worker sees their recorded hours and estimate without changing confirmed hours',()=>{
 const data={localDate:day,startTime:'18:00',endTime:'22:00',paidMinutes:240};
 const base={organizationId:'agency',membershipId:'me'};
 const s={id:'planned',worksite_id:'site',agency_id:'agency',membership_id:'me',revision:1,source:'self',state:'needs-review',sent:false,tentative:true,workerCanCorrect:true,workerCanCancel:true,data};
 const all=workerCalendarRecords({...base,factory:{...base,role:'worker',sites:[{id:'site',name:'Factory'}],
  assignments:[{worksiteId:'site',membershipId:'me',agencyId:'agency',validFrom:floor}],shifts:[
   s,{...s,id:'foreign',membership_id:'someone-else'},
   {...s,id:'attendance',source:'attendance',state:'needs-confirmation',tentative:false},
   {...s,id:'nfc',tentative:false,data:{...data,nfcTaps:{}}},
   {...s,id:'checked',state:'ready',tentative:false},
   {...s,id:'sent',sent:true,tentative:false},
   {...s,id:'unchecked',tentative:false}
  ]}});
 const row=id=>all.shifts.find(s=>s.id===id);
 assert(!row('foreign'));
 assert.equal(row('planned').provisional,true);
 assert.equal(row('planned').selfRecorded,true);
 assert.equal(row('unchecked').selfRecorded,true);
 assert.equal(row('nfc').selfRecorded,true);
 assert.equal(row('attendance').selfRecorded,undefined);
 assert.deepEqual(workerCalendarTotals(all.shifts),{recorded:1200,confirmed:480,estimated:240});
 assert.deepEqual(workerCalendarTotals([row('planned')]),{recorded:240,confirmed:0,estimated:240});
 assert.equal(personalPayCents({basis:'net',cents:3000},workerCalendarTotals([row('planned')]).recorded),12000);
 assert.equal(row('planned').editable,true);
 assert.equal(row('planned').validFrom,floor);
 assert.equal(row('planned').cancellable,true);
 for(const id of ['attendance','nfc','checked','sent'])assert.equal(row(id).cancellable,undefined);
 assert.equal(row('attendance').editable,undefined);
 assert.equal(row('nfc').editable,undefined);
 assert.deepEqual(workerCalendarTotals([row('nfc')]),{recorded:240,confirmed:0,estimated:0});
 assert.equal(row('checked').editable,undefined);
 assert.equal(row('sent').editable,undefined);
 assert.deepEqual(approvedCalendarShifts(all.shifts).map(s=>s.id),['checked','sent']);
});
test('schedule range only counts selected weekdays and rejects invalid range',()=>{
 assert.equal(leaderScheduleDays('2026-12-07','2026-12-13',[1,2,3,4,5]),5);
 assert.equal(leaderScheduleDays('2026-12-07','2026-12-13',leaderScheduleWeekdays),7);
 assert.equal(leaderScheduleDays('2026-12-01','2026-12-31',leaderScheduleWeekdays),31);
 assert.equal(leaderScheduleDays('2026-12-01','2027-01-01',leaderScheduleWeekdays),0);
 assert.equal(leaderScheduleDays('2026-02-30','2026-12-13',leaderScheduleWeekdays),0);
});
