import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {readWithRetry} from '../src/hosted/retry-read.ts';

const dependency = new URL('../src/hosted/retry-read.ts',import.meta.url).href;
const sender = new URL('../src/hosted/timesheet-sender.ts',import.meta.url).href;
const stub = 'data:text/javascript,export const workerLabelText=()=>%22%22,isWorkerLocal=()=>true;';
const paths=[['timecards','timecardCall'],['factory-timecards','factoryHoursCall']];
for(const [file,exportName] of paths){
 const source=await readFile(new URL('../src/hosted/'+file+'.ts',import.meta.url),'utf8');
 const code=source.replace("'./retry-read.ts'","'"+dependency+"'")
  .replace("'./timesheet-sender.ts'","'"+sender+"'")
  .replace(/from '\.\/(?:member-label|worker-enrollment)\.ts'/g,"from '"+stub+"'");
 const js=stripTypeScriptTypes(code);
 const call=(await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64')))[exportName];
 test(file+' context retries temporary responses, but never access errors or writes',async t=>{
  t.mock.method(globalThis,'fetch',async()=>{throw new Error('unexpected request')});
  Object.defineProperty(globalThis,'location',{configurable:true,value:{protocol:'https:'}});
  for(const initial of [()=>new Response('starting',{status:503}),()=>new Response('<html>starting</html>',{headers:{'Content-Type':'text/html'}})]){
   let calls=0;
   fetch.mock.mockImplementation(async(_url,{method,signal})=>{
    assert.equal(method,'GET');assert.ok(signal);
    return ++calls===1?initial():Response.json({paidMinutes:720});
   });
   assert.deepEqual(await readWithRetry(signal=>call('agency','context',undefined,signal),new AbortController().signal),{paidMinutes:720});
   assert.equal(calls,2);
  }
  for(const status of [401,403]){
   let calls=0;
   fetch.mock.mockImplementation(async()=>{calls++;return Response.json({},{status})});
   await assert.rejects(readWithRetry(signal=>call('agency','context',undefined,signal),new AbortController().signal),status===401?/login/:/denied/);
   assert.equal(calls,1);
  }
  let calls=0;
  fetch.mock.mockImplementation(async(_url,{method})=>{assert.equal(method,'POST');calls++;return new Response('starting',{status:503})});
  await assert.rejects(call('agency','create',{}),/uncertain/);
  assert.equal(calls,1);
 });
}