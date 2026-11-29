
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createEmailIdentityRuntime} from '../lib/local-identity-runtime.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createWebSessionStore,managedWebSessions,PERSISTENT_SESSION_SQL,PERSISTENT_SESSION_TTL_SECONDS,SESSION_SQL} from '../lib/web-session-store.mjs';

const origin='https://timeax.pl',prefix='/api/timeax/auth/public/',context='/v1/session/timeax-email',day=86_400_000;
const user='worker@example.test',other='agency@example.test',subject='00000000-0000-4000-8000-000000000001',second='00000000-0000-4000-8000-000000000002';
const take=(res,name)=>res.headers.getSetCookie().find(value=>value.startsWith('__Host-timeax-'+name+'='))?.split(';')[0];
function fixture(persistent=true){
 let now=Date.parse('2026-11-29T12:00:00Z'),fault=false,failedReset=false,afterRead=null;const db=new Map(),calls=[];
 const build=()=>createEmailIdentityRuntime({origin,otpLength:8,admitSend:async()=>true,now:()=>now,signupHook:{handler(){}},
  provider:{
   async requestCode(){return true},
   async verifyCode(email,code){return code==='12345678'?{issuer:ISSUER,subject:email===user?subject:second,email,emailConfirmed:true,isAnonymous:false}:null},
   async setPassword(){return !failedReset},
  },
  pendingStore:null,sessionStore:createWebSessionStore({async query(sql,[action,digest,person]){
   assert.equal(sql,persistent?PERSISTENT_SESSION_SQL:SESSION_SQL);
   calls.push(action);
   if(fault)throw Error('temporarily unavailable');
   if(action==='issue'){db.set(digest,{subject:person,email:person===subject?user:other,expiresAt:new Date(now+(persistent?90*day:day/2)).toISOString()});return {rows:[{session:true}]}};
   if(action==='revoke'){db.delete(digest);return {rows:[{session:true}]}};
   if(action==='revoke-subject'){for(const [key,row] of db)if(row.subject===person)db.delete(key);return {rows:[{session:true}]}};
   let row=db.get(digest);if(row&&Date.parse(row.expiresAt)<=now)row=undefined;
   if(row&&action==='renew'){row={...row,expiresAt:new Date(now+90*day).toISOString()};db.set(digest,row)}
   if(action==='read'&&afterRead){afterRead(db,digest);afterRead=null}
   return {rows:[{session:row??null}]};
  }},{persistent}),
 });
 let app=build();
 const req=(path,cookie,body)=>app.handler(new Request(origin+path,{method:body?'POST':'GET',headers:{...(cookie?{cookie}:{}),...(body?{origin,'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}));
 async function login(email,flow='login'){let a=await req(prefix+'start',null,{email,flow});assert.equal(a.status,202);const b=await req(prefix+'verify',take(a,'email-challenge'),{code:'12345678'});assert.equal(b.status,200);return b;}
 async function reset(email){const a=await req(prefix+'password-reset/start',null,{email});assert.equal(a.status,202);const b=await req(prefix+'password-reset/verify',take(a,'reset-challenge'),{code:'12345678'});assert.equal(b.status,200);return req(prefix+'password-reset/complete',take(b,'reset-challenge'),{password:'A fresh secret kept for this test'});}
 return {req,login,reset,tick:ms=>{now+=ms},fault:value=>{fault=value},failedReset:value=>{failedReset=value},restart:()=>{app=build()},calls,revokeAfterRead:()=>{afterRead=(rows,key)=>rows.delete(key)}};
}
test('ordinary login survives overnight and a restart, then silently renews without reopening login',async()=>{
 const f=fixture(),r=await f.login(user),c=take(r,'email-identity');
 assert.match(r.headers.get('set-cookie'),/Max-Age=7776000; Path=\/; Secure; HttpOnly; SameSite=Strict/);
 f.tick(14*3_600_000);f.restart();
 let s=await f.req(context,c);assert.equal((await s.json()).state,'verified');assert.equal(s.headers.get('set-cookie'),null);assert.ok(!f.calls.includes('renew'));
 f.tick(61*day);s=await f.req(context,c);assert.equal((await s.json()).state,'verified');assert.equal(take(s,'email-identity'),c);assert.match(s.headers.get('set-cookie'),/Max-Age=7776000/);
 f.tick(50*day);f.restart();assert.equal((await (await f.req(context,c)).json()).state,'verified');
});
test('temporary failure does not clear the cookie, logout or a concurrent revoke cannot be renewed',async()=>{
 const f=fixture(),c=take(await f.login(user),'email-identity');
 f.fault(true);let s=await f.req(context,c);assert.equal(s.status,503);assert.equal(s.headers.get('set-cookie'),null);
 f.fault(false);assert.equal((await (await f.req(context,c)).json()).state,'verified');
 s=await f.req(prefix+'logout',c,{});assert.equal(s.status,204);assert.match(s.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal((await (await f.req(context,c)).json()).state,'anonymous');
 const d=take(await f.login(other),'email-identity');f.tick(62*day);f.revokeAfterRead();
 s=await f.req(context,d);assert.equal((await s.json()).state,'anonymous');assert.equal(s.headers.get('set-cookie'),null);
});
test('reset ends both old devices, not unrelated users; expired and unfinished sessions do not renew',async()=>{
 const f=fixture(),a=take(await f.login(user),'email-identity'); f.tick(61_000); const b=take(await f.login(user),'email-identity'),c=take(await f.login(other),'email-identity');
 const proof=await f.login('signup@example.test','registration');
 assert.match(proof.headers.get('set-cookie'),/Max-Age=900/);
 f.tick(901_000);assert.equal((await (await f.req(context,take(proof,'email-identity'))).json()).state,'anonymous');
 const done=await f.reset(user);assert.equal(done.status,200);assert.equal(take(done,'email-identity'),undefined);
 f.restart();
 for(const old of [a,b])assert.equal((await (await f.req(context,old)).json()).state,'anonymous');
 assert.equal((await (await f.req(context,c)).json()).state,'verified');
 f.tick(91*day);assert.equal((await (await f.req(context,c)).json()).state,'anonymous');
});
test('legacy pinned lane remains usable without staging v2 credentials',async()=>{
 const f=fixture(false),res=await f.login(user);assert.match(res.headers.get('set-cookie'),/Max-Age=43200/);
 f.tick(day/2+1000);assert.equal((await (await f.req(context,take(res,'email-identity'))).json()).state,'anonymous');
 assert.equal(managedWebSessions({}),null);
 assert.throws(()=>managedWebSessions({TIMEAX_DEVICE_SESSION_DB:'a'.repeat(48)}),/incomplete/);
 assert.equal(managedWebSessions({TIMEAX_DEVICE_SESSION_DB:'a'.repeat(48),TIMEAX_DEVICE_SESSION_RPC_SHA256:'a'.repeat(64)}).persistent,true);
});
