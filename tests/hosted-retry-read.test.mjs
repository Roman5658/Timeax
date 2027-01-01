import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {autoRetryDelay,readWithRetry,retryableReadError,retryableStatus,TemporaryReadError} from '../src/hosted/retry-read.ts';

test('one transient read failure recovers automatically',async()=>{
 let calls=0;
 const value=await readWithRetry(async signal=>{
  assert.equal(signal.aborted,false);
  if(++calls===1)throw new TemporaryReadError();
  return 'loaded';
 },new AbortController().signal,1);
 assert.equal(value,'loaded');assert.equal(calls,2);
 assert.equal(retryableStatus(503),true);assert.equal(retryableStatus(401),false);
});
test('agency overview reads retry four times before asking for a manual retry',async()=>{
 let calls=0;
 const value=await readWithRetry(async()=>{
  if(++calls<5)throw new TemporaryReadError();
  return 'loaded';
 },new AbortController().signal,4);
 assert.equal(value,'loaded');assert.equal(calls,5);
 const overview=readFileSync(new URL('../src/hosted/AgencyOverview.tsx',import.meta.url),'utf8');
 assert.match(overview,/readWithRetry\(read,c\.signal,4\)/);
 assert.match(overview,/useAutoRetryWake|autoRetryDelay\(attempt\)/);
});
test('session and access denials are not retried',async()=>{
 let calls=0;
 await assert.rejects(readWithRetry(async()=>{calls++;throw Error('denied')},new AbortController().signal),/denied/);
 assert.equal(calls,1);
});
test('a page deadline ends an unanswered read without sending a second request',async()=>{
 let calls=0;
 await assert.rejects(readWithRetry(signal=>new Promise((_resolve,reject)=>{
  calls++;signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
 }),new AbortController().signal,0,15),TemporaryReadError);
 assert.equal(calls,1);
});
test('leaving the cabinet aborts the request and prevents a retry',async()=>{
 const controller=new AbortController();
 let calls=0;
 const promise=readWithRetry(signal=>new Promise((_resolve,reject)=>{
  calls++;signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
 }),controller.signal);
 controller.abort(Error('left'));
 await assert.rejects(promise,/left/);assert.equal(calls,1);
});
test('collapsed transient errors retry, denials do not',async()=>{
 assert.equal(retryableReadError(Error('unavailable')),true);
 assert.equal(retryableReadError(Error('uncertain')),true);
 assert.equal(retryableReadError(Error('denied')),false);
 assert.equal(retryableReadError(Error('login')),false);
 let calls=0;
 const value=await readWithRetry(async()=>{
  if(++calls<3)throw Error('unavailable');
  return 'loaded';
 },new AbortController().signal,4);
 assert.equal(value,'loaded');assert.equal(calls,3);
 assert.equal(autoRetryDelay(0),5000);
 assert.equal(autoRetryDelay(9),30000);
});
test('a final denial stops timer, focus and poll retries but keeps manual retry',()=>{
 const overview=readFileSync(new URL('../src/hosted/AgencyOverview.tsx',import.meta.url),'utf8');
 // Timer already excludes denied; focus/online wake must too.
 assert.match(overview,/const failed=state\.key===key&&state\.error===true&&!state\.denied/);
 assert.match(overview,/if\(deniedRef\.current\|\|busy\.current/);
 assert.match(overview,/deniedWords/);
 const team=readFileSync(new URL('../src/hosted/team-workflow.ts',import.meta.url),'utf8');
 assert.match(team,/finalRef\.current=error!=='unavailable'/);
 assert.match(team,/createCabinetPoll\(\(\)=>refresh\(\),\(\)=>!finalRef\.current/);
 const workers=readFileSync(new URL('../src/hosted/AgencyWorkersPanel.tsx',import.meta.url),'utf8');
 assert.match(workers,/hoursRead\?\.failed&&!hoursRead\.denied/);
});
