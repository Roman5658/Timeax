import test from 'node:test';
import assert from 'node:assert/strict';
import {createAbuseGate,attachPublicRequestSource,publicRequestSource,createRenderPublicSource,createHostedPublicSource,directPublicSource} from '../lib/public-abuse-gate.mjs';
import {createAgencyOnboardingRoutes} from '../lib/agency-onboarding.server.mjs';
import {createPublicEmailRoutes} from '../lib/public-email-routes.mjs';
import {createHourlySendBudget} from '../lib/hosted-email-auth.mjs';
import {createPublicNipHandler,validPublicNip} from '../lib/public-nip.server.mjs';
import {createRuntimeServer} from '../lib/node-host.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';

const origin='https://timeax.pl',api='/api/timeax/auth/public/',id='91ab2f65-cee9-47c9-918b-a121efa2df4d';
const actor={issuer:ISSUER,subject:id,emailConfirmed:true,isAnonymous:false};
const authRequest=(route,body,source,headers={})=>{
 const r=new Request(origin+route,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
 if(source)attachPublicRequestSource(r,source);
 return r;
};
const loginRequest=(email,password,source,headers)=>authRequest(api+'password',{email,password},source,headers);
const nips=['1234563218','1234567883'];
for(let i=100000001;i<100000100&&nips.length<10;i++){
 const raw=String(i),digit=[6,5,7,2,3,4,5,6,7].reduce((sum,w,k)=>sum+w*Number(raw[k]),0)%11;
 if(digit<10&&validPublicNip(raw+digit))nips.push(raw+digit);
}
test('scoped admission is rolling, bounded and rejected attempts do not spend a global slot',()=>{
 let time=0;const g=createAbuseGate({global:4,source:2,target:2,windowMs:60_000,now:()=>time});
 const take=(source,target)=>{const p=g.enter({source,target});if(p.ok)p.release();return p};
 assert.equal(take('A','one').ok,true);assert.equal(take('A','two').ok,true);
 for(let i=0;i<100;i++)assert.equal(take('A','different'+i).ok,false);
 assert.equal(take('B','three').ok,true);assert.equal(take('C','four').ok,true);
 assert.equal(take('D','five').retryAfter,60);
 time=59_999;assert.equal(take('D','five').retryAfter,1);
 time=60_000;assert.equal(take('D','five').ok,true);
});
test('source metadata ignores spoofed HTTP headers and normalizes verified connection metadata',()=>{
 const fake={socket:{remoteAddress:'198.51.100.10'},headers:{'cf-connecting-ip':'203.0.113.8','true-client-ip':'203.0.113.8','x-forwarded-for':'203.0.113.8'}};
 const resolve=createRenderPublicSource('192.0.2.0/24');
 assert.equal(resolve(fake),null);
 const proxy={...fake,socket:{remoteAddress:'192.0.2.12'}};
 assert.equal(resolve({...proxy,headers:{...proxy.headers,'x-forwarded-for':'10.0.0.1, 203.0.113.8'}}),'v4:203.0.113.8');
 assert.equal(resolve({...proxy,headers:{...proxy.headers,'true-client-ip':'203.0.113.9'}}),null);
 assert.equal(resolve({...proxy,headers:{...proxy.headers,'x-forwarded-for':'203.0.113.9'}}),null);
 assert.throws(()=>createRenderPublicSource('0.0.0.0/0'));
 assert.throws(()=>createRenderPublicSource('10.0.0.0/8'));
 assert.equal(directPublicSource({socket:{remoteAddress:'::ffff:198.51.100.10'}}),'v4:198.51.100.10');
 assert.equal(directPublicSource({socket:{remoteAddress:'2001:0db8:0:1:abcd::1'}}),directPublicSource({socket:{remoteAddress:'2001:db8:0:1:abcd::2'}}));
 const forged=loginRequest('x@example.test','wrong','',{'x-timeax-public-source':'fake','x-forwarded-for':'203.0.113.8'});
 assert.equal(publicRequestSource(forged),null);
});
function passwords(provider,now){
 return createAgencyOnboardingRoutes({origin,now,provider:{passwordLogin:provider,setPassword:async()=>true},store:{get:async()=>id,create:async()=>id},
  readSession:async()=>null,issueSession:async()=>'fixture=ok',isActive:async()=>true}).handler;
}
test('credential stuffing is isolated by source, targeted email and independent successful login',async()=>{
 let time=0,calls=0;const handler=passwords(async(_email,pw)=>{calls++;return pw==='valid'?actor:null},()=>time);
 for(let i=0;i<20;i++)assert.equal((await handler(loginRequest('attack'+i+'@example.test','invalid','A'))).status,401);
 const blocked=await handler(loginRequest('attack20@example.test','invalid','A',{'x-forwarded-for':'spoof'}));
 assert.equal(blocked.status,429);assert.equal(blocked.headers.get('retry-after'),'60');assert.equal(calls,20);
 assert.equal((await handler(loginRequest('owner@example.test','valid','B'))).status,200);
 for(let i=0;i<6;i++)assert.equal((await handler(loginRequest('victim@example.test','invalid','source'+i))).status,401);
 assert.equal((await handler(loginRequest('victim@example.test','invalid','new-source'))).status,429);
 assert.equal((await handler(loginRequest('other@example.test','valid','new-source'))).status,200);
 time=60_000;assert.equal((await handler(loginRequest('victim@example.test','valid','A'))).status,200);
});
test('50 successful employees on a shared NAT do not consume its failed-login budget',async()=>{
 let calls=0;const handler=passwords(async()=>{calls++;return actor},()=>0);
 for(let i=0;i<50;i++)assert.equal((await handler(loginRequest('worker'+i+'@example.test','valid','same-wifi'))).status,200);
 assert.equal(calls,50);
});
test('a busy password source cannot take every concurrent slot, and failure releases capacity',async()=>{
 const pending=[];const handler=passwords(async(email)=>email.startsWith('hold')?new Promise(resolve=>pending.push(resolve)):actor);
 const busy=Array.from({length:6},(_,i)=>handler(loginRequest('hold'+i+'@example.test','valid','A')));
 while(pending.length<6)await new Promise(setImmediate);
 assert.equal((await handler(loginRequest('hold7@example.test','valid','A'))).status,429);
 assert.equal((await handler(loginRequest('other@example.test','valid','B'))).status,200);
 pending.forEach(resolve=>resolve(null));assert.deepEqual((await Promise.all(busy)).map(r=>r.status),Array(6).fill(401));
 assert.equal((await handler(loginRequest('retry@example.test','valid','A'))).status,200);
});
function emails({admitSend=()=>true,now=()=>0}={}){
 const sends=[],checks=[];
 const route=createPublicEmailRoutes({origin,otpLength:8,tagKey:Buffer.alloc(32,3),now,admitSend,
  provider:{requestCode:async(email,flow)=>{sends.push([email,flow]);return true},verifyCode:async(email)=>{checks.push(email);return {...actor,email}}},
  issueIdentitySession:async()=>({id:'s'.repeat(43),maxAge:300})});
 return {route,sends,checks};
}
test('email send/source limits do not block verifying an existing challenge or another source',async()=>{
 const {route,sends,checks}=emails();
 let cookie;
 for(let i=0;i<6;i++){
  const r=await route(authRequest(api+'start',{email:'recipient'+i+'@example.test',flow:'login'},'A'));
  assert.equal(r.status,202);if(!i)cookie=r.headers.get('set-cookie').split(';')[0];
 }
 assert.equal((await route(authRequest(api+'start',{email:'registration@example.test',flow:'registration'},'A'))).status,429);
 assert.equal((await route(authRequest(api+'start',{email:'other@example.test',flow:'registration'},'B'))).status,202);
 assert.equal((await route(authRequest(api+'verify',{code:'12345678'},'A',{cookie}))).status,200);
 assert.equal(sends.length,7);assert.deepEqual(checks,['recipient0@example.test']);
});
test('hourly email budget remains hard and a single source can spend only its share',()=>{
 let time=0;const budget=createHourlySendBudget(8,()=>time);
 const take=source=>budget({request:authRequest(api+'start',{},source)});
 assert.equal(take('A'),true);assert.equal(take('A'),true);
 for(let i=0;i<10;i++)assert.equal(take('A'),false);
 for(const source of ['B','C','D']){assert.equal(take(source),true);assert.equal(take(source),true)}
 assert.equal(take('E'),false);time=3_600_000;assert.equal(take('A'),true);
});
test('NIP repeated lookups cannot monopolize their company or unrelated companies',async()=>{
 const calls=[];const lookup=createPublicNipHandler({origin,now:()=>0,lane:{query:async(_sql,args)=>{calls.push(args[0]);return {rows:[{result:[]}]}}}});
 const go=(nip,source)=>lookup(authRequest('/api/timeax/public/nip',{nip},source));
 assert.equal((await go(nips[0],'A')).status,200);
 assert.equal((await go(nips[0],'A')).status,200);
 assert.equal((await go(nips[0],'A')).status,429);
 assert.equal((await go(nips[1],'A')).status,200);
 assert.equal((await go(nips[1],'A')).status,200);
 for(let i=2;i<7;i++)assert.equal((await go(nips[i],'A')).status,429);
 assert.equal((await go(nips[0],'B')).status,200);
 assert.equal((await go(nips[2],'C')).status,200);
 assert.equal(calls.length,6);
});
test('NIP keeps one DB operation, queues a different source and rejects duplicated active source',async()=>{
 let release,count=0,active=0,peak=0;
 const lookup=createPublicNipHandler({origin,lane:{query:async()=>{active++;peak=Math.max(peak,active);if(++count===1)await new Promise(resolve=>release=resolve);active--;return {rows:[{result:[]}]}}}});
 const go=source=>lookup(authRequest('/api/timeax/public/nip',{nip:nips[0]},source));
 const first=go('A');while(!release)await new Promise(setImmediate);
 assert.equal((await go('A')).status,429);
 const other=go('B');await new Promise(setImmediate);
 assert.equal(count,1);assert.equal((await go('B')).status,429);
 release();assert.equal((await first).status,200);assert.equal((await other).status,200);assert.equal(peak,1);
});
test('HTTP adapter attaches only connection-derived source to protected routes, strips proxy headers',async()=>{
 const seen=[];const expectedOrigin='http://127.0.0.1:55339';const runtime={handler:async r=>{
  seen.push({source:publicRequestSource(r),headers:[r.headers.get('x-forwarded-for'),r.headers.get('cf-connecting-ip'),r.headers.get('true-client-ip')]});
  return Response.json({ok:true});
 }};
 const server=await createRuntimeServer({runtime,origin:expectedOrigin,publicDir:fileURLToPath(new URL('../public/',import.meta.url))});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const http=(path,spoof)=>new Promise((resolve,reject)=>{
   import('node:http').then(({request})=>{
    const req=request({host:'127.0.0.1',port:server.address().port,path,method:'POST',headers:{host:new URL(expectedOrigin).host,'x-forwarded-for':spoof,'cf-connecting-ip':spoof,'true-client-ip':spoof}},res=>{res.resume();res.once('end',()=>resolve(res.statusCode))});req.once('error',reject);req.end('{}');
   });
  });
  assert.equal(await http(api+'password','203.0.113.3'),200);assert.equal(await http(api+'password','203.0.113.4'),200);
  assert.ok(seen[0].source);assert.equal(seen[0].source,seen[1].source);assert.deepEqual(seen[0].headers,[null,null,null]);
  assert.equal(await http('/api/nfc/check','203.0.113.4'),200);assert.equal(seen[2].source,null);
 }finally{server.closeAllConnections();server.close();await once(server,'close')}
});
test('bounded source maps reject new keys without evicting live offenders and resume on expiry',()=>{
 let time=0;const g=createAbuseGate({source:1,maxKeys:2,windowMs:60_000,now:()=>time});
 const take=source=>{const p=g.enter({source});if(p.ok)p.release();return p};
 assert.equal(take('A').ok,true);assert.equal(take('B').ok,true);
 for(let i=0;i<1000;i++)assert.equal(take('random'+i).ok,false);
 assert.equal(take('A').ok,false);
 time=60_000;assert.equal(take('C').ok,true);assert.equal(take('A').ok,true);
});
test('NIP queue timeout/abort releases waiting capacity even with a failing database',async()=>{
 let release,count=0;const lookup=createPublicNipHandler({origin,lane:{query:async()=>{
  if(++count===1){await new Promise(resolve=>release=resolve);throw Error('offline fixture')}
  return {rows:[{result:[]}]};
 }}});
 const go=(source,signal)=>{const r=new Request(origin+'/api/timeax/public/nip',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({nip:nips[0]}),signal});attachPublicRequestSource(r,source);return lookup(r)};
 const first=go('A');while(!release)await new Promise(setImmediate);
 const cancel=new AbortController(),cancelled=go('B',cancel.signal);await new Promise(setImmediate);cancel.abort();assert.equal((await cancelled).status,429);
 const at=performance.now();assert.equal((await go('B')).status,429);assert.ok(performance.now()-at>=1850&&performance.now()-at<3000);assert.equal(count,1);
 const waiting=go('C');await new Promise(setImmediate);release();
 assert.equal((await first).status,503);assert.equal((await waiting).status,200);assert.equal(count,2);
});
test('default NIP parser bounds slow body readers without relying on any proxy source',async()=>{
 let calls=0;
 const lookup=createPublicNipHandler({origin,lane:{query:async()=>{calls++;return {rows:[{result:[]}]}}}});
 const streams=[];
 const makeSlow=()=>{
  const body=new ReadableStream({start(controller){streams.push(controller)}});
  return new Request(origin+'/api/timeax/public/nip',{method:'POST',headers:{origin,'content-type':'application/json'},body,duplex:'half'});
 };
 const pending=Array.from({length:16},()=>lookup(makeSlow()));
 const rejected=makeSlow(),out=await lookup(rejected);assert.equal(out.status,429);streams[16].close();assert.equal(calls,0);
 for(const stream of streams.slice(0,16))stream.close();
 assert.deepEqual((await Promise.all(pending)).map(r=>r.status),Array(16).fill(400));assert.equal(calls,0);
 assert.equal((await lookup(authRequest('/api/timeax/public/nip',{nip:nips[0]}))).status,200);assert.equal(calls,1);
});
test('provider exception cannot keep password lane busy or expose credential failure details',async()=>{
 let fail=true;const handler=passwords(async()=>{if(fail){fail=false;throw Error('do not expose this')};return actor});
 const failed=await handler(loginRequest('worker@example.test','valid','A'));
 assert.equal(failed.status,503);assert.deepEqual(await failed.json(),{error:'service-unavailable'});
 assert.equal((await handler(loginRequest('worker@example.test','valid','A'))).status,200);
});
test('without verified ingress, account and global login limits still work; company setup has a separate budget',async()=>{
 let calls=0;
 const handler=createAgencyOnboardingRoutes({origin,now:()=>0,
  provider:{passwordLogin:async(_email,pw)=>{calls++;return pw==='valid'?actor:null},setPassword:async()=>true},
  store:{get:async()=>null,create:async()=>id},readSession:async request=>({...actor,flow:'password',subject:request.headers.get('x-fixture-subject')}),
  issueSession:async()=>'fixture=ok',isActive:async()=>true,branchSignupStore:async()=>id}).handler;
 for(let i=0;i<30;i++){
  const subject='91ab2f65-cee9-47c9-918b-'+String(i+1).padStart(12,'0');
  assert.equal((await handler(authRequest('/api/timeax/agency/setup',{},null,{'x-fixture-subject':subject}))).status,400);
 }
 assert.equal((await handler(authRequest('/api/timeax/agency/setup',{},null,{'x-fixture-subject':id}))).status,429);
 for(let i=0;i<6;i++)assert.equal((await handler(loginRequest('victim@example.test','wrong',null,{'x-forwarded-for':'203.0.113.'+i}))).status,401);
 assert.equal((await handler(loginRequest('victim@example.test','wrong',null,{'x-forwarded-for':'203.0.113.99'}))).status,429);
 assert.equal((await handler(loginRequest('owner@example.test','valid',null))).status,200);
 for(let i=0;i<53;i++)assert.equal((await handler(loginRequest('different'+i+'@example.test','valid',null))).status,200);
 assert.equal(calls,60);
 assert.equal((await handler(loginRequest('last@example.test','valid',null))).status,429);
});
test('default email preserves hard 30 sends/min and verifies independently of that cap',async()=>{
 const {route,sends,checks}=emails();let cookie;
 for(let i=0;i<30;i++){
  const r=await route(authRequest(api+'start',{email:'email'+i+'@example.test',flow:'registration'}));
  assert.equal(r.status,202);if(!i)cookie=r.headers.get('set-cookie').split(';')[0];
 }
 assert.equal((await route(authRequest(api+'start',{email:'limit@example.test',flow:'login'}))).status,429);
 assert.equal((await route(authRequest(api+'verify',{code:'12345678'},null,{cookie}))).status,200);
 assert.equal(sends.length,30);assert.deepEqual(checks,['email0@example.test']);
});

