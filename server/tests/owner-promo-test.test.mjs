import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createOwnerPromoTestHandler,ownerPromoTestConfig} from '../lib/owner-promo-test.server.mjs';

const origin='https://timeax.pl';
const org='11111111-1111-4111-8111-111111111111',owner='22222222-2222-4222-8222-222222222222';
const member='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444';
const code='SyntheticOnly_RandomOwnerCode_70';
const sha=s=>createHash('sha256').update(s).digest('hex');
const env={TIMEAX_OWNER_PROMO_TEST_MODE:'owner-quote-v1',TIMEAX_OWNER_PROMO_TEST_EMAIL_SHA256:sha('owner@example.test'),
 TIMEAX_OWNER_PROMO_TEST_CODE_SHA256:sha(code)};
const now=()=>Date.parse('2026-12-18T18:00:00Z');
const fake=()=>({issuer:ISSUER,subject:owner,email:'Owner@example.test',emailConfirmed:true,isAnonymous:false,state:'verified',expiresAt:now()+120_000,isActive:()=>true});
const ready=()=>({state:'ready',organization:{id:org,kind:'agency'},membership:{id:member,role:'agency_admin'}});
const req=(body,opts={})=>new Request(origin+'/api/timeax/subscription-promo/'+(opts.id??org)+(opts.query??''),{
 method:body===undefined?'GET':'POST',headers:{'Sec-Fetch-Site':'same-origin',...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...opts.headers},
 ...(body===undefined?{}:{body:JSON.stringify(body)})
});
const setup=({session=fake,access=ready,config=ownerPromoTestConfig(env)}={})=>{
 let reads=0;
 const handle=createOwnerPromoTestHandler({origin,config,now,resolveSession:session,store:{get(identity,requestedOrg){
  reads++;assert.equal(identity.issuer,ISSUER);return access(requestedOrg);
 }}});
 return {handle,reads:()=>reads};
};

test('private test profile is disabled by default and malformed configuration never enables it',()=>{
 assert.equal(ownerPromoTestConfig({}),null);
 assert.equal(ownerPromoTestConfig({...env,TIMEAX_OWNER_PROMO_TEST_EMAIL_SHA256:'public@example.test'}),null);
 assert.equal(ownerPromoTestConfig({...env,TIMEAX_OWNER_PROMO_TEST_SUBJECT:'not-a-user'}),null);
 assert.equal(ownerPromoTestConfig({...env,TIMEAX_OWNER_PROMO_TEST_MODE:'true'}),null);
 assert.ok(ownerPromoTestConfig({...env,TIMEAX_OWNER_PROMO_TEST_EMAIL_SHA256:'',TIMEAX_OWNER_PROMO_TEST_SUBJECT:owner}));
});

test('configured verified owner gets capability and reusable 50% base-price-only three-month quotes on all six plans',async()=>{
 const {handle,reads}=setup();
 const gate=await handle(req());
 assert.equal(gate.headers.get('Cache-Control'),'private, no-store');
 assert.deepEqual(await gate.json(),{available:true,organizationId:org});
 for(const [baseSeats,extraSeats,regularGross,monthlyGross] of [[30,10,26800,15850],[50,3,35370,18420],[100,1,60390,30440],[200,0,104900,52450],[500,0,229900,114950],[1000,0,399900,199950],[30,1,22390,11440],[30,0,21900,10950]]){
  const res=await handle(req({baseSeats,extraSeats,code}));
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{state:'eligible',organizationId:org,baseSeats,extraSeats,currency:'PLN',percent:50,paidMonths:3,
   monthlyGross,regularGross});
 }
 assert.equal(reads(),9);
});

test('configuration and exact workspace reject unverified, wrong-user, worker, unauthenticated, spoofed, revoked and cross-origin cases',async()=>{
 for(const patch of [{email:'other@example.test'},{emailConfirmed:false},{isAnonymous:true},{issuer:'https://other.invalid'},
   {state:'unavailable'},{subject:'invalid'},{expiresAt:now()-1},{isActive:()=>false}]){
  const {handle,reads}=setup({session:()=>({...fake(),...patch})});
  assert.equal((await handle(req())).status,404);
  assert.equal(reads(),0);
 }
 const {handle,reads}=setup();
 for(const opts of [{headers:{Origin:'https://unrelated.invalid'}},{headers:{'X-Role':'agency_admin'}},{headers:{Authorization:'Bearer fake'}},
   {headers:{'Sec-Fetch-Site':'same-site'}},{query:'?code='+code}]){
  assert.equal((await handle(req({baseSeats:30,extraSeats:0,code},opts))).status,404);
 }
 assert.equal(reads(),0);
 assert.equal((await handle(req(undefined,{id:other}))).status,404);
 for(const role of ['worker','team_leader','accountant','factory_admin']){
  const {handle}=setup({access:()=>({...ready(),membership:{id:member,role}})});
  assert.equal((await handle(req())).status,404);
 }
 const factory=setup({access:()=>({...ready(),organization:{id:org,kind:'factory'},membership:{id:member,role:'factory_admin'}})});
 assert.equal((await factory.handle(req())).status,200);
 let valid=true;
 const revoked=setup({session:()=>({...fake(),isActive:()=>valid}),access:()=>{valid=false;return ready()}});
 assert.equal((await revoked.handle(req())).status,404);
 const strict=setup({config:ownerPromoTestConfig({...env,TIMEAX_OWNER_PROMO_TEST_SUBJECT:other})});
 assert.equal((await strict.handle(req())).status,404);
});

test('wrong code, unsupported quantities, forged prices and flood attempts fail closed without side effects',async()=>{
 const {handle,reads}=setup();
 assert.deepEqual(await (await handle(req({code:'Wrong_TestCode_00001',baseSeats:30,extraSeats:0}))).json(),{state:'invalid'});
 for(const payload of [{baseSeats:31,extraSeats:0},{baseSeats:30,extraSeats:11},{baseSeats:1000,extraSeats:1},
  {baseSeats:30,extraSeats:-1},{baseSeats:50,extraSeats:3,regularGross:1}]){
  assert.equal((await handle(req({code,...payload}))).status,400);
 }
 for(let i=0;i<30;i++)assert.equal((await handle(req())).status,200);
 const throttle=await handle(req({baseSeats:30,extraSeats:0,code}));
 assert.equal(throttle.status,429);
 assert.equal(reads(),36);
});
