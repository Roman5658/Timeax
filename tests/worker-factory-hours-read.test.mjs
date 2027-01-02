import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createWorkerFactoryHoursReader,InvalidWorkerFactoryHours} from '../src/hosted/worker-factory-hours-read.ts';
import {TemporaryReadError} from '../src/hosted/retry-read.ts';

const org='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222';
const other='33333333-3333-4333-8333-333333333333';
const context=(extra={})=>({organizationId:org,membershipId:member,role:'worker',sites:[],workers:[],agencies:[],assignments:[],placements:[],shifts:[],archive:[],...extra});
const fresh=()=>new AbortController().signal;
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function transport(){
 const calls=[];
 return {calls,read:(org,signal)=>new Promise((resolve,reject)=>calls.push({org,signal,resolve,reject}))};
}

test('calendar and bell use one actual GET, started immediately; both finish on the same response',async t=>{
 const globals={
  location:Object.getOwnPropertyDescriptor(globalThis,'location'),
  fetch:Object.getOwnPropertyDescriptor(globalThis,'fetch'),
 };
 const calls=[];
 t.after(()=>{for(const [key,value] of Object.entries(globals)){
  if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];
 }});
 Object.defineProperty(globalThis,'location',{value:new URL('https://timeax.pl'),configurable:true});
 globalThis.fetch=(path,init)=>new Promise(resolve=>calls.push({path,init,resolve}));
 const reader=createWorkerFactoryHoursReader(org,member);
 const bell=reader.read(fresh(),'bell'),calendar=reader.read(fresh(),'calendar');
 await turn();
 assert.equal(calls.length,1);
 assert.equal(calls[0].path,'/api/factory-timecards/'+org+'/context');
 assert.equal(calls[0].init.method,'GET');
 assert.equal(calls[0].init.cache,'no-store');
 assert.equal(calls[0].init.credentials,'same-origin');
 calls[0].resolve(Response.json(context()));
 const [bellData,calendarData]=await Promise.all([bell,calendar]);
 assert.equal(bellData,calendarData);
 const after=reader.read(fresh(),'calendar');await turn();
 assert.equal(calls.length,2);
 calls[1].resolve(Response.json(context()));await after;
});

test('one late first-screen consumer can reuse the verified response for strictly less than a second',async()=>{
 for(const delta of [0,999,1000,1001]){
  let now=100;const t=transport(),reader=createWorkerFactoryHoursReader(org,member,t.read,()=>now);
  const a=reader.read(fresh(),'bell');await turn();t.calls[0].resolve(context());const first=await a;
  now+=delta;
  const b=reader.read(fresh(),'calendar');await turn();
  if(delta<1000){assert.equal(t.calls.length,1);assert.equal(await b,first);}
  else{assert.equal(t.calls.length,2);t.calls[1].resolve(context());assert.notEqual(await b,first);}
  const c=reader.read(fresh());await turn();assert.equal(t.calls.length,delta<1000?2:3);
  t.calls.at(-1).resolve(context());await c;
 }
});

test('each subscriber cancels independently; no subscribers cancels transport and a future read can proceed',async()=>{
 const t=transport(),reader=createWorkerFactoryHoursReader(org,member,t.read);
 const first=new AbortController(),last=new AbortController();
 const a=reader.read(first.signal),b=reader.read(last.signal);
 await turn();assert.equal(t.calls.length,1);
 first.abort();await assert.rejects(a,{name:'AbortError'});
 assert.equal(t.calls[0].signal.aborted,false);
 last.abort();await assert.rejects(b,{name:'AbortError'});
 assert.equal(t.calls[0].signal.aborted,true);
 const c=reader.read(fresh());await turn();assert.equal(t.calls.length,2);
 t.calls[0].resolve(context({oldRequest:true}));t.calls[1].resolve(context());assert.equal((await c).oldRequest,undefined);
});

test('a change event drops stale active reads, is handled once, and disables late startup handoff',async()=>{
 const t=transport(),reader=createWorkerFactoryHoursReader(org,member,t.read);
 const obsolete=reader.read(fresh(),'bell');const obsoleteResult=assert.rejects(obsolete,{name:'AbortError'});
 await turn();
 const changed=new Event('timeax-timecards-changed');
 reader.invalidate(changed);
 const bell=reader.read(fresh(),'bell');
 reader.invalidate(changed);
 const calendar=reader.read(fresh(),'calendar');
 await turn();assert.equal(t.calls.length,2);
 t.calls[0].resolve(context({oldRequest:true}));t.calls[1].resolve(context());
 await obsoleteResult;
 const [clean1,clean2]=await Promise.all([bell,calendar]);
 assert.equal(clean1,clean2);assert.equal(clean1.oldRequest,undefined);
});

