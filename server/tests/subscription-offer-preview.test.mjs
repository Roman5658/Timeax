import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createAccountAdminHandler} from '../lib/account-admin.mjs';
import {createOfferService,createSubscriptionOfferHandler,OFFER_SQL,OFFER_ROLE,OFFER_RPC} from '../lib/subscription-offer.server.mjs';
import {extraSeatGross,netFromGross,packageTotal,parseGross,promotionalGross,subscriptionTrialDays,standardPackages} from '../../src/modules/subscriptions/domain/package-pricing.ts';

import {isApprovedRpcOwner} from '../lib/scoped-pg.mjs';

const origin='https://timeax.pl';
const [agency,sibling,factory,ab,fb,wb]=[1,2,3,4,5,6].map(i=>`00000000-0000-0000-0000-00000000000${i}`);
const newer='00000000-0000-0000-0000-000000000007';
const key='q'.repeat(43),hash=createHash('sha256').update(key).digest('hex');
test('hosted DB preflight permits the quote RPC only on its dedicated lane',()=>{
 assert.equal(isApprovedRpcOwner(OFFER_RPC,'postgres',OFFER_ROLE),true);
 assert.equal(isApprovedRpcOwner(OFFER_RPC,'postgres','timeax_account_admin_login'),false);
 assert.equal(isApprovedRpcOwner(OFFER_RPC,'unexpected',OFFER_ROLE),false);
 assert.equal(isApprovedRpcOwner('timeax_core.subscription_pilot_event(text,uuid,text,uuid,uuid,uuid)','postgres',OFFER_ROLE),false);
});
test('six fixed VAT-inclusive tiers, each with a maximum of three extras',()=>{
 assert.deepEqual(standardPackages.map(p=>p.seats),[30,50,100,200,500,1000]);
 assert.deepEqual(standardPackages.map(p=>p.gross),[21900,33900,59900,104900,229900,399900]);
 for(const p of standardPackages){
  assert.deepEqual(packageTotal(p,0),{seats:p.seats,gross:p.gross});
  assert.deepEqual(packageTotal(p,3),{seats:p.seats+3,gross:p.gross+3*extraSeatGross});
  for(const n of [-1,0.5,4,NaN])assert.throws(()=>packageTotal(p,n),RangeError);
 }
 assert.equal(netFromGross(59900),48699);
 assert.equal(parseGross('1,01'),101);assert.equal(parseGross(' 1234.56 '),123456);
 for(const v of ['', '0','-1','1,009','1e3','1 234,56','1000000.01'])assert.equal(parseGross(v),null);
});
test('discounted gross is valid for exactly three paid months, not the free trial',()=>{
 assert.equal(subscriptionTrialDays,14);
 assert.deepEqual([0,1,2,3,4].map(n=>promotionalGross(11547,50,n)),[5774,5774,5774,11547,11547]);
 for(const n of [0,100,2.5,-1])assert.throws(()=>promotionalGross(9900,n,0),RangeError);
});
test('owner admin → real quote SQL → scoped customer cabinet; no checkout, stale overwrite or cross-branch read',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
  CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text DEFAULT 'active',nip text);
  CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
  CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
  CREATE TABLE timeax_core.memberships(organization_id uuid,identity_id uuid,role text,state text DEFAULT 'active');
  INSERT INTO timeax_core.organizations(id,kind,nip) VALUES('${agency}','agency','123'),('${sibling}','agency','123'),('${factory}','factory','456');
  INSERT INTO timeax_core.identity_issuers(issuer) VALUES('${ISSUER}');
  INSERT INTO timeax_core.identities VALUES('${ab}','${ISSUER}','${ab}',true),('${fb}','${ISSUER}','${fb}',true),('${wb}','${ISSUER}','${wb}',true);
  INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES
   ('${agency}','${ab}','agency_admin'),('${agency}','${wb}','worker'),('${factory}','${fb}','factory_admin');
 `);
 await db.exec(await readFile(new URL('../operator/subscription-offer-preview.sql',import.meta.url),'utf8'));
 await db.query("INSERT INTO timeax_core.organizations(id,kind) VALUES($1,'agency')",[newer]);
 await db.query("INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES($1,$2,'agency_admin')",[newer,ab]);
 await db.exec('SET SESSION AUTHORIZATION timeax_subscription_offer_login');
 const lane={query:(sql,args)=>{assert.equal(sql,OFFER_SQL);return db.query(sql,args)}};
 const service=createOfferService(lane);
 const owner=createAccountAdminHandler({origin,keySha:hash,revoked:()=>assert.fail(),lane:{query:()=>assert.fail()},subscriptionOffers:service});
 const call=(action,id,body={},token=key,from=origin)=>owner(new Request(origin+'/api/timeax/account-admin',{
  method:'POST',headers:{origin:from,authorization:'Bearer '+token,'content-type':'application/json'},
  body:JSON.stringify({action:'subscription-offer-'+action,id,...body}),
 }));
 const actor=sub=>({issuer:ISSUER,subject:sub,state:'verified',isAnonymous:false,emailConfirmed:true,isActive:async()=>true,expiresAt:Date.now()+60_000});
 const cabinet=(id,session,init)=>createSubscriptionOfferHandler({origin,service,resolveSession:async()=>session})(
  new Request(origin+'/api/subscription-offer/'+id,init));
 const proposal={gross:199900,seats:1200,revision:0};
 assert.equal((await call('save',agency,proposal,'x'.repeat(43))).status,401);
 assert.equal((await call('save',agency,proposal,key,'https://different.test')).status,403);
 assert.equal((await call('save',agency,{...proposal,gross:0})).status,400);
 assert.equal((await call('save',agency,{...proposal,charge:true})).status,400);
 assert.deepEqual(await (await call('read',agency)).json(),{organizationId:agency,revision:0,offer:null,freeRevision:0,freePeriod:null,discount:null,trial:null});
 assert.deepEqual(await (await call('save',agency,proposal)).json(),{organizationId:agency,revision:1,offer:{gross:199900,seats:1200,revision:1},freeRevision:0,freePeriod:null,discount:null,trial:null});
 assert.equal((await call('save',agency,proposal)).status,409);
 assert.equal((await call('save',factory,{gross:350000,seats:2400,revision:0})).status,200);
 assert.equal((await cabinet(agency,actor(ab),{method:'POST'})).status,405);
 assert.equal((await cabinet(agency,actor(ab),{headers:{'x-role':'agency_admin'}})).status,403);
 assert.equal((await cabinet(agency,undefined)).status,401);
 assert.equal((await cabinet(agency,actor(wb))).status,403);
 assert.equal((await cabinet(sibling,actor(ab))).status,403);
 assert.equal((await cabinet(factory,actor(ab))).status,403);
 assert.equal((await cabinet(agency,actor(fb))).status,403);
 const customer=await cabinet(factory,actor(fb));
 assert.match(customer.headers.get('cache-control'),/no-store/);
 assert.equal((await customer.json()).offer.gross,350000);
 assert.equal((await (await cabinet(agency,actor(ab))).json()).offer.gross,199900);
 assert.equal((await (await call('read',sibling)).json()).offer,null);
 assert.equal((await call('withdraw',agency,{revision:1})).status,200);
 assert.equal((await (await cabinet(agency,actor(ab))).json()).offer,null);
 assert.equal((await call('save',agency,proposal)).status,409);
 assert.equal((await call('discount-save',newer,{percent:50,revision:0})).status,400);
 assert.equal((await call('free-grant',newer,{days:30,revision:0},'x'.repeat(43))).status,401);
 for(const days of [0,366,1.5,'30'])assert.equal((await call('free-grant',newer,{days,revision:0})).status,400);
 const saved=await (await call('free-grant',newer,{days:30,revision:0})).json();
 assert.equal(saved.freePeriod.days,30);
 assert.equal(saved.freeRevision,1);
 assert.equal(saved.offer,null);
 assert.equal((await call('free-grant',newer,{days:30,revision:0})).status,409);
 assert.equal((await cabinet(newer,actor(fb))).status,403);
 const intro=await (await cabinet(newer,actor(ab))).json();
 assert.equal(intro.discount,null);
 assert.equal(intro.trial.active,true);
 assert.equal(Date.parse(intro.trial.endsAt)-Date.parse(intro.trial.startsAt),14*86400000);
 assert.equal(intro.freePeriod.startsAt,intro.trial.endsAt);
 assert.equal(Date.parse(intro.freePeriod.endsAt)-Date.parse(intro.freePeriod.startsAt),30*86400000);
 await db.exec("SET SESSION AUTHORIZATION postgres; INSERT INTO timeax_core.subscription_pilot_config(opened_at) VALUES(now()-interval '1 minute');");
 const ap=async action=>(await db.query("SELECT timeax_core.subscription_pilot_event($1,$2,'1234567890',$3,$4,$5) AS ok",[action,newer,sibling,ab,fb])).rows[0].ok;
 assert.equal(await ap('reserve'),true);
 await db.exec('SET SESSION AUTHORIZATION timeax_subscription_offer_login');
 assert.deepEqual((await (await cabinet(newer,actor(ab))).json()).discount,{percent:50,paidMonths:3});
 assert.equal((await (await cabinet(agency,actor(ab))).json()).discount,null);
 await db.exec('SET SESSION AUTHORIZATION postgres');
 assert.equal(await ap('settle'),true);
 await db.exec('SET SESSION AUTHORIZATION timeax_subscription_offer_login');
 assert.deepEqual((await (await cabinet(newer,actor(ab))).json()).discount,{percent:50,paidMonths:2});
 assert.equal((await (await cabinet(agency,actor(ab))).json()).trial,null);
 assert.equal((await (await cabinet(agency,actor(ab))).json()).freePeriod,null);
 const extended=await (await call('free-grant',newer,{days:7,revision:1})).json();
 assert.equal(extended.freePeriod.startsAt,intro.freePeriod.endsAt);
 assert.deepEqual(extended.discount,{percent:50,paidMonths:2});
 await db.exec('SET SESSION AUTHORIZATION authenticated');
 await assert.rejects(db.query(OFFER_SQL,['read',agency,null,null,null,null,null,null]),{code:'42501'});
 await assert.rejects(db.query('SELECT gross_grosz FROM timeax_core.subscription_offer_drafts'),{code:'42501'});
 await db.exec('SET SESSION AUTHORIZATION postgres');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM timeax_core.subscription_offer_audit')).rows[0].n,3);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM timeax_core.subscription_free_grants')).rows[0].n,2);
 // The access-independent clock can expire, and editing an organization cannot reset it.
 await db.query("UPDATE timeax_core.subscription_trials SET starts_at=statement_timestamp()-interval '336 hours 1 second', ends_at=statement_timestamp()-interval '1 second' WHERE organization_id=$1",[newer]);
 await db.query("UPDATE timeax_core.organizations SET nip='789' WHERE id=$1",[newer]);
 await db.exec('SET SESSION AUTHORIZATION timeax_subscription_offer_login');
 assert.equal((await (await cabinet(newer,actor(ab))).json()).trial.active,false);
});

test('pilot allocator: ten exact clients, test and prelaunch accounts do not count, retries do not consume months',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
  CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text DEFAULT 'active');
 `);
 await db.exec(await readFile(new URL('../operator/subscription-offer-preview.sql',import.meta.url),'utf8'));
 const id=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const nip=i=>String(1000000000+i);
 for(const [i,kind] of [[14,'agency'],[15,'agency'],[16,'worker']]) await db.query("INSERT INTO timeax_core.organizations(id,kind) VALUES($1,$2)",[id(i),kind]);
 const event=async(action,org,company=org,attempt=id(org+100),cycle=null,payment=null)=>
  (await db.query('SELECT timeax_core.subscription_pilot_event($1,$2,$3,$4,$5,$6) AS ok',
   [action,id(org),nip(company),attempt,cycle,payment])).rows[0].ok;
 assert.equal(await event('reserve',14),false);
 await db.exec("INSERT INTO timeax_core.subscription_pilot_config(opened_at) VALUES(now())");
 for(let i=1;i<=13;i++)await db.query("INSERT INTO timeax_core.organizations(id,kind) VALUES($1,'agency')",[id(i)]);
 await db.query("INSERT INTO timeax_core.organizations(id,kind) VALUES($1,'factory')",[id(17)]);
 await db.query("INSERT INTO timeax_core.subscription_pilot_exclusions(organization_id,reason) VALUES($1,'test')",[id(17)]);
 assert.equal(await event('reserve',14),false);
 assert.equal(await event('reserve',16),false);
 assert.equal(await event('reserve',17),false);
 assert.deepEqual(await Promise.all(Array.from({length:11},(_,i)=>event('reserve',i+1))),[...Array(10).fill(true),false]);
 assert.equal(await event('reserve',1),true);
 assert.equal(await event('reserve',12,1),false);
 assert.equal(await event('reserve',1,12),false);
 assert.equal(await event('release',10,10,id(999)),false);
 assert.equal(await event('release',10),true);
 assert.equal(await event('settle',10,10,id(110),id(190),id(390)),false);
 assert.equal(await event('reserve',11),true);
 assert.equal(await event('settle',1,1,id(999),id(201),id(301)),false);
 assert.equal(await event('settle',1,1,id(101),id(201),id(301)),true);
 assert.equal(await event('settle',1,1,id(101),id(201),id(301)),true);
 assert.equal(await event('settle',1,1,id(101),id(202),id(301)),false);
 assert.equal(await event('settle',2,2,id(102),id(201),id(399)),false);
 assert.equal(await event('release',1),false);
 assert.equal(await event('settle',1,1,id(401),id(202),id(302)),true);
 assert.equal(await event('settle',1,1,id(402),id(203),id(303)),true);
 assert.equal(await event('settle',1,1,id(403),id(204),id(304)),false);
 assert.equal(await event('reserve',1),false);
 await db.query("DELETE FROM timeax_core.organizations WHERE id=$1",[id(1)]);
 assert.equal(await event('reserve',12,1),false);
 assert.equal(await event('reserve',13),false);
 await db.exec('SET SESSION AUTHORIZATION timeax_subscription_offer_login');
 await assert.rejects(event('reserve',13),{code:'42501'});
});
