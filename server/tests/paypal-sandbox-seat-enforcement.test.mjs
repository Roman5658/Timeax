import {provisionSyntheticBilling} from './paypal-billing-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {ISOLATED_CHECKOUT_ISSUER} from '../lib/paypal-checkout-isolation.mjs';
import {randomUUID} from 'node:crypto';

test('confirmed sandbox purchase gates the exact company worker writes, not sibling or connected seats',async()=>{
 const db=new PGlite(),issuer='https://rohgpgogsdtiltbocdao.supabase.co/auth/v1',subject=randomUUID(),admin=randomUUID(),sandboxAdmin=randomUUID();
 const agency=randomUUID(),agencySibling=randomUUID(),factory=randomUUID(),factorySibling=randomUUID();
 const fsite=randomUUID(),fsite2=randomUUID(),otherSite=randomUUID();
 const unresolved=randomUUID();
 const q=async(s,params=[])=>db.query(s,params);
 const added=(organization,person=randomUUID())=>q(
  "insert into timeax_core.memberships(organization_id,identity_id,role) values($1,$2,'worker') returning id",[organization,person])
  .then(r=>r.rows[0].id);
 const place=(organization,site,worker,hours=0)=>q(`insert into timeax_core.worksite_membership_grants
  (organization_id,worksite_id,membership_id,valid_from) values($1,$2,$3,clock_timestamp()+make_interval(hours=>$4))`,[organization,site,worker,hours]);
 const end=(id)=>q("update timeax_core.memberships set state='revoked' where id=$1",[id]);
 const journal=async(action,org,kind,id=null,data={},mode='sandbox')=>
  (await q('select timeax_api.paypal_first_purchase($1,$2,$3,$4,$5,$6,$7,$8) as v',
   [action,mode,kind,org,id,JSON.stringify(data),mode==='sandbox'?ISOLATED_CHECKOUT_ISSUER:issuer,subject])).rows[0].v;
 const paid=async(org,kind,extras,tag,mode='sandbox')=>{
  const coupon={sellerRevision:1,merchant:'FIXTURESELLER11',baseSeats:30,extras,gross:21900+490*extras,buyerRevision:1,deliveryEmail:''};
  const order=await journal('create',org,kind,null,coupon,mode);
  const providerOrder='FIXTUREORDER'+tag;
  await journal('attach',org,kind,order.orderId,{providerOrder},mode);
  await journal('claim',org,kind,order.orderId,{providerOrder},mode);
  return journal('settle',org,kind,order.orderId,{
   providerOrder,capture:'CAPTUREFAKE'+tag,merchant:coupon.merchant,gross:coupon.gross,currency:'PLN',status:'COMPLETED',final:true,paidAt:new Date().toISOString()
  },mode);
 };
 try{
  await db.exec(`create schema timeax_api; create role anon; create role authenticated; create role service_role;
   create schema timeax_core;
   create table timeax_core.identities(id uuid primary key,issuer text,subject text, active boolean);
   create table timeax_core.identity_issuers(issuer text primary key,active boolean);
   create table timeax_core.organizations(id uuid primary key,kind text,state text,nip text);
   create table timeax_core.memberships(id uuid primary key default gen_random_uuid(),identity_id uuid,organization_id uuid,
    state text default 'active',role text,unique(organization_id,identity_id));
   create table timeax_core.worksites(id uuid primary key,owner_organization_id uuid,active boolean);
   create table timeax_core.worksite_membership_grants(organization_id uuid,worksite_id uuid,membership_id uuid,
    state text default 'active',valid_from timestamptz not null,valid_until timestamptz,unique(organization_id,worksite_id,membership_id));`);
  await q('insert into timeax_core.identity_issuers values($1,true)',[issuer]);
  await q('insert into timeax_core.identities values($1,$2,$3,true)',[admin,issuer,subject]);
  await q('insert into timeax_core.identity_issuers values($1,true)',[ISOLATED_CHECKOUT_ISSUER]);
  await q('insert into timeax_core.identities values($1,$2,$3,true)',[sandboxAdmin,ISOLATED_CHECKOUT_ISSUER,subject]);
  for(const [org,kind] of [[agency,'agency'],[agencySibling,'agency'],[factory,'factory'],[factorySibling,'factory'],[unresolved,'agency']]){
   await q("insert into timeax_core.organizations values($1,$2,'active','1111111111')",[org,kind]);
   await q("insert into timeax_core.memberships(organization_id,identity_id,role) values($1,$2,$3)",[org,admin,kind+'_admin']);
   await q("insert into timeax_core.memberships(organization_id,identity_id,role) values($1,$2,$3)",[org,sandboxAdmin,kind+'_admin']);
  }
  await q('insert into timeax_core.worksites values($1,$2,true),($3,$2,true),($4,$5,true)',[fsite,factory,fsite2,otherSite,factorySibling]);
  await provisionSyntheticBilling(db);
  for(const name of ['owner-seller-profile.sql','paypal-first-purchase.sql','paypal-sandbox-seat-enforcement.sql'])
   await db.exec(await readFile(new URL('../operator/'+name,import.meta.url),'utf8'));
  await db.exec("insert into timeax_billing_private.seller_profile_revisions(revision,profile) values(1,'{}');");
  await q('insert into timeax_billing_private.sandbox_seat_enforcement(payer_id) values($1),($2),($3)',[agency,factory,unresolved]);

  await assert.rejects(added(agency),{code:'TXS01'});
  assert.equal((await paid(unresolved,'agency',0,'001','live')).state,'settled');
  await assert.rejects(added(unresolved),{code:'TXS01'});
  assert.equal((await paid(agency,'agency',2,'002')).planSeats,32);
  assert.equal((await paid(factory,'factory',0,'003')).planSeats,30);

  const agencyPeople=[];
  for(let n=0;n<32;n++)agencyPeople.push(await added(agency));
  await assert.rejects(added(agency),{code:'TXS02'});
  assert.equal((await journal('summary',agency,'agency')).seatsUsed,32);
  await end(agencyPeople[0]);
  await added(agency);
  await assert.rejects(added(agency),{code:'TXS02'});
  await added(agencySibling);

  // The connected agency worker only consumes an agency seat; two of their own
  // assignments at the same factory must not reserve extra factory capacity.
  await place(agency,fsite,agencyPeople[1]);
  await place(agency,fsite2,agencyPeople[1]);
  const staff=[];
  for(let n=0;n<30;n++){const m=await added(factory);staff.push(m);await place(factory,fsite,m,n===0?48:0);}
  await place(factory,fsite2,staff[0]); // same identity, extra assignment only
  const candidate=await added(factory);
  await assert.rejects(place(factory,fsite,candidate),{code:'TXS02'});
  await end(staff[0]);
  const results=await Promise.allSettled([place(factory,fsite,candidate),added(factory).then(m=>place(factory,fsite2,m))]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.code,'TXS02');
  const capacity=await journal('summary',factory,'factory');
  assert.equal(capacity.seatsUsed,30);
  assert.equal(capacity.seats,30);
  const siblingWorker=await added(factorySibling);
  await place(factorySibling,otherSite,siblingWorker);

  // Expiry stops new seat grants but does not touch earlier records.
  await db.exec("update timeax_billing_private.paypal_purchased_term set starts_at=now()-interval '2 months',ends_at=now()-interval '1 month' where provider_capture='CAPTUREFAKE002';");
  const existing=(await q("select count(*)::int as v from timeax_core.memberships where organization_id=$1 and role='worker' and state='active'",[agency])).rows[0].v;
  assert.equal(existing,32);
  await assert.rejects(added(agency),{code:'TXS01'});
  await db.exec('set role timeax_checkout_login');
  await assert.rejects(q('select payer_id from timeax_billing_private.sandbox_seat_enforcement'),{code:'42501'});
 }finally{await db.close()}
});
