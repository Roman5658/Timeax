import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createLocalIdentityRuntime } from '../lib/local-identity-runtime.mjs';
import { createAccountAdminHandler } from '../lib/account-admin.mjs';
import { createOperationalErrorJournal,INCIDENT_LIMIT,INCIDENT_TTL_MS } from '../lib/operational-error-journal.mjs';
import { ISSUER } from '../lib/provider-adapters.mjs';

const origin='http://127.0.0.1:55582';
const ownerKey='c'.repeat(43), id='22222222-2222-4222-8222-222222222222';
const wrong='33333333-3333-4333-8333-333333333333';
const site='44444444-4444-4444-8444-444444444444';
const authId='a'.repeat(43), expiredId='b'.repeat(43);
const mail='private@example.test';
const end='/api/timeax/account-admin';
function req(path,{method='GET',body,cookie,key,from=origin,headers={},signal}={}) {
 return new Request(origin+path,{method,signal,headers:{origin:from,
  ...(cookie?{cookie:'timeax-loopback-email-identity='+cookie}:{}),
  ...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{}),...headers},
  ...(body?{body:JSON.stringify(body)}:{})});
}
const lookup=(options={})=>req(end,{method:'POST',body:{action:'incidents'},...options});

test('failures are attributed from verified session only and list is owner-only',async()=>{
 const now=()=>1_000_000;
 let calls=0;
 const runtime=createLocalIdentityRuntime({
  origin,now,otpLength:8,
  provider:{requestCode:async()=>true,verifyCode:async()=>null,passwordLogin:async()=>null,setPassword:async()=>null},
  onboardingStore:{get:async()=>null, create:async()=>null},
  pendingStore:{get:async()=>null, submit:async()=>null},
  sessionStore:{async get(token){
   calls++;
   if(token!==authId&&token!==expiredId)return null;
   return {subject:token===authId?id:wrong,issuer:ISSUER,email:mail,expiresAt:token===authId?now()+60_000:now()};
  }},
  agencyOperationsFactory:resolve=>({enabled:[],find:path=>path===('/api/timecards/'+site+'/create')?async request=>{
   const actor=await resolve(request);
   if(actor.state!=='verified')return Response.json({state:'no'}, {status:401});
   return Response.json({private:mail}, {status:503});
  }:null}),
  accountAdminFactory:(revoked,incidents)=>createAccountAdminHandler({
   origin,keySha:createHash('sha256').update(ownerKey).digest('hex'),revoked,now,incidents,
   lane:{query:async()=>assert.fail('Owner journal must not query or write the database')}
  }),
 });
 const handler=runtime.handler;
 const path='/api/timecards/'+site+'/create';
 const blocked=await handler(req(path,{method:'POST',body:{email:mail},cookie:expiredId,headers:{'x-timeax-account':wrong}}));
 assert.equal(blocked.status,401); assert.equal(blocked.headers.get('x-timeax-incident'),null);
 const failed=await handler(req(path,{method:'POST',body:{email:mail,subject:wrong},cookie:authId,headers:{'x-timeax-account':wrong}}));
 assert.equal(failed.status,503); assert.ok(failed.headers.get('x-timeax-incident'));
 assert.equal(calls,2,'one session lookup per attempted operation');
 assert.equal((await handler(lookup({key:'z'.repeat(43)}))).status,401);
 assert.equal((await handler(lookup({key:ownerKey,from:'https://elsewhere.test'}))).status,403);
 assert.equal((await handler(lookup({cookie:authId}))).status,401,'ordinary account cannot view owner incidents');
 assert.equal((await handler(lookup({key:ownerKey,body:{action:'incidents',user:wrong}}))).status,400);
 const listing=await (await handler(lookup({key:ownerKey}))).json();
 assert.equal(listing.incidents.length,1);
 const [row]=listing.incidents;
 assert.equal(row.id,failed.headers.get('x-timeax-incident'));
 assert.equal(row.operation,'timecards.create');
 assert.equal(row.accountId,id);
 assert.equal(row.status,503);
 assert.equal(row.reason,'unavailable');
 const text=JSON.stringify(listing);
 for(const blocked of [mail,wrong,site,authId,ownerKey,'x-timeax-account'])assert.ok(!text.includes(blocked));
 assert.equal((await handler(req('/api/unknown'))).headers.get('x-timeax-incident'),null);
 assert.equal((await handler(req('/api/web-push'))).headers.get('x-timeax-incident'),null);
});

test('journal groups repeats, keeps separate accounts, skips aborted, caps and expires incidents',()=>{
 let time=1_000_000;
 const journal=createOperationalErrorJournal({now:()=>time});
 const path='/api/payslips/'+site+'/read/'+wrong;
 const first=req(path), repeat=req(path), other=req(path);
 journal.actor(first,id);journal.actor(repeat,id);journal.actor(other,wrong);
 const errorId=journal.capture(first,504);
 time++;
 assert.equal(journal.capture(repeat,504),errorId);
 journal.capture(other,504);
 assert.equal(journal.list().incidents.length,2);
 assert.equal(journal.list().incidents[1].count,2);
 assert.ok(!JSON.stringify(journal.list()).includes(site));
 assert.equal(journal.capture(req(path+'?token=donotstore'),500),null);
 assert.equal(journal.capture(req(path,{signal:AbortSignal.abort()}),500),null);
 assert.equal(journal.capture(first,404),null);
 const exception=journal.capture(req('/v1/session/timeax-email'),503,true);
 assert.equal(journal.list().incidents[0].reason,'exception');
 assert.ok(exception);
 for(let i=0;i<INCIDENT_LIMIT+9;i++){
  const probe=req(path);
  journal.actor(probe,'aaaabbbb-dddd-aaaa-9999-'+String(i).padStart(12,'0'));
  journal.capture(probe,503);
 }
 assert.equal(journal.list().incidents.length,INCIDENT_LIMIT);
 time+=INCIDENT_TTL_MS;
 assert.equal(journal.list().incidents.length,0);
});

