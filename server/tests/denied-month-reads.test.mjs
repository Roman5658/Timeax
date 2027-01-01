import test from 'node:test';
import assert from 'node:assert/strict';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createEmailIdentityRuntime} from '../lib/local-identity-runtime.mjs';
import {createTeamHandler} from '../lib/team-workflow.server.mjs';
import {createTimecardsHandler} from '../lib/timecards.server.mjs';
import {projectTeamHome} from '../lib/team-home.mjs';
import {isScopedReadQuery} from '../lib/scoped-read-query.mjs';
import {resetDeniedLogThrottle} from '../lib/denied-log.mjs';

const origin='https://timeax.pl';
const id=n=>'73000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),member=id(2);
const actor={state:'verified',issuer:ISSUER,subject:'fixture',email:'owner@example.test',emailConfirmed:true,
 isAnonymous:false,expiresAt:Date.now()+1e6,isActive:async()=>true,workspaceRole:'agency_admin',workspaceMembershipId:member};
const full={organizationId:org,membershipId:member,role:'agency_admin',unread:0,entries:[],sites:[],
 templates:[],agencySchedule:[],recipients:[],invitations:[]};
const compact=projectTeamHome(full,org,'2027-01');
const internal={organizationId:org,membershipId:member,role:'agency_admin',archive:[],worksites:[],
 shifts:[],reviewRequests:[],scopeMonth:'2027-01'};

function captureWarn(fn){
 const lines=[],original=console.warn;
 console.warn=(...args)=>lines.push(args.join(' '));
 return Promise.resolve().then(fn).finally(()=>{console.warn=original}).then(()=>lines);
}

test('gateway query allowlist covers exactly the scoped month/cursor reads',()=>{
 const url=p=>new URL(origin+p);
 assert.equal(isScopedReadQuery('GET',url('/api/team/'+org+'/home?month=2027-01')),true);
 assert.equal(isScopedReadQuery('GET',url('/api/timecards/'+org+'/context-live?month=2027-01')),true);
 assert.equal(isScopedReadQuery('GET',url('/api/payslips/'+org+'/context?workerPublicationPage=2027-01-01T00:00:00.000000Z~'+member)),true);
 assert.equal(isScopedReadQuery('GET',url('/api/factory-timecards/'+org+'/context?month=2027-01')),true);
 assert.equal(isScopedReadQuery('GET',url('/api/factory-timecards/'+org+'/context?workerMonth=2026-12')),true);
 for(const p of ['/api/team/'+org+'/home?month=2027-13','/api/team/'+org+'/home?month=2027-01&x=1',
  '/api/team/'+org+'/home?month=2027-01&month=2027-02','/api/team/'+org+'/context?month=2027-01',
  '/api/timecards/'+org+'/context?month=2027-01','/api/timecards/'+org+'/context-live?limit=5',
  '/api/payslips/'+org+'/context?workerPublicationPage=next','/api/team/not-a-uuid/home?month=2027-01'])
  assert.equal(isScopedReadQuery('GET',url(p)),false,p);
 assert.equal(isScopedReadQuery('POST',url('/api/team/'+org+'/home?month=2027-01')),false);
});

