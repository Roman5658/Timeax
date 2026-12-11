import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPushService,createDeferredPushService} from '../lib/web-push.server.mjs';

const origin='https://timeax.example.test',t0=Date.UTC(2026,0,1);
const result=value=>({rows:[{value}]});
const id='12345678-1234-4123-8123-000000000001';
const job={id};
function clock(t){
 t.mock.timers.enable({apis:['Date','setTimeout'],now:t0});
 return async ms=>{t.mock.timers.tick(ms);await new Promise(setImmediate)};
}

test('empty polls slow to 20s then 30s; real work immediately restores the 10s start-to-start cadence',async t=>{
 const advance=clock(t),claims=[],finishes=[],slow=Promise.withResolvers();
 let pending=[],sending=0;
 const service=createPushService({origin,publicKey:'fixture',lane:{async query(_sql,args){
  const [issuer,subject,action,input]=args;
  assert.equal(issuer,null);assert.equal(subject,null);
  if(action==='claim'){
   claims.push({ms:Date.now()-t0,lease:JSON.parse(input).lease});
   const batch=pending;pending=[];return result(batch);
  }
  assert.equal(action,'finish');
  finishes.push(JSON.parse(input));return result({finished:true});
 }},async send(value){
  assert.deepEqual(value,job);
  if(++sending===1)await slow.promise;
  return 'delivered';
 }});
 try{
  service.start();service.start();
  for(const ms of [10_000,20_000,30_000])await advance(ms);
  assert.deepEqual(claims.map(x=>x.ms),[10_000,30_000,60_000]);
  pending=[job];
  await advance(29_999);assert.equal(claims.length,3);
  await advance(1);assert.equal(claims.at(-1).ms,90_000);
  await advance(6_000);assert.equal(finishes.length,0);
  slow.resolve();await advance(0);
  assert.deepEqual(finishes,[{id,lease:claims.at(-1).lease,outcome:'delivered'}]);
  pending=[job];
  await advance(3_999);assert.equal(claims.length,4);
  await advance(1);assert.equal(claims.at(-1).ms,100_000);
  assert.equal(finishes.length,2);
  await advance(10_000);assert.equal(claims.at(-1).ms,110_000);
  await advance(19_999);assert.equal(claims.length,6);
  await advance(1);assert.equal(claims.at(-1).ms,130_000);
 }finally{service.stop()}
});

test('stop and restart during an in-flight claim schedule no overlapping loop and finish the original lease once',async t=>{
 const advance=clock(t),blocked=Promise.withResolvers(),claims=[],finished=[];
 const service=createPushService({origin,publicKey:'fixture',send:async()=> 'delivered',lane:{async query(_sql,args){
  const [, ,action,input]=args;
  if(action==='claim'){
   claims.push(JSON.parse(input).lease);
   return claims.length===1?blocked.promise:result([]);
  }
  finished.push(JSON.parse(input));return result({finished:true});
 }}});
 try{
  service.start();
  await advance(10_000);assert.equal(claims.length,1);
  service.stop();await advance(60_000);assert.equal(claims.length,1);
  service.start();service.start();await advance(60_000);assert.equal(claims.length,1);
  blocked.resolve(result([job]));await advance(0);
  assert.deepEqual(finished,[{id,lease:claims[0],outcome:'delivered'}]);
  await advance(9_999);assert.equal(claims.length,1);
  await advance(1);assert.equal(claims.length,2);
  service.stop();service.stop();await advance(120_000);assert.equal(claims.length,2);
  service.start();await advance(10_000);assert.equal(claims.length,3);
  service.stop();await advance(60_000);assert.equal(claims.length,3);
 }finally{service.stop()}
});

test('a stopped worker lets a claimed job finish without rearming',async t=>{
 const advance=clock(t),delivery=Promise.withResolvers();let claims=0,finishes=0;
 const service=createPushService({origin,publicKey:'fixture',send:()=>delivery.promise,lane:{async query(_sql,args){
  if(args[2]==='claim'){claims++;return result([job])}
  finishes++;return result({finished:true});
 }}});
 try{
  service.start();await advance(10_000);assert.equal(claims,1);
  service.stop();
  delivery.resolve('delivered');await advance(0);assert.equal(finishes,1);
  await advance(100_000);assert.equal(claims,1);
 }finally{service.stop()}
});

