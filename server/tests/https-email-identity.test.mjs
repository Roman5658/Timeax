import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEmailIdentityRuntime} from '../lib/local-identity-runtime.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const origin='https://timeax.pl';
const make=(options={})=>createEmailIdentityRuntime({origin,otpLength:8,
 provider:{requestCode:async()=>true,passwordLogin:async()=>null,setPassword:async()=>false,verifyCode:async()=>({issuer:ISSUER,subject:'91ab2f65-cee9-47c9-918b-a121efa2df4d',emailConfirmed:true,isAnonymous:false})},
 pendingStore:{get:async()=>null,submit:async()=>null},admitSend:()=>true,
 signupHook:{handler:async()=>new Response(null,{status:204})},...options});
const api='/api/timeax/auth/public/';
const context='/v1/session/timeax-email';
const request=(path,{body,cookie,from=origin}={})=>new Request(origin+path,{method:body===undefined?'GET':'POST',
 headers:{origin:from,...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});
test('canonical HTTPS runtime requires a hook and does not accept preview domains',()=>{
 assert.throws(()=>make({signupHook:undefined}));
 assert.throws(()=>make({origin:'https://example.test'}));
});
test('canonical HTTPS auth issues secure host cookies and grants only its own pending status',async()=>{
 const {handler}=make();
 assert.equal((await handler(request(api+'start',{body:{email:'any@example.test',flow:'registration'},from:'https://elsewhere.test'}))).status,403);
 const started=await handler(request(api+'start',{body:{email:'any@example.test',flow:'registration'}}));
 assert.equal(started.status,202);
 const challenge=started.headers.getSetCookie()[0];
 assert.match(challenge,/^__Host-timeax-email-challenge=.*; Secure; HttpOnly; SameSite=Strict$/);
 const verified=await handler(request(api+'verify',{body:{code:'12345678'},cookie:challenge.split(';')[0]}));
 assert.equal(verified.status,200);
 const session=verified.headers.getSetCookie()[0];
 assert.match(session,/^__Host-timeax-email-identity=.*; Secure; HttpOnly; SameSite=Strict$/);
 const cookie=session.split(';')[0];
 const publicState=await (await handler(request(context,{cookie}))).json();
 assert.deepEqual(publicState.grants,[]);assert.equal(Object.hasOwn(publicState,'sessionKey'),false);
 assert.equal((await handler(request('/api/agency-registration',{cookie}))).status,200);
 assert.notEqual((await handler(request('/api/owner-qa/operations',{cookie}))).status,200);
 const logged=await handler(request(api+'logout',{cookie,body:{}}));
 assert.equal(logged.status,204);
 assert.match(logged.headers.get('set-cookie'),/^__Host-timeax-email-identity=; Max-Age=0; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
 assert.equal((await handler(request('/api/agency-registration',{cookie}))).status,401);
});

const sessionsTest = new Map();
test('ordinary login survives process restart with durable storage and logout revokes it',async()=>{
 const sessionStore={
  async get(id){return sessionsTest.get(id)??null},
  async put(id,identity){sessionsTest.set(id,{...identity,expiresAt:Date.now()+43_200_000})},
  async delete(id){sessionsTest.delete(id)}
 };
 let resolveFirst,resolveRestarted;
 const onboardingStore={get:async()=>null,create:async()=>null};
 const first=make({sessionStore,onboardingStore,workspaceFactory:(resolve)=>{resolveFirst=resolve;return async()=>new Response(null,{status:200})}});
 const challenge=(await first.handler(request(api+'start',{body:{email:'worker@example.test',flow:'login'}}))).headers.getSetCookie()[0].split(';')[0];
 const verify=await first.handler(request(api+'verify',{body:{code:'00000001'},cookie:challenge}));
 assert.equal(verify.status,200);
 const token=verify.headers.getSetCookie()[0];
 assert.match(token,/Max-Age=43200; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
 const cookie=token.split(';')[0];
 const restarted=make({sessionStore,onboardingStore,workspaceFactory:(resolve)=>{resolveRestarted=resolve;return async()=>new Response(null,{status:200})}});
 const initialScope=await resolveFirst(request(context,{cookie}));
 const restartedScope=await resolveRestarted(request(context,{cookie}));
 assert.match(initialScope.sessionKey,/^[0-9a-f]{64}$/);assert.equal(restartedScope.sessionKey,initialScope.sessionKey);
 assert.notEqual(initialScope.sessionKey,cookie.split('=')[1]);
 assert.equal((await (await restarted.handler(request(context,{cookie}))).json()).state,'verified');
 assert.equal((await restarted.handler(request('/api/agency-registration',{cookie}))).status,200);
 assert.equal((await restarted.handler(request(api+'logout',{cookie,body:{}}))).status,204);
 assert.equal(await initialScope.isActive(),false);assert.equal(await restartedScope.isActive(),false);
 const afterLogout=make({sessionStore});
 assert.equal((await (await afterLogout.handler(request(context,{cookie}))).json()).state,'anonymous');
});
test('unfinished registration remains a short-lived process proof, not a durable login',async()=>{
 let writes=0;
 const store={get:async()=>null,put:async()=>{writes++},delete:async()=>{}};
 const first=make({sessionStore:store});
 const challenge=(await first.handler(request(api+'start',{body:{email:'new@example.test',flow:'registration'}}))).headers.getSetCookie()[0].split(';')[0];
 const verified=await first.handler(request(api+'verify',{cookie:challenge,body:{code:'00000001'}}));
 assert.equal(verified.status,200);
 assert.match(verified.headers.getSetCookie()[0],/Max-Age=900;/);
 assert.equal(writes,0);
});

test('login can create a provider identity only for a prepared worker, without signup privilege',async()=>{
 const prepared='prepared@example.test',ordinary='regular@example.test',trace=[];
 const identity={issuer:ISSUER,subject:'91ab2f65-cee9-47c9-918b-a121efa2df4d',emailConfirmed:true,isAnonymous:false};
 const provider={requestCode:async(email,flow)=>{trace.push({email,flow});return true},
  verifyCode:async(email,code,options)=>{assert.equal(options,undefined);return identity},
  setPassword:async()=>{throw Error('ordinary email login cannot set password')},passwordLogin:async()=>null};
 const {handler}=make({provider,onboardingStore:{get:async()=>null,create:async()=>null},
  agencyOperationsFactory:()=>({enabled:[],find:()=>null,provisioning:{hasPending:async email=>email===prepared}})});
 for(const [email,expected] of [[prepared,'registration'],[ordinary,'login']]){
  const start=await handler(request(api+'start',{body:{email,flow:'login'}}));
  assert.equal(start.status,202);assert.deepEqual(await start.json(),{status:'accepted'});
  assert.deepEqual(trace.at(-1),{email,flow:expected});
  const cookie=start.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await (await handler(request(context,{cookie}))).json()).emailChallengeFlow,'login');
  const verified=await handler(request(api+'verify',{body:{code:'00000001'},cookie}));
  assert.equal(verified.status,200);
  const session=verified.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await handler(request('/api/timeax/agency/setup',{cookie:session}))).status,403);
 }
});