test('only a new successful same-operation read for the same verified account and exact route closes a failure',()=>{
 let time=1_000_000;
 const journal=createOperationalErrorJournal({now:()=>time,scopeKey:Buffer.alloc(32,7)});
 const route='/api/timecards/'+site+'/history/'+wrong;
 const record=(path=route,actor=id,method='GET')=>{
  const r=req(path,{method});
  journal.begin(r);
  if(actor)journal.actor(r,actor);
  return r;
 };
 const response=Response.json({ok:true});
 const startedBefore=record();
 const failure=record();
 const failedId=journal.capture(failure,503);
 // Neither a request already in flight, a different account, nor nearby routes prove recovery.
 for(const unrelated of [startedBefore,record(route,wrong),record(route,null),record(route.replace(site,id)),record(route.replace(wrong,id)),
   record('/api/timecards/'+site+'/context'), record('/v1/session/timeax-email')]){
  journal.observeSuccess(unrelated,response);
 }
 assert.equal(journal.list().open,1);
 journal.observeSuccess(record(),new Response('not a JSON response'));
 assert.equal(journal.list().open,1);
 const unknown=journal.capture(record(route,null),503);
 assert.ok(unknown);
 const post=journal.capture(record(route,id,'POST'),503);
 assert.ok(post);
 journal.observeSuccess(record(route,id,'POST'),response);
 assert.equal(journal.list().open,3);
 const successfulRetry=record();
 time++;
 journal.observeSuccess(successfulRetry,response);
 let label=journal.list();
 assert.equal(label.open,2); assert.equal(label.resolved,1);
 let row=label.incidents.find(e=>e.id===failedId);
 assert.equal(row.resolution,'confirmed-read');
 assert.equal(row.revision,2);
 assert.ok(row.resolvedAt);
 time++;
 assert.equal(journal.capture(record(),503),failedId);
 label=journal.list();
 row=label.incidents.find(e=>e.id===failedId);
 assert.equal(row.state,'open');
 assert.equal(row.count,2);
 assert.equal(row.revision,3);
 assert.equal(row.resolution,'confirmed-read','last resolution retained on recurrence');
 assert.equal(journal.changeState(failedId,1,'resolved'),'changed','stale manual action cannot erase new failure');
 assert.equal(journal.changeState(failedId,3,'resolved'),'ok');
 assert.equal(journal.list().incidents.find(e=>e.id===failedId).resolution,'owner');
 const beforeReopen=record();
 time++;
 assert.equal(journal.changeState(failedId,4,'open'),'ok');
 journal.observeSuccess(beforeReopen,response);
 assert.equal(journal.list().incidents.find(e=>e.id===failedId).state,'open');
 journal.observeSuccess(record(),response);
 assert.equal(journal.list().incidents.find(e=>e.id===failedId).state,'resolved');
});

test('owner can resolve or reopen exact incidents but client cannot submit logs or change state',async()=>{
 const journal=createOperationalErrorJournal();
 const failing=req('/api/timecards/'+site+'/context');
 journal.actor(failing,id);
 const logged=journal.capture(failing,503);
 const admin=createAccountAdminHandler({origin,keySha:createHash('sha256').update(ownerKey).digest('hex'),
  revoked(){},lane:{query:async()=>assert.fail('Incident updates must not access the provider')},incidents:journal});
 const body={action:'incident-state',id:logged,revision:1,state:'resolved'};
 assert.equal((await admin(lookup({body,cookie:authId}))).status,401);
 assert.equal((await admin(lookup({body,key:ownerKey,from:'https://different.test'}))).status,403);
 assert.equal((await admin(lookup({body:{...body,note:'not permitted'},key:ownerKey}))).status,400);
 let response=await admin(lookup({body,key:ownerKey}));
 assert.equal(response.status,200);
 assert.equal((await response.json()).incidents[0].resolution,'owner');
 assert.equal((await admin(lookup({body,key:ownerKey}))).status,409);
 response=await admin(lookup({body:{...body,state:'open',revision:2},key:ownerKey}));
 assert.equal(response.status,200);
 assert.equal((await response.json()).incidents[0].state,'open');
});

test('old resolved rows expire separately and are first to be removed at the cap',()=>{
 let time=8_000_000;
 const journal=createOperationalErrorJournal({now:()=>time});
 const p='/api/timecards/'+site+'/context';
 const old=journal.capture(req(p),503);
 time+=INCIDENT_TTL_MS-1;
 assert.equal(journal.changeState(old,1,'resolved'),'ok');
 time+=3;
 assert.equal(journal.list().resolved,1,'resolved lifetime starts at resolution, not first failure');
 for(let i=0;i<INCIDENT_LIMIT;i++){
  const r=req(p);
  journal.actor(r,'aaaabbbb-dddd-aaaa-9999-'+String(i).padStart(12,'0'));
  journal.capture(r,503);
 }
 const rows=journal.list();
 assert.equal(rows.open,INCIDENT_LIMIT);
 assert.equal(rows.resolved,0);
 assert.equal(rows.discarded,1);
 time+=INCIDENT_TTL_MS;
 assert.equal(journal.list().open,0);
});
