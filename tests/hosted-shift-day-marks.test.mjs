import assert from 'node:assert/strict';
import test from 'node:test';
import {shiftDayCopy,shiftDayMarks} from '../src/hosted/shift-day-marks.ts';
const make=(id,startTime,endTime,person='one',localDate='2026-12-09',site='A')=>({id,person,site,data:{localDate,startTime,endTime}});
const marks=rows=>shiftDayMarks(rows,x=>x.person);
test('sequential shifts at separate worksites are both retained and numbered',()=>{
 const rows=Object.freeze([make('late','14:00','18:00','one',undefined,'B'),make('early','06:00','14:00')]);
 const result=marks(rows);
 assert.deepEqual(result.get('early'),{index:1,total:2,kind:'check'});
 assert.deepEqual(result.get('late'),{index:2,total:2,kind:'check'});
 assert.equal(rows[0].id,'late');
});
test('identical times and partial overlaps are warnings, scoped to worker and recorded date',()=>{
 const result=marks([make('a','06:00','14:00'),make('b','06:00','14:00','one',undefined,'B'),make('c','13:30','16:00'),make('d','16:00','20:00'),
  make('other','06:00','14:00','two'),make('tomorrow','06:00','14:00','one','2026-12-10')]);
 assert.deepEqual([...result.values()].map(m=>m.kind),['duplicate','duplicate','overlap','check']);
 assert.equal(result.has('other'),false);
 assert.equal(result.has('tomorrow'),false);
});
test('overnight and exact timestamps preserve real overlap and distinct DST occurrences',()=>{
 assert.equal(marks([make('a','22:00','04:00'),make('b','23:00','01:00')]).get('a').kind,'overlap');
 const a=make('a','02:00','02:30'),b=make('b','02:00','02:30');
 Object.assign(a.data,{startAt:'2026-10-25T00:00:00Z',endAt:'2026-10-25T00:30:00Z'});
 Object.assign(b.data,{startAt:'2026-10-25T01:00:00Z',endAt:'2026-10-25T01:30:00Z'});
 assert.equal(marks([a,b]).get('a').kind,'check');
});
test('worker keys keep internal and factory items separate, and each locale has explicit text',()=>{
 const rows=[{...make('x','06:00','14:00'),source:'internal'},{...make('x','15:00','17:00'),source:'factory'}];
 assert.equal(shiftDayMarks(rows,()=>'',r=>r.source+'-'+r.id).size,2);
 for(const language of ['pl','en','ru','uk'])assert.equal(new Set(Object.values(shiftDayCopy(language))).size,4);
});
