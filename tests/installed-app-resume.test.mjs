import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {installedAppPath,installedLaunch,browserEntryLaunch,checkInstalledLaunch,readWorkspaceHint,writeWorkspaceHint} from '../src/hosted/pwa-launch.ts';

const origin='https://timeax.pl';
const loc=(pathname,search='',hash='')=>({pathname,search,hash});
const manifest=JSON.parse(readFileSync(new URL('../public/timeax.webmanifest',import.meta.url),'utf8'));
const serverTime='2026-11-27T12:00:00.000Z',expiresAt='2026-11-28T00:00:00.000Z';
const cap=(verified,challenge=false)=>({login:!verified,verify:challenge,agencyRegistration:verified,logout:verified});
const granted={version:1,state:'verified',verified:true,serverTime,expiresAt,grants:[],capabilities:cap(true)};
const absent={version:1,state:'anonymous',capabilities:cap(false)};
const challenge=flow=>({version:1,state:'verification-required',emailChallengeFlow:flow,capabilities:cap(false,true)});
const transport=(value,opts={})=>async(url,init)=>{
 assert.equal(url,origin+'/v1/session/timeax-email');
 assert.equal(init.method,'GET');
 assert.equal(init.credentials,'same-origin');
 assert.equal(init.cache,'no-store');
 assert.equal(init.redirect,'error');
 assert.equal(init.body,undefined);
 const r=Response.json(value,{status:opts.status??200,headers:{'Cache-Control':opts.cache??'private, no-store'}});
 Object.defineProperty(r,'url',{value:opts.url??url});
 return r;
};
const check=(body,launch='app',opts)=>checkInstalledLaunch(origin,transport(body,opts),new AbortController().signal,launch);

test('Home Screen launch starts at /app; earlier standalone shortcuts resume from root without affecting the public website',()=>{
 assert.equal(manifest.id,'/');
 assert.equal(manifest.scope,'/');
 assert.equal(manifest.start_url,installedAppPath);
 assert.equal(manifest.display,'standalone');
 assert.equal(installedLaunch(loc('/'),origin,true),'home-icon');
 assert.equal(installedLaunch(loc('/'),origin,false),undefined);
 assert.equal(installedLaunch(loc('/login'),origin,true),'home-icon');
 assert.equal(installedLaunch(loc('/login'),origin,false),undefined);
 assert.equal(installedLaunch(loc('/app'),origin,false),'app');
 assert.equal(installedLaunch(loc('/app'),'https://www.timeax.pl',true),'app');
 for(const location of [loc('/login','?method=code'),loc('/account/reauth'),loc('/register/worker'),loc('/workspace/a'),loc('/app','?next=https://untrusted.test'),loc('/','','#section')])
  assert.equal(installedLaunch(location,origin,true),undefined);
 assert.equal(installedLaunch(loc('/app'),'https://different-host.invalid',true),undefined);
});

test('browser root, login and NFC back-to-cabinet resume without overriding explicit routes',()=>{
 assert.equal(browserEntryLaunch(loc('/'),origin),'browser-entry');
 assert.equal(browserEntryLaunch(loc('/login'),origin),'browser-entry');
 for(const direct of [loc('/','?next=/workspace/a'),loc('/','','#legal'),loc('/nfc/stationary-clock','','#tap=capture'),loc('/terms'),loc('/register/worker'),loc('/app'),loc('/workspace/a'),loc('/login','?method=code'),{...loc('/login'),state:{workerPasswordReauth:true}},{...loc('/login'),state:{returnTo:'/workspace/a/workers'}}])
  assert.equal(browserEntryLaunch(direct,origin),undefined);
 assert.equal(browserEntryLaunch(loc('/'),'https://different-host.invalid'),undefined);
 const panel=readFileSync(new URL('../tools/nfc-stationary-web/index.html',import.meta.url),'utf8');
 assert.match(panel,/id="cabinet" href="\/app"/);
 assert.match(panel,/id="login" href="\/login"/);
});

test('verified startup falls back to the profile; anonymous and unfinished code flows open the landing page',async()=>{
 for(const launch of ['app','home-icon','browser-entry']){
  assert.deepEqual(await check({...granted,next:'https://untrusted.test',workspace:'invented'},launch),{state:'profile',path:'/account'});
  assert.deepEqual(await check(challenge('login'),launch),{state:'landing'});
  assert.deepEqual(await check(challenge('registration'),launch),{state:'landing'});
 }
 assert.deepEqual(await check(absent),{state:'landing'});
 assert.deepEqual(await check(absent,'home-icon'),{state:'landing'});
});

test('expired, malformed, untrusted, unavailable, or aborted checks never resume a session',async()=>{
 for(const [body,opts] of [[{...granted,expiresAt:serverTime}],[{...granted,verified:false}],[granted,{status:503}],[granted,{url:'https://different-host.invalid/v1/session/timeax-email'}],[granted,{cache:'public'}]]){
  assert.deepEqual(await check(body,'app',opts),{state:'unavailable'});
 }
 const signal=AbortSignal.abort();
 assert.deepEqual(await checkInstalledLaunch(origin,()=>{throw Error('should not fetch')},signal,'app'),{state:'unavailable'});
});

