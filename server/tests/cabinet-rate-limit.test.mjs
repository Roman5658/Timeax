import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCabinetGate,isCabinetApiPath} from '../lib/cabinet-rate-limit.mjs';

const cookieName='__Host-timeax-email-identity';
const session='a'.repeat(43),other='b'.repeat(43);
const req=(path,cookie)=>new Request('https://timeax.pl'+path,{
 headers:cookie?{cookie:cookieName+'='+cookie}:{}});
const org='11111111-1111-4111-8111-000000000001';

test('cabinet paths are gated; public, assistant, admin and NFC routes keep their own gates',()=>{
 for(const path of ['/api/team/'+org+'/context','/api/workspace-access/'+org,
  '/api/payslips/'+org+'/context','/api/company-accountants/'+org+'/list',
  '/api/accountant-link/session','/api/web-push','/api/timeax/agency/setup'])
  assert.equal(isCabinetApiPath(path),true,path);
 for(const path of ['/api/timeax/auth/public/password','/api/timeax/auth/public/logout',
  '/api/timeax/public/nip','/api/timeax/assistant','/api/timeax/assistant/report',
  '/api/timeax/account-admin','/api/accountant-link/exchange',
  '/api/nfc/stationary-clock/record','/v1/session/timeax-email','/healthz'])
  assert.equal(isCabinetApiPath(path),false,path);
});

test('cabinet request without a session cookie is 401 before any handler or DB read',async()=>{
 const gate=createCabinetGate({sessionCookieName:cookieName});
 for(const request of [req('/api/team/'+org+'/context'),
  req('/api/team/'+org+'/context','short'),
  req('/api/accountant-link/session',session)]){
  const admission=gate.enter(request,new URL(request.url).pathname);
  assert.equal(admission.response.status,401);
  assert.equal((await admission.response.json()).error,'login');
 }
 // The accountant cookie admits accountant-link routes without a session.
 const accountant='11111111-1111-4111-8111-000000000004.1999999999.'+'c'.repeat(64);
 const request=new Request('https://timeax.pl/api/accountant-link/session',
  {headers:{cookie:'__Secure-timeax-accountant='+accountant}});
 const admission=gate.enter(request,'/api/accountant-link/session');
 assert.equal(admission.response,undefined);
 admission.release();
});

test('entry burst and 30s polling fit; a flooding session gets 429 with Retry-After',async()=>{
 let clock=Date.parse('2027-01-02T00:00:00Z');
 const gate=createCabinetGate({sessionCookieName:cookieName,now:()=>clock});
 const hit=cookie=>{
  const admission=gate.enter(req('/api/team/'+org+'/badge',cookie),'/api/team/'+org+'/badge');
  admission.release?.();
  return admission.response;
 };
 // Entry burst of 20 parallel-ish requests, then several 30s pollers.
 for(let i=0;i<20;i++)assert.equal(hit(session),undefined);
 for(let minute=0;minute<5;minute++){
  clock+=30_000;
  for(let poll=0;poll<6;poll++)assert.equal(hit(session),undefined);
 }
 // Flooding the same session inside one minute is bounded.
 let limited;
 for(let i=0;i<300&&!limited;i++)limited=hit(session);
 assert.equal(limited.status,429);
 assert.equal((await limited.json()).error,'rate-limited');
 assert.ok(Number(limited.headers.get('retry-after'))>=1);
 // Another session is unaffected, and the window recovers.
 assert.equal(hit(other),undefined);
 clock+=61_000;
 assert.equal(hit(session),undefined);
});

test('concurrent requests per session are bounded without blocking entry parallelism',()=>{
 const gate=createCabinetGate({sessionCookieName:cookieName});
 const held=[];
 for(let i=0;i<24;i++){
  const admission=gate.enter(req('/api/team/'+org+'/context',session),'/api/team/'+org+'/context');
  assert.equal(admission.response,undefined);
  held.push(admission);
 }
 const excess=gate.enter(req('/api/team/'+org+'/context',session),'/api/team/'+org+'/context');
 assert.equal(excess.response.status,429);
 for(const admission of held)admission.release();
 const after=gate.enter(req('/api/team/'+org+'/context',session),'/api/team/'+org+'/context');
 assert.equal(after.response,undefined);
 after.release();
});
