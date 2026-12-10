import assert from 'node:assert/strict';
import test from 'node:test';
import {createStationaryAgencyHandler,matchesStationaryAgencyPath,matchesStationaryFactoryPath} from '../../tools/nfc-stationary-web/registry-http.mjs';
import {createSharedStationaryStore} from '../../tools/nfc-stationary-web/shared-timecards-bridge.mjs';

const origin='https://timeax.pl',issuer='fixture-issuer';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),site=id(2),subject=id(3),card=id(4);
const route=scope=>origin+'/api/'+scope+'-profile/'+org+'/worksite/'+site+'/stationary-card';

test('private factory URL tags only its exact trusted scope; agency and recovery/plan routes stay separate',async()=>{
 const calls=[],session={state:'verified',issuer,emailConfirmed:true,isAnonymous:false,subject,pushSessionKey:'a'.repeat(64),expiresAt:Date.now()+60000};
 const store=createSharedStationaryStore({async query(_sql,[kind,issuer,subject,digest,organizationId,worksiteId,action,payload]){
  calls.push({kind,subject,action,payload:JSON.parse(payload),organizationId,worksiteId});
  return {rows:[{result:{organizationId,worksiteId,mode:'manual',cards:[]}}]};
 }});
 const opts={origin,issuer,resolveManagedSession:async()=>session,store:store.registry,vault:{seal(){throw Error()},open(){throw Error()}},
  recovery:{offer(){return null},redeem(){throw Error('must not handle factory recovery')}}};
 const agency=createStationaryAgencyHandler(opts),factory=createStationaryAgencyHandler({...opts,factoryOwn:true});
 assert.equal(matchesStationaryAgencyPath(new URL(route('agency')).pathname),true);
 assert.equal(matchesStationaryAgencyPath(new URL(route('factory')).pathname),false);
 assert.equal(matchesStationaryFactoryPath(new URL(route('factory')).pathname),true);
 assert.equal((await agency(new Request(route('factory')))).status,404);
 assert.equal((await factory(new Request(route('agency')))).status,404);
 assert.equal((await factory(new Request(route('factory')))).status,200);
 assert.equal((await agency(new Request(route('agency')))).status,200);
 assert.deepEqual(calls.map(c=>c.payload),[{factoryOwn:true},{}]);
 assert.deepEqual(calls.map(c=>c.organizationId),[org,org]);
 const post=(path,input,from=origin)=>new Request(path,{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(input)});
 assert.equal((await agency(post(route('agency'),{action:'disable',cardId:card,fallback:null,factoryOwn:true}))).status,400);
 assert.equal((await factory(post(route('factory'),{action:'disable',cardId:card,fallback:null},'https://example.test'))).status,403);
 assert.equal((await factory(post(route('factory'),{action:'save-plan-window',planWindow:{enabled:true,earlyMinutes:10,lateMinutes:5}}))).status,400);
 assert.equal((await factory(post(route('factory'),{action:'recover-own-card',cardId:card,tagEntry:'1'.repeat(32)+'.'+'2'.repeat(32)+'.'+'3'.repeat(16)}))).status,400);
 assert.equal(calls.length,2);
 assert.equal((await factory(post(route('factory'),{action:'disable',cardId:card,fallback:'manual'}))).status,200);
 assert.deepEqual(calls.at(-1),{kind:'settings',subject,action:'disable',organizationId:org,worksiteId:site,payload:{cardId:card,fallback:'manual',factoryOwn:true}});
});

test('overdue factory clock recovery requires explicit confirmation, scoped ready session, and no secret-bearing HTTP response',async()=>{
 const calls=[],startMs=1796900001111;
 const session={state:'verified',issuer,emailConfirmed:true,isAnonymous:false,subject,pushSessionKey:'a'.repeat(64),expiresAt:Date.now()+60000};
 const opts={origin,issuer,resolveManagedSession:async()=>session,
  store:{async settings(_actor,scope,cmd,payload){
   calls.push({scope,cmd,payload});
   if(payload.readAbandoned)return {state:'overdue',items:[{id:card,memberId:subject,startMs,secret:'not returned'}]};
   return payload.clearAbandoned.reason==='Reopened elsewhere'?{error:'changed'}:{state:'cleared',id:card};
  },async begin(){},async readPending(){},async verifyCounter(){}},vault:{seal(){throw Error()},open(){throw Error()}}};
 const factory=createStationaryAgencyHandler({...opts,factoryOwn:true}),agency=createStationaryAgencyHandler(opts);
 const signedOut=createStationaryAgencyHandler({...opts,factoryOwn:true,resolveManagedSession:async()=>null});
 const req=(owner,value,from=origin)=>new Request(route(owner),{method:'POST',
  headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(value)});
 const input={action:'clear-overdue',id:card,startMs,reason:'Phone was unavailable',confirmed:true};
 assert.equal((await agency(req('agency',{action:'list-overdue'}))).status,400);
 assert.equal((await factory(req('factory',{...input,confirmed:false}))).status,400);
 assert.equal((await factory(req('factory',{...input,reason:'  '}))).status,400);
 assert.equal((await factory(req('factory',{...input,reason:'\u202eabc'}))).status,400);
 assert.equal((await factory(req('factory',input,'https://example.test'))).status,403);
 assert.equal((await signedOut(req('factory',input))).status,401);
 assert.equal(calls.length,0);
 const listed=await factory(req('factory',{action:'list-overdue'}));
 assert.equal(listed.status,200);
 assert.equal(listed.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(await listed.json(),{items:[{id:card,memberId:subject,startMs}]});
 const result=await factory(req('factory',input));
 assert.deepEqual(await result.json(),{state:'cleared',id:card});
 assert.deepEqual(calls.at(-1),{scope:{organizationId:org,worksiteId:site,factoryOwn:true},cmd:'status',
  payload:{clearAbandoned:{id:card,startMs,reason:input.reason}}});
 assert.equal((await factory(req('factory',{...input,reason:'Reopened elsewhere'}))).status,409);
});
