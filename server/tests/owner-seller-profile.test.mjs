import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {administerSellerProfile,ownerSellerSQL} from '../lib/owner-seller-profile.mjs';
const seed={legalName:'Sprzedawca handlowy',nip:'5260250274',registeredAddress:'Testowa 1, Warszawa',invoiceEmail:'faktura@example.invalid',provider:'PayPal Business',invoiceIssuer:'Sprzedawca handlowy'};
test('owner-only RPC persists explicit revisions, rejects stale writes and does not change payment configuration',async()=>{
 const db=new PGlite();
 try{
  await db.exec('create schema timeax_api; create role anon; create role authenticated; create role service_role; create role timeax_account_admin_login; grant usage on schema timeax_api to anon,authenticated,service_role,timeax_account_admin_login;');
  await db.exec(await readFile(new URL('../operator/owner-seller-profile.sql',import.meta.url),'utf8'));
  for(const role of ['anon','authenticated','service_role']){
   await db.exec('set role '+role);
   await assert.rejects(db.query(ownerSellerSQL,['read',null,null]),{code:'42501'});
   await db.exec('reset role');
  }
  await db.exec('set role timeax_account_admin_login');
  await assert.rejects(db.query(ownerSellerSQL,['read',null,null]),{code:'42501'});
  await db.exec('reset role; set role timeax_owner_seller_login');
  await assert.rejects(db.query('select * from timeax_billing_private.seller_profile_revisions'),{code:'42501'});
  const read=()=>administerSellerProfile(db,{action:'seller-profile-read'});
  const save=(revision,profile)=>administerSellerProfile(db,{action:'seller-profile-save',revision,profile});
  assert.deepEqual(await read(),{status:200,body:{revision:0,profile:null}});
  assert.equal((await save(0,{...seed,clientSecret:'do-not-accept'})).status,400);
  assert.equal((await save(0,{...seed,nip:'1111111111'})).status,400);
  assert.equal((await save(0,seed)).body.revision,1);
  assert.equal((await save(0,seed)).status,409);
  assert.equal((await save(1,{...seed,legalName:'Druga firma'})).body.revision,2);
  assert.deepEqual((await read()).body,{revision:2,profile:{...seed,legalName:'Druga firma'}});
  await db.exec('reset role');
  assert.equal((await db.query('select profile from timeax_billing_private.seller_profile_revisions where revision=1')).rows[0].profile.legalName,seed.legalName);
 }finally{await db.close()}
});

test('actual account-admin endpoint denies anonymous and cross-origin reads and writes',async()=>{
 const {createHash}=await import('node:crypto');
 const {createAccountAdminHandler}=await import('../lib/account-admin.mjs');
 const key='a'.repeat(43),calls=[];
 const h=createAccountAdminHandler({origin:'https://test.invalid',keySha:createHash('sha256').update(key).digest('hex'),
  revoked:()=>{},lane:{query:async()=>assert.fail('wrong lane')},sellerLane:{query:async(sql,params)=>{
   calls.push(params);assert.equal(sql,ownerSellerSQL);
   return {rows:[{result:params[0]==='save'?{state:'ready',revision:1,profile:JSON.parse(params[2])}:{state:'ready',revision:0,profile:null}}]};
  }}});
 const request=(body,token=key,origin='https://test.invalid')=>h(new Request('https://test.invalid/api/timeax/account-admin',{
  method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)
 }));
 const save={action:'seller-profile-save',revision:0,profile:seed};
 assert.equal((await request({action:'seller-profile-read'},'')).status,401);
 assert.equal((await request(save,'')).status,401);
 assert.equal((await request(save,key,'https://other.invalid')).status,403);
 assert.equal(calls.length,0);
 assert.equal((await request({action:'seller-profile-read'})).status,200);
 const result=await request(save);
 assert.equal(result.status,200);assert.equal((await result.json()).profile.provider,'PayPal Business');
 assert.match(result.headers.get('cache-control'),/no-store/);
 assert.equal(calls.length,2);
});