test('explicit refresh/scope teardown discard a settled startup handoff',async()=>{
 for(const action of ['invalidate','clearStartupHandoff']){
  const t=transport(),reader=createWorkerFactoryHoursReader(org,member,t.read);
  const a=reader.read(fresh(),'bell');await turn();t.calls[0].resolve(context());await a;
  reader[action]();
  const b=reader.read(fresh(),'calendar');await turn();assert.equal(t.calls.length,2);
  t.calls[1].resolve(context());await b;
 }
});

test('different verified cabinet scopes and remounts cannot share results',async()=>{
 const t=transport();
 const reads=[
  createWorkerFactoryHoursReader(org,member,t.read),createWorkerFactoryHoursReader(org,other,t.read),
  createWorkerFactoryHoursReader(other,member,t.read),createWorkerFactoryHoursReader(org,member,t.read),
 ];
 const all=reads.map(reader=>reader.read(fresh()));await turn();assert.equal(t.calls.length,4);
 t.calls.forEach((request,i)=>request.resolve(context({organizationId:request.org,membershipId:reads[i].membershipId,index:i})));
 assert.deepEqual((await Promise.all(all)).map(v=>v.index),[0,1,2,3]);
});

test('bad response scope or structure never reaches either consumer; transport errors are unchanged',async()=>{
 for(const response of [context({organizationId:other}),context({membershipId:other}),context({role:'team_leader'}),context({shifts:null})]){
  const t=transport(),reader=createWorkerFactoryHoursReader(org,member,t.read);
  const a=assert.rejects(reader.read(fresh(),'calendar'),InvalidWorkerFactoryHours);
  const b=assert.rejects(reader.read(fresh(),'bell'),InvalidWorkerFactoryHours);
  await turn();t.calls[0].resolve(response);await Promise.all([a,b]);
  assert.equal(t.calls.length,1);
 }
 for(const error of [new TemporaryReadError(),new Error('login'),new Error('denied')]){
  const t=transport(),reader=createWorkerFactoryHoursReader(org,member,t.read);
  const a=assert.rejects(reader.read(fresh(),'calendar'),received=>received===error);
  const b=assert.rejects(reader.read(fresh(),'bell'),received=>received===error);
  await turn();t.calls[0].reject(error);await Promise.all([a,b]);assert.equal(t.calls.length,1);
  const after=reader.read(fresh(),'calendar');await turn();assert.equal(t.calls.length,2);
  t.calls[1].resolve(context());await after;
 }
});

test('month-scoped reads pass the month, never join another month, and reject a wrong scope',async()=>{
 const calls=[];
 const load=(org,signal,month)=>new Promise((resolve,reject)=>calls.push({month,resolve,reject}));
 const reader=createWorkerFactoryHoursReader(org,member,load);
 const january=reader.read(fresh(),'calendar','2027-01');await turn();
 assert.equal(calls.length,1);assert.equal(calls[0].month,'2027-01');
 // Same month joins the flight; a different month starts its own read.
 const januaryAgain=reader.read(fresh(),undefined,'2027-01');
 const february=reader.read(fresh(),undefined,'2027-02');await turn();
 assert.equal(calls.length,2);assert.equal(calls[1].month,'2027-02');
 assert.equal(reader.readIfActive(fresh(),'bell','2027-03'),undefined);
 calls[0].resolve(context({scopeMonth:'2027-01'}));
 calls[1].resolve(context({scopeMonth:'2027-02'}));
 assert.equal((await january).scopeMonth,'2027-01');
 assert.equal(await januaryAgain,await january);
 assert.equal((await february).scopeMonth,'2027-02');
 // A response scoped to another month is not the requested data.
 const wrong=reader.read(fresh(),undefined,'2027-03');await turn();
 calls[2].resolve(context({scopeMonth:'2027-02'}));
 await assert.rejects(wrong,InvalidWorkerFactoryHours);
});