test('cabinet owner month reads pass the hosted gateway to their handlers',async()=>{
 const runtime=createEmailIdentityRuntime({origin,otpLength:8,
  provider:{requestCode:async()=>true,passwordLogin:async()=>null,setPassword:async()=>false,
   verifyCode:async()=>({issuer:ISSUER,subject:id(9),emailConfirmed:true,isAnonymous:false})},
  pendingStore:{get:async()=>null,submit:async()=>null},admitSend:()=>true,
  signupHook:{handler:async()=>new Response(null,{status:204})},
  onboardingStore:{get:async()=>null,create:async()=>null},
  agencyOperationsFactory:resolveSession=>{
   // agency-operations stamps the verified workspace role onto the session.
   const owner=async request=>({...await resolveSession(request),
    workspaceRole:'agency_admin',workspaceMembershipId:member});
   const team=createTeamHandler({origin,resolveSession:owner,store:{invoke:async(_s,action,input)=>{
    assert.equal(action,'home');assert.deepEqual(input,{month:'2027-01',organizationId:org});return compact;}}});
   const cards=createTimecardsHandler({origin,resolveSession:owner,store:{invoke:async(_a,action,input)=>{
    assert.equal(action,'context-live');assert.deepEqual(input,{month:'2027-01',organizationId:org});return internal;}}});
   return {enabled:['team','timecards'],find:p=>p.startsWith('/api/team/')?team:p.startsWith('/api/timecards/')?cards:undefined};
  }});
 const request=(path,{body,cookie}={})=>new Request(origin+path,{method:body===undefined?'GET':'POST',
  headers:{origin,...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const started=await runtime.handler(request('/api/timeax/auth/public/start',{body:{email:'owner@example.test',flow:'login'}}));
 const challenged=started.headers.getSetCookie()[0].split(';')[0];
 const verified=await runtime.handler(request('/api/timeax/auth/public/verify',{body:{code:'12345678'},cookie:challenged}));
 const cookie=verified.headers.getSetCookie()[0].split(';')[0];
 const home=await runtime.handler(request('/api/team/'+org+'/home?month=2027-01',{cookie}));
 assert.equal(home.status,200);assert.equal((await home.json()).scopeMonth,'2027-01');
 const live=await runtime.handler(request('/api/timecards/'+org+'/context-live?month=2027-01',{cookie}));
 assert.equal(live.status,200);assert.equal((await live.json()).scopeMonth,'2027-01');
 // Unrelated query parameters are still rejected at the gateway, and logged.
 resetDeniedLogThrottle();
 const lines=await captureWarn(async()=>{
  assert.equal((await runtime.handler(request('/api/team/'+org+'/home?month=2027-01&member='+member,{cookie}))).status,403);
  assert.equal((await runtime.handler(request('/api/timecards/'+org+'/context-live?month=2027-13',{cookie}))).status,403);
 });
 assert.equal(lines.length,2);
 assert.match(lines[0],/\[timeax-denied\] \{"lane":"team","action":"home","role":"unknown","reason":"query-not-allowed"\}/);
 assert.match(lines[1],/"lane":"timecards","action":"context-live"/);
 assert.equal(lines.join(' ').includes(org),false);
});

test('every 403 path of team home and context-live logs lane, action, role and reason',async()=>{
 const deniedError=message=>Object.assign(Error(message),{code:'42501'});
 const cases=[
  // RPC denial after the month fallback also denied (owner role).
  [createTeamHandler({origin,resolveSession:async()=>actor,
    store:{invoke:async()=>{throw deniedError('Own membership required')}}}),
   '/api/team/'+org+'/home?month=2027-01',{},
   {lane:'team',action:'home',role:'agency_admin',reason:'rpc-denied',code:'42501'}],
  // Role guard: factory owner is not a team-home role.
  [createTeamHandler({origin,resolveSession:async()=>({...actor,workspaceRole:'factory_admin'}),
    store:{invoke:async()=>assert.fail('must not query')}}),
   '/api/team/'+org+'/home?month=2027-01',{},
   {lane:'team',action:'home',role:'factory_admin',reason:'role'}],
  // Header guard, before any session exists.
  [createTeamHandler({origin,resolveSession:async()=>actor,store:{invoke:async()=>compact}}),
   '/api/team/'+org+'/home?month=2027-01',{'x-role':'agency_admin'},
   {lane:'team',action:'home',role:'unknown',reason:'request-headers'}],
  // RPC denial with a message the context-live fallback does not cover.
  [createTimecardsHandler({origin,resolveSession:async()=>actor,
    store:{invoke:async()=>{throw deniedError('Membership required')}}}),
   '/api/timecards/'+org+'/context-live?month=2027-01',{},
   {lane:'timecards',action:'context-live',role:'agency_admin',reason:'rpc-denied',code:'42501'}],
  // Header guard on context-live.
  [createTimecardsHandler({origin,resolveSession:async()=>actor,store:{invoke:async()=>internal}}),
   '/api/timecards/'+org+'/context-live?month=2027-01',{'sec-fetch-site':'cross-site'},
   {lane:'timecards',action:'context-live',role:'unknown',reason:'request-headers'}],
 ];
 for(const [handler,path,headers,expected] of cases){
  resetDeniedLogThrottle();
  const lines=await captureWarn(async()=>{
   const response=await handler(new Request(origin+path,{headers}));
   assert.equal(response.status,403,path);
  });
  assert.equal(lines.length,1,path);
  const entry=JSON.parse(lines[0].replace('[timeax-denied] ',''));
  for(const [key,value] of Object.entries(expected))assert.equal(entry[key],value,path+' '+key);
  assert.equal(lines[0].includes(org),false);
  assert.equal(lines[0].includes('owner@example.test'),false);
 }
});
