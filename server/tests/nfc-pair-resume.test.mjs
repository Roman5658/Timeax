import test from 'node:test';
import assert from 'node:assert/strict';
import {createStationaryAgencyHandler} from '../../tools/nfc-stationary-web/registry-http.mjs';
import {createSharedStationaryStore} from '../../tools/nfc-stationary-web/shared-timecards-bridge.mjs';

const origin='https://timeax.pl', org='00000000-0000-4000-8000-000000000001', site='00000000-0000-4000-8000-000000000002', subject='00000000-0000-4000-8000-000000000003';
const binding='a'.repeat(32), expiry='2030-01-01T10:00:00Z', session='b'.repeat(64), issuer='test';
function request(body){return new Request(origin+'/api/agency-profile/'+org+'/worksite/'+site+'/stationary-card',{
 method:'POST',headers:{origin,'content-type':'application/json','sec-fetch-site':'same-origin'}, body:JSON.stringify(body)});}
function handler(result, {anonymous=false}={}){
 const calls=[];
 const registry=createSharedStationaryStore({async query(_statement,args){calls.push(args);return {rows:[{result}]};}}).registry;
 const api=createStationaryAgencyHandler({origin,issuer,resolveManagedSession:async()=>anonymous?null:{state:'verified',issuer,emailConfirmed:true,isAnonymous:false,subject,pushSessionKey:session,expiresAt:Date.parse(expiry)},
   store:registry,vault:{seal(){assert.fail('resume must not seal keys');},open(){assert.fail('resume must not open keys');}},
   now:()=>Date.parse('2030-01-01T09:00:00Z')});
 return {api,calls};
}
test('agency can recover first-read progress without reissuing keys',async()=>{
 const {api,calls}=handler({organizationId:org,worksiteId:site,binding,expiresAt:expiry,firstRead:true});
 const res=await api(request({action:'resume'}));const body=await res.json();
 assert.equal(res.status,200);assert.deepEqual(Object.keys(body).sort(),['cardUrl','expiresAt','firstRead','setup']);
 assert.equal(body.firstRead,true);assert.equal(body.expiresAt,expiry);assert.match(body.setup,/^[A-Za-z0-9_-]{43}$/);
 assert.match(res.headers.get('cache-control'),/no-store/);
 const [args]=calls;assert.deepEqual(args.slice(0,7),['pair',issuer,subject,session,org,site,'pending']);
 const {resume,tokenDigest}=JSON.parse(args[7]);assert.equal(resume,true);assert.match(tokenDigest,/^[a-f0-9]{64}$/);
});
test('resume requires a live session and rejects extra fields and other-worksite responses',async()=>{
 const unsigned=handler(null,{anonymous:true});
 assert.equal((await unsigned.api(request({action:'resume'}))).status,401); assert.equal(unsigned.calls.length,0);
 const extra=handler(null);
 assert.equal((await extra.api(request({action:'resume',worksiteId:site}))).status,400); assert.equal(extra.calls.length,0);
 const wrong=handler({organizationId:org,worksiteId:org,binding,expiresAt:expiry,firstRead:false});
 assert.equal((await wrong.api(request({action:'resume'}))).status,409);
});
test('a missing or expired pending setup cannot be recovered',async()=>{
 for(const card of [null,{organizationId:org,worksiteId:site,binding,expiresAt:'2030-01-01T08:59:59Z',firstRead:false}]){
   const {api}=handler(card);assert.equal((await api(request({action:'resume'}))).status,409);
 }
});


test('standalone registry wires the same resume command and never returns card keys',async()=>{
 const {assembleStationaryRegistry}=await import('../../tools/nfc-stationary-web/registry-hosted.mjs');
 const calls=[];
 const registry=await assembleStationaryRegistry({origin,issuer,scoped:({role})=>({
  async preflight(){return true;},
  async query(sql,args){calls.push({role,sql,args});return {rows:[{result:{organizationId:org,worksiteId:site,binding,expiresAt:expiry,firstRead:false}}]};},
 }),env:{
  TIMEAX_NFC_SELF_SERVICE:'agency-stationary-v1',
  TIMEAX_NFC_CALENDAR_MODE:'verified-card-direct-calendar-v1',
  TIMEAX_STATIONARY_CARD_VAULT:JSON.stringify({currentKeyId:'v1',keys:[{id:'v1',key:'a'.repeat(64)}]}),
  TIMEAX_STATIONARY_SETTINGS_DB:'x'.repeat(43),TIMEAX_STATIONARY_PAIR_DB:'y'.repeat(43),TIMEAX_STATIONARY_READ_DB:'z'.repeat(43),
  TIMEAX_STATIONARY_SETTINGS_SHA256:'1'.repeat(64),TIMEAX_STATIONARY_PAIR_SHA256:'2'.repeat(64),TIMEAX_STATIONARY_READ_SHA256:'3'.repeat(64),
 },now:()=>Date.parse('2030-01-01T09:00:00Z')});
 assert.ok(registry);
 const {handle}=registry.createHandler(async()=>({state:'verified',issuer,emailConfirmed:true,isAnonymous:false,subject,pushSessionKey:session,expiresAt:Date.parse(expiry)}));
 const response=await handle(request({action:'resume'}));
 assert.equal(response.status,200);
 assert.deepEqual(Object.keys(await response.json()).sort(),['cardUrl','expiresAt','firstRead','setup']);
 assert.equal(calls[0].role,'timeax_stationary_pair_login');
 assert.deepEqual(calls[0].args.slice(0,6),[issuer,subject,session,org,site,'pending']);
 assert.equal(JSON.parse(calls[0].args[6]).resume,true);
});