test('hosted agency sessions can pass the private archive POST and live-context GET through the existing gateway',async()=>{
 const {createTimecardsHandler}=await import('../lib/timecards.server.mjs');
 const organizationId='40000000-0000-4000-8000-000000000001',membershipId='40000000-0000-4000-8000-000000000002';
 const root='/api/timecards/'+organizationId+'/';
 const {handler}=make({onboardingStore:{get:async()=>null,create:async()=>null},
  agencyOperationsFactory:resolveSession=>{
   const invoke=async(_actor,action,input)=>{
    assert.equal(input.organizationId,organizationId);
    return action==='context-live'?{organizationId,membershipId,role:'agency_admin',shifts:['fixture_live'],archive:[]}
     :{organizationId,membershipId,items:[],next:null};
   };
   const route=createTimecardsHandler({origin,resolveSession,store:{invoke}});
   return {enabled:['timecards'],find:p=>p.startsWith(root)?route:undefined};
  }});
 const start=await handler(request(api+'start',{body:{email:'agency@example.test',flow:'login'}}));
 const challenged=start.headers.getSetCookie()[0].split(';')[0];
 const verified=await handler(request(api+'verify',{cookie:challenged,body:{code:'12345678'}}));
 const cookie=verified.headers.getSetCookie()[0].split(';')[0];
 const live=await handler(request(root+'context-live',{cookie}));
 assert.equal(live.status,200);assert.deepEqual((await live.json()).shifts,['fixture_live']);
 assert.equal((await handler(request(root+'archive-list',{cookie,body:{}}))).status,200);
 assert.equal((await handler(request(root+'archive-list',{body:{}}))).status,401);
 assert.equal((await handler(request(root+'archive-list?limit=500',{cookie,body:{}}))).status,403);
 assert.equal((await handler(request(root+'archive-list',{cookie}))).status,405);
});
test('hosted agency sessions can access bounded factory reads, with unrelated query parameters still rejected',async()=>{
 const organizationId='40000000-0000-4000-8000-000000000001',membershipId='40000000-0000-4000-8000-000000000002';
 const root='/api/factory-timecards/'+organizationId+'/';
 const {handler}=make({onboardingStore:{get:async()=>null,create:async()=>null},
  agencyOperationsFactory:resolveSession=>{
   const invoke=async(_actor,action,input)=>action==='context'
     ?{organizationId,membershipId,role:'agency_admin',scopeMonth:input.month,archive:[]}:
       {organizationId,membershipId,role:'agency_admin',items:[],next:null};
   const route=createFactoryTimecardsHandler({origin,resolveSession,store:{invoke}});
   return {enabled:['factoryTimecards'],find:p=>p.startsWith(root)?route:undefined};
  }});
 const start=await handler(request(api+'start',{body:{email:'agency@example.test',flow:'login'}}));
 const challenged=start.headers.getSetCookie()[0].split(';')[0];
 const verified=await handler(request(api+'verify',{cookie:challenged,body:{code:'12345678'}}));
 const cookie=verified.headers.getSetCookie()[0].split(';')[0];
 assert.equal((await handler(request(root+'context?month=2026-12',{cookie}))).status,200);
 assert.equal((await handler(request(root+'receipt-history?dateFrom=2026-12-01&dateTo=2026-12-31',{cookie}))).status,200);
 assert.equal((await handler(request(root+'context?month=2026-12'))).status,401);
 assert.equal((await handler(request(root+'receipt-history?limit=999',{cookie}))).status,403);
 assert.equal((await handler(request(root+'context?month=2026-12&month=2026-11',{cookie}))).status,403);
 assert.equal((await handler(request(root+'context?month=2026-12',{cookie,body:{}}))).status,403);
 assert.equal((await handler(request(root+'context?month=2026-12',{cookie,from:'https://elsewhere.test'}))).status,403);
 assert.equal((await handler(request(context+'?month=2026-12',{cookie}))).status,403);
});

