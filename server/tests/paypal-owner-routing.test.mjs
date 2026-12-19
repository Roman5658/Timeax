import {provisionSyntheticBilling} from './paypal-billing-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {createAccountAdminHandler,ACCOUNT_ADMIN_ROUTE} from '../lib/account-admin.mjs';
import {ISOLATED_CHECKOUT_ISSUER as ISSUER} from '../lib/paypal-checkout-isolation.mjs';

test('owner can activate an approved Sandbox seller; only newly created orders use it',async()=>{
 const db=new PGlite(),secret='K'.repeat(43),origin='https://owner-fixture.invalid';
 const oldMerchant='FIRSTMERCHANT11',newMerchant='SECONDMERCHANT22',unauthorizedMerchant='OFFLINESELLER33';
 const subject=randomUUID(),identity=randomUUID(),oldOrg=randomUUID(),newOrg=randomUUID();
 const ownerToken=createHash('sha256').update(secret).digest('hex');
 const q=(s,args=[])=>db.query(s,args);
 const admin=createAccountAdminHandler({origin,keySha:ownerToken,lane:{query:async()=>{throw Error('not a general admin operation')}},
  sellerLane:db,sellerRouting:new Map([[1,oldMerchant],[2,newMerchant]]),revoked:()=>{}});
 const run=async(body,{token=secret,from=origin}={})=>{
  const r=await admin(new Request(origin+ACCOUNT_ADMIN_ROUTE,{method:'POST',
   headers:{Origin:from,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}));
  return {status:r.status,body:await r.json()};
 };
 const choose=(expected,revision,opts)=>run({action:'seller-routing-activate',expected,revision},opts);
 const read=()=>run({action:'seller-routing-read'});
 const checkout=async(org,action='create',id=null,data={baseSeats:30,extras:0,gross:21900,useRouting:true,buyerRevision:1,deliveryEmail:''},mode='sandbox')=>
  (await q('select timeax_api.paypal_first_purchase($1,$2,$3,$4,$5,$6,$7,$8) as v',
   [action,mode,'agency',org,id,JSON.stringify(data),ISSUER,subject])).rows[0].v;
 try{
  await db.exec(`create schema timeax_api; create role anon; create role authenticated; create role service_role;
   create schema timeax_core;
   create table timeax_core.identities(id uuid primary key,issuer text,subject text, active boolean);
   create table timeax_core.identity_issuers(issuer text primary key,active boolean);
   create table timeax_core.organizations(id uuid primary key,kind text,state text);
   create table timeax_core.memberships(identity_id uuid,organization_id uuid,state text,role text);`);
  await q('insert into timeax_core.identity_issuers values($1,true)',[ISSUER]);
  await q('insert into timeax_core.identities values($1,$2,$3,true)',[identity,ISSUER,subject]);
  for(const org of [oldOrg,newOrg]){
   await q("insert into timeax_core.organizations values($1,'agency','active')",[org]);
   await q("insert into timeax_core.memberships values($1,$2,'active','agency_admin')",[identity,org]);
  }
  await provisionSyntheticBilling(db);
  for(const name of ['owner-seller-profile.sql','paypal-first-purchase.sql'])
   await db.exec(await readFile(new URL('../operator/'+name,import.meta.url),'utf8'));
  for(const [rev,name,m] of [[1,'First Example Seller',oldMerchant],[2,'Second Example Seller',newMerchant],[3,'Misconfigured Example',unauthorizedMerchant]]){
   await q('insert into timeax_billing_private.seller_profile_revisions(revision,profile) values($1,$2)',[rev,JSON.stringify({legalName:name})]);
   await q('insert into timeax_billing_private.sandbox_paypal_sellers(revision,merchant) values($1,$2)',[rev,m]);
  }
  await db.exec('set role timeax_checkout_login');
  assert.equal((await checkout(oldOrg)).state,'seller-unavailable');
  await assert.rejects(checkout(oldOrg,'create',null,{baseSeats:30,extras:0,gross:21900,useRouting:true,buyerRevision:1,deliveryEmail:''},'live'),{code:'42501'});
  await assert.rejects(q("select timeax_api.owner_seller_profile('sandbox-routing-read',null,null)"),{code:'42501'});
  await db.exec('reset role; set role timeax_owner_seller_login');
  assert.equal((await choose(0,1,{token:'Z'.repeat(43)})).status,401);
  assert.equal((await choose(0,1,{from:'https://other.invalid'})).status,403);
  const initial=await read();assert.equal(initial.status,200);assert.equal(initial.body.active,0);
  assert.deepEqual(initial.body.options.map(o=>o.revision),[2,1]);
  assert(!JSON.stringify(initial.body).includes(newMerchant));
  assert.equal((await choose(0,3)).status,409);
  assert.equal((await run({action:'seller-routing-activate',expected:0,revision:1,merchant:unauthorizedMerchant})).status,400);
  const first=await choose(0,1);assert.equal(first.body.active,1);assert.equal(first.body.generation,1);
  await assert.rejects(q('select * from timeax_billing_private.sandbox_paypal_selection'),{code:'42501'});
  await db.exec('reset role; set role timeax_checkout_login');
  const previous=await checkout(oldOrg);assert.equal(previous.merchant,oldMerchant);
  await db.exec('reset role; set role timeax_owner_seller_login');
  // Storing invoice/seller text creates a profile, not a payment destination.
  const profile={legalName:'Neutral Example Seller',nip:'5260250274',registeredAddress:'Testowa 1',invoiceEmail:'seller@example.invalid',provider:'PayPal Business',invoiceIssuer:'Neutral Example Seller'};
  assert.equal((await run({action:'seller-profile-save',revision:3,profile})).status,200);
  assert.equal((await read()).body.active,1);
  assert.equal((await choose(1,4)).status,409);
  const second=await choose(1,2);assert.equal(second.body.active,2);assert.equal(second.body.generation,2);
  assert.equal((await choose(1,1)).status,409);
  await db.exec('reset role; set role timeax_checkout_login');
  const newer=await checkout(newOrg);assert.equal(newer.merchant,newMerchant);
  assert.equal((await checkout(oldOrg)).merchant,oldMerchant);
  assert.equal((await checkout(oldOrg,'read',previous.orderId,{})).sellerRevision,1);
  await checkout(oldOrg,'attach',previous.orderId,{providerOrder:'VERIFIEDORDER11'});
  await checkout(oldOrg,'claim',previous.orderId,{providerOrder:'VERIFIEDORDER11'});
  const settled=await checkout(oldOrg,'settle',previous.orderId,{
   providerOrder:'VERIFIEDORDER11',capture:'VERIFIEDCAPTURE11',merchant:oldMerchant,gross:21900,currency:'PLN',status:'COMPLETED',final:true,paidAt:new Date().toISOString()
  });
  assert.equal(settled.state,'settled');assert.equal(settled.merchant,oldMerchant);
  assert.equal((await checkout(newOrg,'summary',null,{})).state,'available');
  await db.exec('reset role');
  assert.equal((await q('select count(*)::int as n from timeax_billing_private.sandbox_paypal_selection_history')).rows[0].n,2);
 }finally{await db.close()}
});
