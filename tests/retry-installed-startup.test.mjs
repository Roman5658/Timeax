import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserStartupTiming,retryInstalledStartup} from '../src/hosted/retry-installed-startup.ts';

const timing={windows:[30,30,30],backoff:[1,1]};
test('temporary errors recover without a user action',async()=>{
 let reads=0;
 const result=await retryInstalledStartup(async()=>{
  if(++reads===1)return {state:'unavailable'};
  if(reads===2)throw new TypeError('network temporarily unavailable');
  return {state:'workspace',path:'/workspace/test'};
 },new AbortController().signal,timing);
 assert.equal(reads,3);
 assert.deepEqual(result,{state:'workspace',path:'/workspace/test'});
});

test('a slow first read is cancelled; the next read uses a fresh signal',async()=>{
 const signals=[];
 const result=await retryInstalledStartup(signal=>{
  signals.push(signal);
  if(signals.length===2)return Promise.resolve({state:'profile',path:'/account'});
  return new Promise(resolve=>signal.addEventListener('abort',()=>resolve({state:'unavailable'}),{once:true}));
 },new AbortController().signal,{windows:[5,30],backoff:[1]});
 assert.equal(signals.length,2);
 assert.equal(signals[0].aborted,true);
 assert.equal(signals[1].aborted,false);
 assert.equal(result.state,'profile');
});

test('a definitive anonymous result does not retry and does not open a cabinet',async()=>{
 let reads=0;
 assert.deepEqual(await retryInstalledStartup(async()=>{reads++;return {state:'landing'};},new AbortController().signal,timing),{state:'landing'});
 assert.equal(reads,1);
});

test('browser entry keeps the fast first check, then retries across a host wake-up within a bounded window',()=>{
 assert.equal(browserStartupTiming.windows[0],3500);
 assert.ok(browserStartupTiming.windows.length>1);
 assert.ok(browserStartupTiming.retryForMs>=30_000&&browserStartupTiming.retryForMs<=45_000);
});
test('persistent failure stops after the limit and cancellation stops all further reads',async()=>{
 let reads=0;
 const down=async()=>{reads++;return {state:'unavailable'};};
 assert.deepEqual(await retryInstalledStartup(down,new AbortController().signal,timing),{state:'unavailable'});
 assert.equal(reads,3);
 const controller=new AbortController();
 setTimeout(()=>controller.abort(),5);
 assert.deepEqual(await retryInstalledStartup(down,controller.signal,{windows:[30,30],backoff:[300]}),{state:'unavailable'});
 assert.equal(reads,4);
});
