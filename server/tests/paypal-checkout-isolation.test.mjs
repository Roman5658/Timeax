import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assembleStagingCheckout} from '../lib/paypal-checkout-staging.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {ISOLATED_CHECKOUT_ISSUER,ISOLATED_CHECKOUT_PROJECT} from '../lib/paypal-checkout-isolation.mjs';

test('Sandbox checkout never opens the default customer lane or accepts a customer-auth session',async()=>{
 const agency=randomUUID(),factory=randomUUID(),unlisted=randomUUID();
 const origin='https://timeax-isolation-fixture.onrender.com',host='aws-0-eu-central-1.pooler.supabase.com';
 const checkoutIsolation={origin,poolerHost:host,projectRef:ISOLATED_CHECKOUT_PROJECT,authIssuer:ISOLATED_CHECKOUT_ISSUER};
 const config={origin,host,checkoutIsolation,webSessions:{persistent:true}};
 const env={TIMEAX_FIRST_PURCHASE_MODE:'isolated-sandbox-v1',TIMEAX_FIRST_PURCHASE_DB:'G'.repeat(43),
  TIMEAX_FIRST_PURCHASE_RPC_SHA256:'a'.repeat(64),TIMEAX_FIRST_PURCHASE_FIXTURES:[agency,factory].join(','),
  TIMEAX_FIRST_PURCHASE_ACTIVE_SELLER:'1',TIMEAX_FIRST_PURCHASE_SELLER_REVISIONS:'1',
  TIMEAX_SANDBOX_SELLER_1_MERCHANT:'MERCHANTFIXTURE1',TIMEAX_SANDBOX_SELLER_1_CLIENT_ID:'client_fixture_key',
  TIMEAX_SANDBOX_SELLER_1_CLIENT_SECRET:'fixture_client_secret'};
 const calls=[];
 const make=(c)=>assembleStagingCheckout({env,config:c,workspaces:{async get(_,id){
  const kind=id===agency?'agency':'factory';
  return {organization:{id,kind},membership:{role:kind+'_admin'}};
 }},scoped(options){
  assert.equal(options.projectRef,ISOLATED_CHECKOUT_PROJECT);
  assert.equal(options.host,host);
  calls.push('db-lane');
  return {async query(_,args){calls.push(args.slice(0,4));return {rows:[{result:{state:'available'}}]};}};
 },fetchImpl:async()=>assert.fail('provider called on a status read')});
 assert.equal(make({...config,checkoutIsolation:undefined}),null);
 assert.equal(make({...config,origin:'https://timeax.pl'}),null);
 assert.equal(make({...config,checkoutIsolation:{...checkoutIsolation,authIssuer:ISSUER}}),null);
 assert.equal(make({...config,checkoutIsolation:{...checkoutIsolation,projectRef:new URL(ISSUER).hostname.split('.')[0]}}),null);
 assert.equal(make({...config,host:'aws-1-eu-central-1.pooler.supabase.com'}),null);
 assert.deepEqual(calls,[]);
 let sessionIssuer=ISSUER;
 const handler=make(config)(async()=>({issuer:sessionIssuer,subject:randomUUID(),
  state:'verified',isAnonymous:false,emailConfirmed:true,isActive:async()=>true,expiresAt:Date.now()+60_000}));
 const summary=async(organizationId)=>handler(new Request(origin+'/api/timeax/first-purchase',{method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action:'summary',organizationId})}));
 assert.equal((await summary(agency)).status,401);
 assert.deepEqual(calls,['db-lane']);
 sessionIssuer=ISOLATED_CHECKOUT_ISSUER;
 assert.equal((await summary(unlisted)).status,403);
 assert.deepEqual(calls,['db-lane']);
 assert.equal((await summary(agency)).status,200);
 assert.equal((await summary(factory)).status,200);
 assert.deepEqual(calls,['db-lane',['summary','sandbox','agency',agency],['summary','sandbox','factory',factory]]);
});
