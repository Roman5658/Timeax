import {provisionSyntheticBilling} from './paypal-billing-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {ISOLATED_CHECKOUT_ISSUER as ISSUER} from '../lib/paypal-checkout-isolation.mjs';
import {createCheckoutJournal,createFirstPurchaseHandler} from '../lib/paypal-first-purchase.mjs';

for (const kind of ['agency','factory']) test(`${kind}: failed repurchase grants nothing; paid repurchase keeps the original merchant and gap`,async()=>{
 const db=new PGlite(),organizationId=randomUUID(),subject=randomUUID(),actorId=randomUUID();
 const origin='https://timeax-fixture.invalid', oldMerchant='FIRSTMERCHANT11', newMerchant='SECONDMERCHANT22';
 const actor={issuer:ISSUER,subject,state:'verified',isAnonymous:false,emailConfirmed:true,isActive:async()=>true,expiresAt:Date.now()+60_000};
 const created=[], completed=new Map(), ready=new Set(), calls=[];
 const providerFor=async(revision,merchant,mode)=>{
  assert.equal(merchant,revision===1?oldMerchant:newMerchant);
  assert.equal(mode,'sandbox');calls.push({revision,merchant});
  function approval(id){return {id,approvalUrl:'https://www.sandbox.paypal.com/checkoutnow?token='+id};}
  return {mode,
   create:async(o)=>{const id='ORDERFIXTURE'+(created.length+1); created.push({id,merchant,revision,workspace:o.organizationId});return approval(id);},
   getApproval:async(o)=>approval(o.providerOrder),
   inspectCompleted:async(o)=>completed.get(o.providerOrder),
   confirm:async(o,{beforeCapture})=>{
    if(completed.has(o.providerOrder))return completed.get(o.providerOrder);
    if(!ready.has(o.providerOrder)||!await beforeCapture())return null;
    const settlement={providerOrder:o.providerOrder,capture:o.providerOrder.replace('ORDER','CAPTURE'),merchant,
     gross:o.gross,currency:'PLN',status:'COMPLETED',final:true,paidAt:new Date().toISOString()};
    completed.set(o.providerOrder,settlement);
    return settlement;
   }
  };
 };
 const query=(s,p=[])=>db.query(s,p);
 try{
  await db.exec(`create schema timeax_api; create role anon; create role authenticated; create role service_role;
   create schema timeax_core;
   create table timeax_core.identities(id uuid primary key,issuer text,subject text, active boolean);
   create table timeax_core.identity_issuers(issuer text primary key,active boolean);
   create table timeax_core.organizations(id uuid primary key,kind text,state text);
   create table timeax_core.memberships(identity_id uuid,organization_id uuid,state text,role text);`);
  await query('insert into timeax_core.identity_issuers values($1,true)',[ISSUER]);
  await query('insert into timeax_core.identities values($1,$2,$3,true)',[actorId,ISSUER,subject]);
  await query("insert into timeax_core.organizations values($1,$2,'active')",[organizationId,kind]);
  await query("insert into timeax_core.memberships values($1,$2,'active',$3)",[actorId,organizationId,kind+'_admin']);
  await provisionSyntheticBilling(db);
  for(const name of ['owner-seller-profile.sql','paypal-first-purchase.sql'])
   await db.exec(await readFile(new URL('../operator/'+name,import.meta.url),'utf8'));
  await db.exec("insert into timeax_billing_private.seller_profile_revisions(revision,profile) values(1,'{}'),(2,'{}')");
  await query("insert into timeax_billing_private.sandbox_paypal_sellers(revision,merchant) values(1,$1),(2,$2)",[oldMerchant,newMerchant]);
  const switchTo=async(expected,revision)=>{
   await db.exec('set role timeax_owner_seller_login');
   try{
    await query("select timeax_api.owner_seller_profile('sandbox-routing-activate',$1,$2)",[expected,JSON.stringify({revision,merchant:revision===1?oldMerchant:newMerchant})]);
   }finally{await db.exec('reset role');}
  };
  await switchTo(0,1);
  const journal=createCheckoutJournal(db), handler=createFirstPurchaseHandler({mode:'sandbox',origin,useSandboxRouting:true,
   journal,resolveSession:async()=>actor,
   authorizePayer:async(s,id)=>s===actor&&id===organizationId?{id,kind}:null,
   currentSeller:async()=>{throw Error('Use trusted seller routing');},providerFor
  });
  const call=async(action,args={})=>{
   const r=await handler(new Request(origin+'/api/timeax/first-purchase',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action,organizationId,...args})}));
   return {status:r.status,...await r.json()};
  };
  const make=()=>call('create',{baseSeats:30,extras:0,displayGross:21900,autoRenew:false,buyerRevision:1,deliveryEmail:''});
  const summary=()=>call('summary');
  const finish=(o)=>call('finish',{orderId:o.orderId,providerToken:new URL(o.approvalUrl).searchParams.get('token')});
  const markReady=o=>ready.add(new URL(o.approvalUrl).searchParams.get('token'));
  const termCount=async()=>(await query('select count(*)::int as v from timeax_billing_private.paypal_purchased_term')).rows[0].v;

  const first=await make();assert.equal(first.state,'awaiting-approval');markReady(first);
  assert.equal((await finish(first)).state,'settled');
  assert.equal((await make()).state,'plan-active');
  assert.equal(created.length,1);assert.equal(await termCount(),1);

  // The SQL fixture elapses time; production terms and receipts are not edited.
  await query(`update timeax_billing_private.paypal_purchased_term set
    starts_at=clock_timestamp()-interval '2 months',ends_at=clock_timestamp()-interval '3 days' where order_id=$1`,[first.orderId]);
  const old=await call('status',{orderId:first.orderId});
  assert.equal((await summary()).state,'expired');

  await switchTo(1,2);
  const failed=await make();assert.notEqual(failed.orderId,first.orderId);
  assert.equal(failed.state,'awaiting-approval');
  assert.equal((await finish(failed)).state,'not-confirmed');
  assert.equal((await call('cancel',{orderId:failed.orderId})).state,'cancelled');
  assert.equal(await termCount(),1);
  assert.equal((await query('select count(*)::int as v from timeax_billing_private.purchase_buyer_snapshot where order_id=$1',[failed.orderId])).rows[0].v,0);
  assert.equal((await summary()).state,'expired');

  const next=await make();assert.equal(next.state,'awaiting-approval');assert.notEqual(next.orderId,failed.orderId);markReady(next);
  const renewed=await finish(next);assert.equal(renewed.state,'settled');
  assert(Date.parse(renewed.startsAt)-Date.parse(old.endsAt)>2*86400000);
  assert.equal((await summary()).startsAt,renewed.startsAt);
  assert.equal((await call('reconcile',{orderId:first.orderId})).startsAt,old.startsAt);
  assert.deepEqual(await call('status',{orderId:first.orderId}),old);
  assert.deepEqual(await finish(next),renewed);
  assert.equal(await termCount(),2);
  assert.equal((await query('select delivery_email from timeax_billing_private.purchase_buyer_snapshot where order_id=$1',[next.orderId])).rows[0].delivery_email,'accounts@example.invalid');
  assert.equal(completed.size,2);
  assert.deepEqual(created.map(o=>[o.workspace,o.revision,o.merchant]),
   [[organizationId,1,oldMerchant],[organizationId,2,newMerchant],[organizationId,2,newMerchant]]);
  assert(calls.some(o=>o.revision===1&&o.merchant===oldMerchant));
 }finally{await db.close();}
});
