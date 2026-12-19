import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

test('workspace cutover policy distinguishes two existing staff from an exact test exemption',async(t)=>{
 const db=new PGlite(), trial=randomUUID(), roman=randomUUID(), liveOnly=randomUUID(), outside=randomUUID();
 const sharedPerson=randomUUID(), issuer='https://invalid.example/auth/v1';
 const at=(day,hour='08')=>`2026-12-${day}T${hour}:00:00Z`;
 const q=(s,p=[])=>db.query(s,p);
 const decide=async(w,a,n,from=null,until=null)=>(await q(
  'select timeax_billing_private.sandbox_activity_decision($1,$2,$3,$4,$5) as v',[w,a,n,from,until])).rows[0].v;
 try {
  await db.exec(`create schema timeax_api; create role anon; create role authenticated; create role service_role;
   create schema timeax_core;
   create table timeax_core.organizations(id uuid primary key,kind text,state text,nip text);
   create table timeax_core.identities(id uuid primary key,issuer text,subject text, active boolean);
   create table timeax_core.identity_issuers(issuer text primary key,active boolean);
   create table timeax_core.memberships(id uuid primary key default gen_random_uuid(),identity_id uuid,organization_id uuid,
    state text default 'active',role text,unique(organization_id,identity_id));
   create table timeax_core.worksites(id uuid primary key,owner_organization_id uuid,active boolean);
   create table timeax_core.worksite_membership_grants(organization_id uuid,worksite_id uuid,membership_id uuid,
     state text,valid_from timestamptz,valid_until timestamptz);`);
  for(const w of [roman,trial,liveOnly,outside]){
   await q("insert into timeax_core.organizations values($1,'agency','active','1111111111')",[w]);
   await q("insert into timeax_core.memberships(identity_id,organization_id,role) values($1,$3,'worker'),($2,$3,'worker')",[sharedPerson,randomUUID(),w]);
  }
  for(const f of ['owner-seller-profile.sql','paypal-first-purchase.sql','paypal-sandbox-activity-cutover.sql'])
   await db.exec(await readFile(new URL('../operator/'+f,import.meta.url),'utf8'));
  await q('insert into timeax_billing_private.sandbox_activity_policy values($1,$4,null,null,true),($2,$4,$5,$6,false),($3,$4,null,null,false)',
   [roman,trial,liveOnly,at('19'),at('08'),at('22')]);
  const settle=async(w,mode,cap,from,until)=>{
   const id=randomUUID();
   await q(`insert into timeax_billing_private.paypal_first_purchase(order_id,mode,payer_kind,payer_id,seller_revision,merchant,base_seats,extras,gross,lifecycle)
    values($1,$2,'agency',$3,1,'FIXTURESELLER11',30,0,21900,'settled')`,[id,mode,w]);
   await q('insert into timeax_billing_private.paypal_purchased_term values($1,$2,$3,30,$4,$5,$4)',[id,mode,cap,from,until]);
  };
  await q("insert into timeax_billing_private.seller_profile_revisions(revision,profile) values(1,'{}')");
  await settle(liveOnly,'live','LIVEFIXTURE11',at('23'),at('31'));
  await settle(trial,'sandbox','TESTFIXTURE11',at('25'),at('31'));

  await t.test('both already have two seats; same NIP and shared worker do not carry the free exception',async()=>{
   const r=await q("select count(*)::int as v from timeax_core.memberships where organization_id in($1,$2) group by organization_id",[trial,roman]);
   assert.deepEqual(r.rows.map(x=>x.v),[2,2]);
   for(const action of ['start','manual','timesheet']){
    assert.equal(await decide(roman,action,at('23'),at('22','10'),at('22','12')),'allow');
    assert.equal(await decide(trial,action,at('23'),at('22','10'),at('22','12')),'billing_required');
   }
   assert.equal(await decide(outside,'start',at('23')),'not_enforced');
   assert.equal(await decide(liveOnly,'start',at('23')),'billing_required');
  });
  await t.test('exact trial boundary and closure of existing shifts do not unlock unpaid activity',async()=>{
   assert.equal(await decide(trial,'start',at('21','23')),'allow');
   assert.equal(await decide(trial,'start',at('22')),'billing_required');
   assert.equal(await decide(trial,'finish',at('22'),at('22','06'),at('22')),'allow');
   assert.equal(await decide(trial,'finish',at('22','11'),at('22','06'),at('22','11')),'close_private_review');
   assert.equal(await decide(trial,'finish',at('22','11'),at('22','09'),at('22','11')),'close_private_unpaid');
   assert.equal(await decide(roman,'finish',at('22','11'),at('22','09'),at('22','11')),'allow');
   assert.equal(await decide(liveOnly,'finish',at('19','11'),at('19','06'),at('19','11')),'close_private_review');
   assert.equal(await decide(trial,'projection',at('23'),at('22','06'),at('22','11')),'billing_required');
  });
  await t.test('historical coverage is distinct from new issuance; restart does not expose the gap',async()=>{
   assert.equal(await decide(trial,'projection',at('23'),at('21','06'),at('21','11')),'allow');
   assert.equal(await decide(trial,'timesheet',at('23'),at('21','06'),at('21','11')),'billing_required');
   assert.equal(await decide(trial,'start',at('25')),'allow');
   assert.equal(await decide(trial,'projection',at('26'),at('23','06'),at('23','11')),'billing_required');
   assert.equal(await decide(trial,'manual',at('26'),at('23','06'),at('23','11')),'billing_required');
   assert.equal(await decide(trial,'timesheet',at('26'),at('25','08'),at('25','11')),'allow');
   assert.equal(await decide(trial,'timesheet',at('26'),at('21','08'),at('25','11')),'billing_required');
   assert.equal(await decide(trial,'start',at('31')),'billing_required');
  });
  await t.test('checkout role cannot classify or mutate an exception',async()=>{
   await db.exec('set role timeax_checkout_login');
   await assert.rejects(decide(roman,'start',at('23')),{code:'42501'});
   await assert.rejects(q('update timeax_billing_private.sandbox_activity_policy set test_exception=true'),{code:'42501'});
   await db.exec('reset role');
  });
 }finally {await db.close();}
});