test('hosted source: Render edge headers only when consistent, spoofed XFF rejected',()=>{
 const edge={'cf-connecting-ip':'203.0.113.8','true-client-ip':'203.0.113.8','x-forwarded-for':'203.0.113.8, 10.0.0.1'};
 const req=(headers,peer='10.1.2.3')=>({socket:{remoteAddress:peer},headers});
 // Not on Render and no pinned ingress: headers are never trusted.
 assert.equal(createHostedPublicSource({}),null);
 assert.equal(createHostedPublicSource({RENDER:'false'}),null);
 const render=createHostedPublicSource({RENDER:'true'});
 assert.equal(render(req(edge)),'v4:203.0.113.8');
 // true-client-ip is absent on some edge plans; cf + consistent XFF suffices.
 const {['true-client-ip']:_omit,...cfOnly}=edge;
 assert.equal(render(req(cfOnly)),'v4:203.0.113.8');
 // Spoofed or inconsistent assertions do not become a source.
 assert.equal(render(req({'x-forwarded-for':'203.0.113.8'})),null);
 assert.equal(render(req({...edge,'true-client-ip':'203.0.113.9'})),null);
 assert.equal(render(req({...edge,'x-forwarded-for':'198.51.100.7'})),null);
 assert.equal(render(req({...edge,'cf-connecting-ip':'not-an-ip','true-client-ip':'not-an-ip'})),null);
 assert.equal(render(req(edge,null)),null);
 // Rotating a forged XFF alone cannot mint fresh sources.
 assert.equal(render(req({'x-forwarded-for':'198.51.100.1'})),render(req({'x-forwarded-for':'198.51.100.2'})));
});
test('hosted source: pinned ingress CIDRs win over the Render fallback',()=>{
 const edge={'cf-connecting-ip':'203.0.113.8','true-client-ip':'203.0.113.8','x-forwarded-for':'203.0.113.8'};
 const req=peer=>({socket:{remoteAddress:peer},headers:edge});
 const pinned=createHostedPublicSource({RENDER:'true',TIMEAX_PUBLIC_INGRESS_CIDRS:'192.0.2.0/24'});
 assert.equal(pinned(req('192.0.2.12')),'v4:203.0.113.8');
 assert.equal(pinned(req('10.1.2.3')),null);
 // Invalid pinning disables per-source limiting instead of widening trust.
 const broken=createHostedPublicSource({RENDER:'true',TIMEAX_PUBLIC_INGRESS_CIDRS:'0.0.0.0/0'});
 assert.equal(broken(req('192.0.2.12')),null);
});
test('HTTP adapter wires the hosted source in production shape and strips edge headers',async()=>{
 const seen=[];const runtime={handler:async r=>{
  seen.push({source:publicRequestSource(r),forwarded:r.headers.get('x-forwarded-for'),
   cf:r.headers.get('cf-connecting-ip')});
  return Response.json({ok:true});
 }};
 const server=await createRuntimeServer({runtime,origin:'https://timeax.pl',
  publicDir:fileURLToPath(new URL('../public/',import.meta.url)),
  publicSource:createHostedPublicSource({RENDER:'true'})});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const http=headers=>new Promise((resolve,reject)=>{
   import('node:http').then(({request})=>{
    const req=request({host:'127.0.0.1',port:server.address().port,path:api+'password',method:'POST',
     headers:{host:'timeax.pl',...headers}},res=>{res.resume();res.once('end',()=>resolve(res.statusCode))});
    req.once('error',reject);req.end('{}');
   });
  });
  const edge={'cf-connecting-ip':'203.0.113.8','true-client-ip':'203.0.113.8','x-forwarded-for':'203.0.113.8'};
  assert.equal(await http(edge),200);
  assert.ok(seen[0].source);assert.equal(seen[0].forwarded,null);assert.equal(seen[0].cf,null);
  // Same visitor again: same source key, so the per-source limit can bite.
  assert.equal(await http(edge),200);assert.equal(seen[1].source,seen[0].source);
  // Inconsistent spoof: no source, global/account gates still apply.
  assert.equal(await http({'x-forwarded-for':'198.51.100.9'}),200);
  assert.equal(seen[2].source,null);
 }finally{server.closeAllConnections();server.close();await once(server,'close')}
});
