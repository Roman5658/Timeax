import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarDayRecords,indexCalendarMonth} from '../src/hosted/worker-calendar-data.ts';
const shift=(day,start)=>({id:day+start,data:{localDate:day,startTime:start}});
const plan=(day,start)=>({id:day+start,day,start,end:'22:00'});
test('month index preserves exact day details, duplicates, leap days, overlapping absences and ordering',()=>{
 const records={shifts:[shift('2024-02-29','16:00'),shift('2024-02-29','06:00'),shift('2024-02-29','06:00'),shift('2024-01-31','22:00'),shift('2024-03-01','06:00')],plans:[plan('2024-02-01','12:00'),plan('2024-02-01','08:00'),plan('2024-03-01','06:00')],absences:[{id:'one',from:'2023-12-01',to:'2024-02-02'},{id:'two',from:'2024-02-29',to:'2024-03-05'},{id:'three',from:'2024-01-01',to:'2024-01-31'}]};
 const index=indexCalendarMonth('2024-02',records);
 assert.equal(index.size,29);
 for(const [day,value] of index)assert.deepEqual(value,calendarDayRecords(day,records));
 assert.ok(!index.has('2024-01-31'));assert.ok(!index.has('2024-03-01'));
});
