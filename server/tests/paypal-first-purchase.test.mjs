import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID} from 'node:crypto';

test('private purchase journal pins quote and records exactly one approved term per capture',async()=>{
 const db=new PGlite();
 const payer=randomUUID(), other=randomUUID();
 const quote={sellerRevision:1,merchant:'MERCHANT123',baseSeats:30,extras:2,gross:22880};
 const op=async(action,{mode='sandbox',kind='agency',org=payer,id=null,data={}}={})=>
  (await db.query('select timeax_api.paypal_first_purchase($1,$2,$3,$4,$5,$6) as result',
     [action,mode,kind,org,id,JSON.stringify(data)])).rows[0].result;
 try{
  await db.exec('create schema timeax_api; create role anon; create role authenticated; create role service_role; grant usage on schema timeax_api to anon,authenticated,service_role;');
  for(const name of ['owner-seller-profile.sql','paypal-first-purchase.sql'])
   await db.exec(await readFile(new URL('../operator/'+name,import.meta.url),'utf8'));
  await db.exec("insert into timeax_billing_private.seller_profile_revisions(revision,profile) values(1,'{}'),(2,'{}');");
  for(const role of ['anon','authenticated','service_role','timeax_owner_seller_login']){
   await db.exec('set role '+role);
   await assert.rejects(op('create',{data:quote}),{code:'42501'});
   await db.exec('reset role');
  }
  await db.exec('set role timeax_checkout_login');
  await assert.rejects(db.query('select * from timeax_billing_private.paypal_first_purchase'),{code:'42501'});
  await assert.rejects(op('create',{data:{...quote,gross:1}}),{code:'23514'});
  const o=await op('create',{data:quote});
  assert.equal(o.state,'quoted'); assert.notEqual(o.createKey,o.captureKey);assert.equal(o.planSeats,32);
  assert.deepEqual(await op('create',{data:quote}),o);
  assert.equal((await op('create',{data:{...quote,sellerRevision:2}})).state,'another-order-exists');
  const id=o.orderId;
  assert.equal((await op('read',{org:other,id})).state,'not-found');
  assert.equal((await op('read',{kind:'factory',id})).state,'not-found');
  assert.equal((await op('read',{mode:'live',id})).state,'not-found');
  const settled={providerOrder:'ORDER123ABC',capture:'CAPTURE123ABC',merchant:quote.merchant,gross:quote.gross,currency:'PLN',status:'COMPLETED',final:true,paidAt:new Date().toISOString()};
  await assert.rejects(op('settle',{id,data:settled}),{code:'22023'});
  assert.equal((await op('attach',{id,data:settled})).state,'awaiting-approval');
  await assert.rejects(op('attach',{id,data:{providerOrder:'OTHER12345'}}),{code:'22023'});
  for(const fields of [{merchant:'WRONG12345'},{status:'APPROVED'},{gross:quote.gross+1},{currency:'USD'},{final:false}])
   await assert.rejects(op('settle',{id,data:{...settled,...fields}}),{code:'22023'});
  const result=await op('settle',{id,data:settled});
  assert.equal(result.state,'settled');assert.equal(result.planSeats,32);assert.ok(result.endsAt>result.startsAt);
  assert.deepEqual(await op('settle',{id,data:settled}),result);
  await assert.rejects(op('settle',{id,data:{...settled,capture:'CAPTURE456ABC'}}),{code:'22023'});
  const o2=await op('create',{org:other,data:quote});
  await op('attach',{org:other,id:o2.orderId,data:{providerOrder:'ORDER456ABC'}});
  await assert.rejects(op('settle',{org:other,id:o2.orderId,data:{...settled,providerOrder:'ORDER456ABC'}}),{code:'23505'});
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int as n from timeax_billing_private.paypal_purchased_term')).rows[0].n,1);
 }finally{await db.close()}
});
