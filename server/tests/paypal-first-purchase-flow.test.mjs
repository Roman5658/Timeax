import {provisionSyntheticBilling} from './paypal-billing-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {ISOLATED_CHECKOUT_ISSUER as ISSUER} from '../lib/paypal-checkout-isolation.mjs';
import {createCheckoutJournal,createFirstPurchaseHandler} from '../lib/paypal-first-purchase.mjs';
import {createPayPalCheckoutProvider} from '../lib/paypal-checkout-provider.mjs';

test('Timeax candidate HTTP handler: payer -> quote -> provider -> exactly one stored term; no live I/O',async()=>{
 const db=new PGlite(), org=randomUUID(), other=randomUUID(), merchant='PLMERCHANT123', remote='ORDERTIMEAX123', capture='CAPTIMEAX123';
 const origin='https://timeax-fixture.invalid',issuer=ISSUER,subject=randomUUID();
 let v,approved=false,remotePaid=null,paymentCalls=0,providerCalls=0,sellerRevision=1,failSettleOnce=true;
 const active={issuer:ISSUER,subject,state:'verified',isAnonymous:false,emailConfirmed:true,expiresAt:Date.now()+60_000,isActive:async()=>true};
 const FakePayPal=createPayPalCheckoutProvider({mode:'sandbox',returnOrigin:origin,merchant,clientId:'sandbox_test_client',clientSecret:'sandbox_test_secret',
  fetcher:async(url,request)=>{
   providerCalls++;
   const p=new URL(url);assert.equal(p.origin,'https://api-m.sandbox.paypal.com');
   if(p.pathname.endsWith('/token'))return Response.json({access_token:'sandbox_token_for_test'});
   if(p.pathname.endsWith('/orders')){
    const input=JSON.parse(request.body);const unit=input.purchase_units[0];
    assert.match(input.payment_source.paypal.experience_context.return_url,/\/billing\/paypal-return\?order=/);
    assert.deepEqual(unit.amount,{value:'228.80',currency_code:'PLN'});
    v={id:remote,status:'CREATED',purchase_units:[unit],links:[{rel:'approve',href:'https://www.sandbox.paypal.com/checkoutnow?token='+remote}]};
    return Response.json(v);
   }
   if(!p.pathname.endsWith('/capture'))return Response.json(remotePaid??{...v,status:approved?'APPROVED':'CREATED'});
   paymentCalls++;
   assert.equal(approved,true);
   const item={id:capture,status:'COMPLETED',final_capture:true,amount:v.purchase_units[0].amount,create_time:new Date().toISOString()};
   remotePaid={...v,status:'COMPLETED',purchase_units:[{...v.purchase_units[0],payments:{captures:[item]}}]};
   return Response.json(remotePaid);
  }
 });
 try{
  await db.exec('create schema timeax_api; create role anon; create role authenticated; create role service_role;');
  await db.exec(`create schema timeax_core;
   create table timeax_core.identities(id uuid primary key,issuer text,subject text, active boolean);
   create table timeax_core.identity_issuers(issuer text primary key,active boolean);
   create table timeax_core.organizations(id uuid primary key,kind text,state text);
   create table timeax_core.memberships(identity_id uuid,organization_id uuid,state text,role text);`);
  await db.query('insert into timeax_core.identity_issuers values($1,true)',[issuer]);
  const actor=randomUUID();
  await db.query('insert into timeax_core.identities values($1,$2,$3,true)',[actor,issuer,subject]);
  await db.query("insert into timeax_core.organizations values($1,'agency','active')",[org]);
  await db.query("insert into timeax_core.memberships values($1,$2,'active','agency_admin')",[actor,org]);
  await provisionSyntheticBilling(db);
  for(const name of ['owner-seller-profile.sql','paypal-first-purchase.sql'])
   await db.exec(await readFile(new URL('../operator/'+name,import.meta.url),'utf8'));
  await db.exec("insert into timeax_billing_private.seller_profile_revisions(revision,profile) values(1,'{}'),(2,'{}'); set role timeax_checkout_login;");
  const journal=createCheckoutJournal(db), handler=createFirstPurchaseHandler({mode:'sandbox',origin,journal:async(...args)=>{
    if(args[0]==='settle'&&failSettleOnce){failSettleOnce=false;throw Error('Temporary database disconnect');}
    return journal(...args);
   },
   resolveSession:async req=>req.headers.get('cookie')==='fixture-session=yes'?active:null,
   authorizePayer:async(s,id)=>s===active&&id===org?{id,kind:'agency'}:null,
   currentSeller:async()=>({revision:sellerRevision,merchant}),
   providerFor:async(rev,m,mode)=>{assert.equal(rev,1);assert.equal(m,merchant);assert.equal(mode,'sandbox');return FakePayPal;}
  });
  const call=(value,{from=origin,cookie='fixture-session=yes'}={})=>handler(new Request(origin+'/api/timeax/first-purchase',{
   method:'POST',headers:{Origin:from,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(value)
  }));
  const first={action:'create',organizationId:org,baseSeats:30,extras:2,displayGross:22880,autoRenew:false,buyerRevision:1,deliveryEmail:'copy@example.invalid'};
  for(const [args,status] of [
   [[first,{cookie:''}],401],[[first,{from:'https://other.invalid'}],403],[[{...first,organizationId:other}],403],
   [[{...first,displayGross:100}],409],[[{...first,buyerRevision:2}],409],[[{...first,autoRenew:true}],400]
  ])assert.equal((await call(...args)).status,status);
  assert.equal(providerCalls,0);
  const c=await call(first);assert.equal(c.status,200);const o=await c.json();
  assert.equal(o.state,'awaiting-approval');assert.equal(o.gross,22880);assert.equal(o.seats,32);
  assert.equal(o.approvalUrl,'https://www.sandbox.paypal.com/checkoutnow?token='+remote);
  assert.equal(o.captureKey,undefined);assert.equal(o.merchant,undefined);
  assert(!JSON.stringify(o).includes('copy@example.invalid'));
  await db.exec('reset role');
  await db.query("update timeax_core.billing_profiles set revision=2,profile=jsonb_set(profile,'{name}',to_jsonb($2::text)) where organization_id=$1",[org,"Updated Fictional Company"]);
  const snapshots=()=>db.query('select buyer_revision,buyer,delivery_email from timeax_billing_private.purchase_buyer_snapshot');
  const snapshot=(await snapshots()).rows[0];
  assert.equal(snapshot.buyer_revision,1);
  assert.equal(snapshot.buyer.name,'Fictional Example');
  assert.equal(snapshot.delivery_email,'copy@example.invalid');
  await db.exec('set role timeax_checkout_login');
  assert.equal((await (await call(first)).json()).state,'buyer-changed');
  assert.equal((await (await call({...first,buyerRevision:2})).json()).state,'another-order-exists');
  const done={action:'finish',organizationId:org,orderId:o.orderId,providerToken:remote};
  assert.equal((await call({...done,providerToken:'WRONG12345'})).status,409);
  assert.equal((await call(done)).status,409);
  assert.equal(paymentCalls,0);
  approved=true;sellerRevision=2;
  const renewLogin={action:'reconcile',organizationId:org,orderId:o.orderId};
  assert.equal((await call(done)).status,503);
  assert.equal(paymentCalls,1);
  assert.equal((await (await call({action:'summary',organizationId:org})).json()).state,'pending');
  assert.equal((await call(renewLogin,{cookie:''})).status,401);
  assert.equal((await call({...renewLogin,organizationId:other})).status,403);
  const paid=await call(renewLogin);assert.equal(paid.status,200);const receipt=await paid.json();
  assert.deepEqual(await (await call(renewLogin)).json(),receipt);
  assert.equal(receipt.state,'settled');assert.equal(receipt.seats,32);
  assert.deepEqual(await (await call(done)).json(),receipt);
  assert.equal(paymentCalls,1);
  const summary=await (await call({action:'summary',organizationId:org})).json();
  assert.equal(summary.state,'active');assert.equal(summary.seats,32);
  assert.equal((await call({action:'summary',organizationId:other})).status,403);
  await assert.rejects(snapshots(),{code:'42501'});
  await db.exec('reset role');
  assert.deepEqual((await snapshots()).rows,[snapshot]);
 }finally{await db.close();}
});
