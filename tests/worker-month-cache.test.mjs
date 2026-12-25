import test from 'node:test';
import assert from 'node:assert/strict';
import {monthCacheKey,validMonthSnapshot} from '../src/hosted/worker-month-cache.ts';
const id=n=>'73000000-0000-4000-8000-'+String(n).padStart(12,'0');
const epoch=id(1),org=id(2),member=id(3),month='2026-12',key=monthCacheKey(epoch,org,member,month,'111'),now=Date.now();
const value={key,epoch,month,savedAt:now,recorded:6000,shifts:13,pending:0,disputes:0,days:{'2026-12-01':{work:1,planned:false,absence:false,times:[{start:'06:00',end:'14:00'}]}}};
test('display snapshot requires exact epoch, organization, member, month and enabled sources',()=>{
 assert.ok(validMonthSnapshot(value,key,epoch,month,now));
 for(const k of [monthCacheKey(id(4),org,member,month,'111'),monthCacheKey(epoch,id(4),member,month,'111'),monthCacheKey(epoch,org,id(4),month,'111'),monthCacheKey(epoch,org,member,'2026-11','111'),monthCacheKey(epoch,org,member,month,'110')])
  assert.equal(validMonthSnapshot(value,k,epoch,month,now),false);
 assert.equal(monthCacheKey(undefined,org,member,month,'111'),undefined);
});
test('expired, future, malformed, oversized and out-of-month snapshots fail closed',()=>{
 for(const bad of [{...value,savedAt:now-86400001},{...value,savedAt:now+1},{...value,recorded:-1},{...value,shifts:1001},{...value,days:{'2026-12-32':value.days['2026-12-01']}},{...value,days:{'2026-11-01':value.days['2026-12-01']}},{...value,days:{'2026-12-01':{work:1,planned:false,absence:false,times:[{start:'25:00',end:'14:00'}]}}}])
  assert.equal(validMonthSnapshot(bad,key,epoch,month,now),false);
});