test('installed worker resumes directly after parallel fresh workspace checks',async()=>{
 const setup='/api/timeax/agency/setup',team='/api/worker-enrollment/context',invites='/api/worker-enrollment/email-invitations';
 const agency={status:403,value:{error:'registration-required'}};
 const worker={organizationId:'11111111-1111-4111-8111-111111111111',membershipId:'22222222-2222-4222-8222-222222222222',kind:'agency',role:'worker'};
 function run({desk=agency,rows=[worker],pending=[],inviteStatus=200,onWorkspace,launch='app'}={}){
  const seen=[];
  const paths={
   '/v1/session/timeax-email':{status:200,value:{...granted,selfService:true,workerSelfService:true,agencyOperations:['workerProvisioning']}},
   [setup]:desk,[team]:{status:200,value:{state:'verified',memberships:rows}},[invites]:{status:inviteStatus,value:{invitations:pending}},
  };
  return checkInstalledLaunch(origin,async(url,init)=>{
   const path=new URL(url).pathname;seen.push(path);
   assert.equal(new URL(url).origin,origin);assert.equal(init.method,'GET');assert.equal(init.credentials,'same-origin');
   if(path===setup){await Promise.resolve();assert.ok(seen.includes(team));assert.ok(!seen.includes(invites));}
   return transportForPath(url,paths[path]);
  },new AbortController().signal,launch,onWorkspace);
 }
 function transportForPath(url,{value,status}){
  const r=Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
  Object.defineProperty(r,'url',{value:url});return r;
 }
 const direct={state:'workspace',path:'/workspace/'+worker.organizationId},fallback={state:'profile',path:'/account'};
 const seenFeatures=[];
 assert.deepEqual(await run({onWorkspace:(path,features)=>seenFeatures.push({path,features})}),direct);
 assert.deepEqual(seenFeatures,[{path:direct.path,features:{public:true,productions:false,ops:['workerProvisioning'],logout:true}}]);
 assert.deepEqual(await run({launch:'browser-entry'}),direct);
 for(const role of ['factory_admin','team_leader'])
  assert.deepEqual(await run({launch:'browser-entry',rows:[{...worker,kind:'factory',role}]}),direct);
 assert.deepEqual(await run({rows:[],onWorkspace:()=>assert.fail('non-workspace preflight must not hand off features')}),fallback);
 assert.deepEqual(await run({pending:[{}]}),direct);
 assert.deepEqual(await run({inviteStatus:503}),direct);
 assert.deepEqual(await run({rows:[worker,{...worker,kind:'factory',role:'team_leader'}]}),fallback);
 assert.deepEqual(await run({rows:[{...worker,organizationId:'https://bad.example'}]}),fallback);
 // A retryable desk failure is not evidence of no cabinet: stay on the
 // loading/retry path instead of dropping the worker into the profile.
 assert.deepEqual(await run({desk:{status:503,value:{} }}),{state:'unavailable'});
 const organizationId='33333333-3333-4333-8333-333333333333';
 assert.deepEqual(await run({desk:{status:200,value:{state:'ready',organizationId}},inviteStatus:503}),{state:'workspace',path:'/workspace/'+organizationId});
});

test('warm icon launch skips both discovery requests only when fresh membership matches the hint',async()=>{
 const organizationId='11111111-1111-4111-8111-111111111111', membershipId='22222222-2222-4222-8222-222222222222';
 const hint={organizationId,membershipId};
 const target='/api/workspace-access/'+organizationId,desk='/api/timeax/agency/setup',team='/api/worker-enrollment/context';
 const verified={...granted,selfService:true,workerSelfService:true,agencyOperations:['timecards']};
 const access={version:1,state:'ready',organization:{id:organizationId,kind:'agency'},membership:{id:membershipId,role:'worker'},worksites:[]};
 const direct={state:'workspace',path:'/workspace/'+organizationId};
 async function run({session=verified,status=200,cache='private, no-store',member=membershipId}={}){
  const paths=[],handoffs=[];
  const fetcher=async(url,init)=>{
   const path=new URL(url).pathname;paths.push(path);
   assert.equal(init.method,'GET');assert.equal(init.cache,'no-store');
   let body=session,code=200,policy='private, no-store';
   if(path===target){body={...access,membership:{...access.membership,id:member}};code=status;policy=cache;}
   if(path===desk){body={error:'registration-required'};code=403;}
   if(path===team)body={state:'verified',memberships:[]};
   const response=Response.json(body,{status:code,headers:{'Cache-Control':policy}});
   Object.defineProperty(response,'url',{value:url});
   return response;
  };
  const result=await checkInstalledLaunch(origin,fetcher,new AbortController().signal,'app',(...values)=>handoffs.push(values),hint);
  return {paths,handoffs,result};
 }
 const warm=await run();
 assert.deepEqual(warm.result,direct);
 assert.deepEqual(warm.paths,['/v1/session/timeax-email',target]);
 assert.deepEqual(warm.handoffs[0][2],access);
 for(const opts of [{status:403},{status:503},{cache:'public, max-age=900'},{member:'33333333-3333-4333-8333-333333333333'}]){
  const fallback=await run(opts);
  assert.deepEqual(fallback.result,{state:'profile',path:'/account'});
  assert.deepEqual(fallback.paths,['/v1/session/timeax-email',target,desk,team]);
  assert.deepEqual(fallback.handoffs,[]);
 }
 const anonymous=await run({session:absent});
 assert.deepEqual(anonymous.paths,['/v1/session/timeax-email']);
 assert.deepEqual(anonymous.result,{state:'landing'});
});

test('workspace hint contains only routing IDs, expires and may be removed',()=>{
 const values=new Map();
 const store={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const hint={organizationId:'11111111-1111-4111-8111-111111111111',membershipId:'22222222-2222-4222-8222-222222222222'};
 writeWorkspaceHint(store,{...hint,extra:'private'});
 assert.deepEqual(readWorkspaceHint(store),hint);
 assert.ok(!JSON.stringify([...values]).includes('private'));
 const [key]=values.keys();
 const old=JSON.parse(values.get(key));old.at-=86_400_000;values.set(key,JSON.stringify(old));
 assert.equal(readWorkspaceHint(store),undefined);
 writeWorkspaceHint(store);assert.equal(values.size,0);
});
