
import assert from 'node:assert/strict';
import test from 'node:test';
import {createOwnedCardRecovery} from '../../tools/nfc-stationary-web/owned-card-recovery.mjs';
import {createStationaryAgencyHandler} from '../../tools/nfc-stationary-web/registry-http.mjs';
const date=Date.parse('2029-01-02T03:04:05.000Z');
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const org=id(1),site=id(2),subject=id(3),cardId=id(4),authorizationId=id(5),other=id(6);
const binding='a'.repeat(32),sessionDigest='b'.repeat(64),origin='https://timeax.pl',issuer='fictional';
const signedTap=binding+'.b8db297e9b37ec9f3921fbd51c990668.97ab8228c36f44e2';
const url=origin+'/api/agency-profile/'+org+'/worksite/'+site+'/stationary-card';
const configuration={authorizationId,subject,organizationId:org,worksiteId:site,cardId,binding,
 startsAt:new Date(date-600_000).toISOString(),expiresAt:new Date(date+600_000).toISOString()};
const action=(extra={})=>({action:'recover-own-card',cardId,tagEntry:signedTap,...extra});
function fixture(overrides={}, cfg=configuration){
 const stats={opened:0,lookups:0,claims:0};
 let used=false,lastSecrets;
 const card={organizationId:org,worksiteId:site,cardId,binding,active:true,verified:true,profile:'ntag424-aes-sdm-uid-cnt-empty-mac-v1'};
 const store={settings:async()=>({organizationId:org,worksiteId:site,cards:[{id:cardId,verifiedAt:new Date(date).toISOString()}],mode:'nfc_stationary'}),
  begin(){assert.fail('never mint a replacement');},readPending(){assert.fail('never read setup');},verifyCounter(){assert.fail('never modify enrollment');},
  loadActiveBinding:async()=>{stats.lookups++;return {...card,...overrides.card};},
  consumeOwnedRecovery:async(actor,scope,request)=>{
   stats.claims++;assert.equal(actor.subject,subject);assert.equal(scope.organizationId,org);assert.equal(scope.worksiteId,site);
   assert.equal(request.cardId,cardId);assert.equal(request.binding,binding);assert.equal(request.counter,2);
   if(used||overrides.refuse)return null;used=true;return {state:'claimed',cardId};
  },
 };
 const vault={seal(){assert.fail('never rewrite card envelope');},open(){
  stats.opened++;return lastSecrets={uid:Buffer.from('04010203040506','hex'),metaKey:Buffer.alloc(16,7),readKey:Buffer.alloc(16,8)};
 }};
 const recovery=createOwnedCardRecovery({configuration:JSON.stringify(cfg),store,vault,now:()=>date});
 const api=createStationaryAgencyHandler({origin,issuer,resolveManagedSession:async()=>({state:'verified',issuer,emailConfirmed:true,isAnonymous:false,subject,
  pushSessionKey:sessionDigest,expiresAt:date+900_000,isActive:async()=>true,nfcEmailOtpAt:date-30_000,...overrides.session}),
  store,vault,recovery,now:()=>date});
 const post=(input,headers={},target=url)=>api(new Request(target,{method:'POST',
  headers:{origin,'content-type':'application/json','sec-fetch-site':'same-origin',...headers},body:JSON.stringify(input)}));
 return {api,post,stats,assertZeroed(){for(const value of Object.values(lastSecrets))assert.ok(value.every(n=>n===0));}};
}
test('exact verified owner with fresh proof and genuine synthetic scan gets only two temporary values, once',async()=>{
 const f=fixture();
 const offer=await(await f.api(new Request(url))).json();
 assert.deepEqual(offer.recovery,{cardId,fresh:true});
 assert.equal('metaKey' in offer,false);
 const first=await f.post(action());
 assert.equal(first.status,200);
 assert.equal(first.headers.get('cache-control'),'private, no-store');
 assert.equal(first.headers.get('referrer-policy'),'no-referrer');
 assert.deepEqual(await first.json(),{metaKey:'07'.repeat(16),readKey:'08'.repeat(16)});
 f.assertZeroed();
 assert.equal((await f.post(action())).status,409);
 f.assertZeroed();
});
test('wrong actor or route, old OTP, invalid tap, wrong card, expired opt-in, or stale scope never emits the keys',async()=>{
 for(const [f,input,status] of [
  [fixture({session:{subject:other}}),action(),409],
  [fixture({session:{nfcEmailOtpAt:undefined}}),action(),428],
  [fixture({session:{nfcEmailOtpAt:date-300_000}}),action(),428],
  [fixture({session:{isActive:async()=>false}}),action(),409],
  [fixture({card:{worksiteId:other}}),action(),409],
  [fixture(),action({cardId:other}),409],
  [fixture(),action({tagEntry:signedTap.slice(0,-1)+(signedTap.at(-1)==='0'?'1':'0')}),409],
  [fixture({}, {...configuration,expiresAt:new Date(date-1).toISOString()}),action(),409],
 ]){
  const res=await f.post(input);assert.equal(res.status,status,JSON.stringify(input));assert.equal('metaKey' in await res.json(),false);
  assert.equal(f.stats.claims,0);
 }
 const f=fixture();
 assert.equal((await f.post(action(),{origin:'https://example.test'})).status,403);
 assert.equal((await f.post(action(),{},url.replace(site,other))).status,409);
 assert.equal(f.stats.opened,0);
 const refused=fixture({refuse:true});
 assert.equal((await refused.post(action())).status,409);
 refused.assertZeroed();
});