test('failed claims back off independently, cap at 120s, and recover to healthy idle polling',async t=>{
 const advance=clock(t),claims=[],events=[];
 const service=createPushService({origin,publicKey:'fixture',report:e=>events.push(e),send:async()=> 'delivered',lane:{async query(_sql,args){
  assert.equal(args[2],'claim');
  claims.push(Date.now()-t0);
  if(claims.length>1&&claims.length<7)throw Error('fixture failure');
  return result([]);
 }}});
 try{
  service.start();
  for(const ms of [10_000,20_000,20_000,40_000,80_000,120_000,120_000,30_000])await advance(ms);
  assert.deepEqual(claims,[10_000,30_000,50_000,90_000,170_000,290_000,410_000,440_000]);
  assert.ok(events.length>0&&events.every(({phase,outcome})=>phase==='claim'&&outcome==='queue-error'));
 }finally{service.stop()}
});

test('a failed lease completion backs off after settling and resumes the normal cadence on recovery',async t=>{
 const advance=clock(t),finish=Promise.withResolvers(),claims=[],delivered=[];
 const service=createPushService({origin,publicKey:'fixture',lane:{async query(_sql,args){
  if(args[2]==='claim'){
   claims.push(Date.now()-t0);
   return result(claims.length<=2?[job]:[]);
  }
  if(claims.length===1)return finish.promise;
  return result({finished:true});
 }},async send(value){
  delivered.push(value.id);
  return 'delivered';
 }});
 try{
  service.start();await advance(10_000);
  await advance(7_000);assert.deepEqual(claims,[10_000]);
  finish.reject(Error('fixture finish timeout'));await advance(0);
  await advance(19_999);assert.deepEqual(claims,[10_000]);
  await advance(1);assert.deepEqual(claims,[10_000,37_000]);
  assert.deepEqual(delivered,[id,id]);
  await advance(9_999);assert.equal(claims.length,2);
  await advance(1);assert.deepEqual(claims,[10_000,37_000,47_000]);
 }finally{service.stop()}
});

test('push still runs in the background; a burst of 12 receipts keep at most two completion writes in flight',async t=>{
 const advance=clock(t),waiting=[];
 let claims=0,sent=0,active=0,peak=0,finished=0;
 const jobs=Array.from({length:12},(_,i)=>({id:'12345678-1234-4123-8123-'+String(i+1).padStart(12,'0')}));
 const service=createPushService({origin,publicKey:'fixture',
  send:async()=>{sent++;return 'delivered'},
  lane:{async query(_sql,args){
   if(args[2]==='claim'){claims++;return result(jobs)}
   assert.equal(args[2],'finish');active++;peak=Math.max(active,peak);
   const completion=Promise.withResolvers();waiting.push(completion);
   await completion.promise;active--;finished++;return result({finished:true});
  }},
 });
 try{
  service.start();await advance(9_999);assert.equal(claims,0);
  await advance(1);
  assert.equal(claims,1);assert.equal(sent,12);
  for(let i=0;i<6;i++){
   assert.equal(waiting.length,2);
   waiting.splice(0,2).forEach(task=>task.resolve());
   await advance(0);
  }
  assert.equal(finished,12);assert.equal(peak,2);
 }finally{service.stop()}
});

test('background push recovers from temporary startup failure without a browser visit',async t=>{
 const advance=clock(t),checks=[],starts=[];
 const service=createDeferredPushService({recoverable:e=>e.code==='53300',async initialize(){
  checks.push(Date.now()-t0);
  if(checks.length===1)throw Object.assign(Error('Database busy'),{code:'53300'});
  return {start(){starts.push(Date.now()-t0)},stop(){},routes(){throw Error('no browser visit in this test')}};
 }});
 try{
  service.start();await advance(1499);assert.deepEqual(checks,[]);
  await advance(1);assert.deepEqual(checks,[1500]);assert.deepEqual(starts,[]);
  await advance(10_000);assert.deepEqual(checks,[1500,11500]);assert.deepEqual(starts,[11500]);
 }finally{service.stop()}
});

test('push never starts or mounts a privileged route after a permanent preflight denial',async t=>{
 const advance=clock(t);let checks=0;
 const service=createDeferredPushService({recoverable:()=>false,async initialize(){
  checks++;throw Error('RPC fingerprint preflight denied');
 }});
 const route=service.routes(()=>{throw Error('never load user data if lane denied')});
 try{
  service.start();await advance(1500);await advance(120_000);
  assert.equal(checks,1);
  assert.equal((await route(new Request(origin+'/api/web-push'))).status,503);
 }finally{service.stop()}
});