test('one request resolves its session once and isActive reuses that read',async()=>{
 const kept=new Map();let gets=0;
 const sessionStore={
  async get(id){gets++;return kept.get(id)??null},
  async put(id,identity){kept.set(id,{...identity,expiresAt:Date.now()+43_200_000})},
  async delete(id){kept.delete(id)}
 };
 let resolveSession;
 const onboardingStore={get:async()=>null,create:async()=>null};
 const runtime=make({sessionStore,onboardingStore,
  workspaceFactory:resolve=>{resolveSession=resolve;return async()=>new Response(null,{status:200})}});
 const challenge=(await runtime.handler(request(api+'start',{body:{email:'dedup@example.test',flow:'login'}}))).headers.getSetCookie()[0].split(';')[0];
 const verified=await runtime.handler(request(api+'verify',{body:{code:'00000001'},cookie:challenge}));
 assert.equal(verified.status,200);
 const cookie=verified.headers.getSetCookie()[0].split(';')[0];
 gets=0;
 const first=request(context,{cookie});
 const scope=await resolveSession(first);
 assert.equal(scope.state,'verified');
 assert.equal(await resolveSession(first),scope);
 assert.equal(await scope.isActive(),true);
 assert.equal(await scope.isActive(),true);
 assert.equal(gets,2);
 // A new request reads the store again, so external revocation is seen.
 const again=await resolveSession(request(context,{cookie}));
 assert.equal(await again.isActive(),true);
 assert.equal(gets,4);
 // Logout in this process forces even an earlier scope to recheck.
 assert.equal((await runtime.handler(request(api+'logout',{cookie,body:{}}))).status,204);
 assert.equal(await scope.isActive(),false);
 assert.equal(await again.isActive(),false);
});
