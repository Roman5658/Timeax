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

