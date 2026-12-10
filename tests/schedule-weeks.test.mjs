import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {groupScheduleWeeks,scheduleBatchId,scheduleDayPlus,scheduleWeekIndex,warsawScheduleDay,warsawScheduleWeek} from '../src/hosted/schedule-weeks.ts';
import {workerScheduleRows} from '../src/hosted/worker-schedule.ts';
import {parseFactorySchedule} from '../src/hosted/factory-organization.ts';

const batchA='d20bbd84-e695-49a0-bfa0-e0b294156a0a';
const batchB='d20bbd84-e695-49a0-bfa0-e0b294156a0b';
const row=(id,localDate,planBatchId,startTime='06:00')=>({id,localDate,planBatchId,startTime});

test('weeks use Warsaw Monday–Sunday across DST and calendar years',()=>{
 assert.equal(warsawScheduleDay(Date.parse('2026-03-29T22:30:00Z')),'2026-03-30');
 assert.deepEqual(warsawScheduleWeek('2026-03-29'),{from:'2026-03-23',to:'2026-03-29'});
 assert.deepEqual(warsawScheduleWeek('2026-03-30'),{from:'2026-03-30',to:'2026-04-05'});
 assert.deepEqual(warsawScheduleWeek('2027-01-03'),{from:'2026-12-28',to:'2027-01-03'});
 assert.equal(scheduleDayPlus('2026-03-29',7),'2026-04-05');
 assert.equal(warsawScheduleWeek('2026-02-31'),undefined);
});

test('the same batch is grouped, separate saves in one week are not merged, and a batch spanning weeks is visible per week',()=>{
 const rows=[
  row('thu-b','2026-12-10',batchB),row('tue-old-one','2026-12-08'),row('fri-a','2026-12-11',batchA),
  row('tue-old-two','2026-12-08'),row('mon-next-a','2026-12-14',batchA),row('wed-a','2026-12-09',batchA.toUpperCase()),
  {...row('sun-old','2026-12-06'),membershipId:'one'},{...row('sun-old','2026-12-06'),membershipId:'two'},
  row('bad','2026-12-99',batchA),row('invalid-batch','2026-12-10','not an id'),
 ];
 const weeks=groupScheduleWeeks(rows);
 assert.deepEqual(weeks.map(w=>[w.from,w.to]),[['2026-11-30','2026-12-06'],['2026-12-07','2026-12-13'],['2026-12-14','2026-12-20']]);
 assert.equal(weeks[0].programs.length,1,'same single save with multiple factory recipients stays together');
 assert.equal(weeks[0].programs[0].rows.length,2);
 assert.deepEqual(weeks[1].programs.map(p=>[p.batch,p.rows.map(r=>r.id)]),[
  [false,['tue-old-one']],[false,['tue-old-two']],[true,['wed-a','fri-a']],[false,['invalid-batch']],[true,['thu-b']],
 ]);
 assert.deepEqual(weeks[2].programs[0].rows.map(r=>r.id),['mon-next-a']);
 assert.equal(scheduleBatchId(batchA.toUpperCase()),batchA);
});

test('week index defaults to the current or next populated week and can visit older/newer weeks',()=>{
 const weeks=groupScheduleWeeks([row('a','2026-12-07'),row('b','2026-12-14'),row('c','2026-12-28')]);
 assert.equal(scheduleWeekIndex(weeks,'2026-12-11'),0);
 assert.equal(scheduleWeekIndex(weeks,'2026-12-24'),2);
 assert.equal(scheduleWeekIndex(weeks,'2027-01-05'),2);
 assert.equal(scheduleWeekIndex(weeks,'2026-12-11','2026-12-14'),1);
 assert.equal(scheduleWeekIndex(weeks,'2026-12-11','obsolete'),0);
 assert.equal(scheduleWeekIndex([],'2026-12-11'),0);
});

test('worker schedule keeps visible batch/site metadata, and factory parses optional batch without forcing legacy rows to invent IDs',()=>{
 const scoped={organizationId:batchA,membershipId:batchB,worksiteId:batchA};
 const received={id:batchB,kind:'schedule',state:'active',outgoing:false,siteId:batchA,payload:{localDate:'2026-12-10',startTime:'06:00',endTime:'14:00',planBatchId:batchB}};
 const [visible]=workerScheduleRows([received]);
 assert.deepEqual([visible.siteId,visible.planBatchId,visible.start,visible.end],[batchA,batchB,'06:00','14:00']);
 assert.equal(workerScheduleRows([{...received,outgoing:true}]).length,0);
 const factory={...row(batchA,'2026-12-10',batchB),membershipId:batchA,endTime:'14:00',state:'active'};
 const plans=[factory,{...factory,id:batchB,planBatchId:null}];
 assert.deepEqual(parseFactorySchedule({...scoped,plans},scoped,'2026-12-07','2026-12-13').rows,plans);
 assert.throws(()=>parseFactorySchedule({...scoped,plans:[{...factory,planBatchId:'not-an-id'}]},scoped,'2026-12-07','2026-12-13'));
});

test('all hosted role-specific saved plan lists use the shared week pager',async()=>{
 const source=async name=>readFile(new URL('../src/hosted/'+name,import.meta.url),'utf8');
 const [agency,form,team,factory]=await Promise.all(['AgencySchedule.tsx','AgencyScheduleForm.tsx','TeamWorkflow.tsx','FactoryOrganizationPanel.tsx'].map(source));
 assert.match(agency,/<ScheduleWeekPager key=\{site\}/);
 assert.match(form,/<ScheduleWeekPager rows=\{saved\}/);
 assert.match(team,/<ScheduleWeekPager rows=\{scheduleEntries\(visibleEntries\)\}/);
 assert.match(team,/<ScheduleWeekPager rows=\{rows\}/);
 assert.match(factory,/<ScheduleWeekPager key=\{period\+/);
 assert.match(factory,/movePeriod\(-1\)/);
});
