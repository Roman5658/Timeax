import test from 'node:test';
import assert from 'node:assert/strict';
import {readWorkerHoursWithRecovery,TemporaryReadError} from '../src/hosted/retry-read.ts';
import {createCabinetHoursReader} from '../src/hosted/worker-factory-hours-read.ts';

const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};
function clocks(t){
 t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
 t.mock.method(performance,'now',()=>Date.now());
 t.mock.method(Math,'random',()=>0);
 return async ms=>{t.mock.timers.tick(ms);await flush()};
}
test('only the missing source is retried and it recovers after a 15-second failure',async t=>{
 const tick=clocks(t), ctl=new AbortController(), attempts=[];
 let internal=0, settled=false;
 const ready=readWorkerHoursWithRecovery(async()=>{internal++;return 'internal'},ctl.signal);
 const slow=readWorkerHoursWithRecovery(async()=>{attempts.push(Date.now());if(Date.now()<15000)throw new TemporaryReadError();return 'factory'},ctl.signal);
 void slow.then(()=>{settled=true});
 await flush();
 assert.deepEqual(attempts,[0]);
 assert.equal(await ready,'internal');
 for(const ms of [1000,4200,9800])await tick(ms);
 assert.equal(settled,false);
 assert.deepEqual(attempts,[0,1000,5200]);
 await tick(1200);
 assert.equal(await slow,'factory');
 assert.deepEqual(attempts,[0,1000,5200,16200]);
 assert.equal(internal,1);
});
test('a calendar retry shares an in-flight factory read with the bell',async t=>{
 const tick=clocks(t),calendar=new AbortController(),bell=new AbortController();
 let count=0, resolve;
 const shared=createCabinetHoursReader('org','member',async()=>{
  ++count;
  if(count===1)throw new TemporaryReadError();
  return await new Promise(r=>{resolve=r});
 },x=>x);
 const result=readWorkerHoursWithRecovery(s=>shared.read(s,'calendar'),calendar.signal);
 await flush();await tick(1000);
 const notice=shared.read(bell.signal,'bell');
 assert.equal(count,2);
 resolve({ok:true});
 assert.equal(await result,await notice);
 assert.equal(count,2);
});
test('cancellation stops scheduled retries and a denied response is never retried',async t=>{
 const tick=clocks(t),ctl=new AbortController();
 let count=0;
 const pending=readWorkerHoursWithRecovery(async()=>{count++;throw new TypeError('network')},ctl.signal);
 const rejected=assert.rejects(pending,{name:'AbortError'});
 await flush();ctl.abort();await tick(30000);await rejected;
 assert.equal(count,1);
 let denied=0;
 await assert.rejects(readWorkerHoursWithRecovery(async()=>{denied++;throw new Error('denied')},new AbortController().signal),/denied/);
 assert.equal(denied,1);
});
test('fast outage gets four attempts at most, slow outage stays within the 30-second budget',async t=>{
 const tick=clocks(t),signal=new AbortController().signal;
 let fast=0;
 const f=assert.rejects(readWorkerHoursWithRecovery(async()=>{fast++;throw new TemporaryReadError()},signal),TemporaryReadError);
 await flush();for(const n of [1000,4200,11000])await tick(n);
 await f;assert.equal(fast,4);
 let slow=0;const start=Date.now();
 const s=assert.rejects(readWorkerHoursWithRecovery(a=>new Promise((_,no)=>{slow++;a.addEventListener('abort',()=>no(a.reason),{once:true})}),signal),TemporaryReadError);
 for(const n of [8500,1000,8500,4200,7800])await tick(n);
 await s;assert.equal(slow,3);assert.equal(Date.now()-start,30000);
});
test('a fast failed first bell read has a one-time handoff, not a second immediate request',async t=>{
 const tick=clocks(t);
 let count=0;
 const shared=createCabinetHoursReader('org','member',async()=>{
  if(++count===1)throw new TemporaryReadError();
  return {ok:true};
 },x=>x,()=>Date.now(),true);
 const signal=new AbortController().signal;
 await assert.rejects(shared.read(signal,'bell'),TemporaryReadError);
 await tick(200);
 const z=readWorkerHoursWithRecovery(s=>shared.read(s,'calendar'),signal);
 await flush();
 assert.equal(count,1);
 await tick(1000);
 assert.deepEqual(await z,{ok:true});
 assert.equal(count,2);
});
