import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createPrivateCompanyOffers} from '../../tools/subscription-pilot/private-company-offers.mjs';
import {renewalPreview} from '../../src/modules/subscriptions/domain/renewal-preview.mjs';

const schema=await readFile(new URL('../../tools/subscription-pilot/private-company-offers.sql',import.meta.url),'utf8');
const uuid=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const company=n=>({companyId:uuid(n),workspaceId:uuid(100+n),subject:uuid(200+n),email:'owner'+n+'@example.test',emailVerified:true,
 firstCanonicalRegistration:true,primary:true,testAccount:false,approved:true,kind:'agency',role:'agency_admin'});
const now=Date.parse('2026-12-18T18:00:00Z');
const month=30*24*60*60*1000;
async function setup(t,clock=()=>now){
 const db=new PGlite(); t.after(()=>db.close());
 await db.exec(schema);
 return {db,offers:createPrivateCompanyOffers({db,secret:Buffer.alloc(32,42),now:clock})};
}

test('skips workers, unverified emails, non-primary locations, test accounts and unapproved registrations',async t=>{
 const {db,offers}=await setup(t);
 for(const override of [{role:'worker'},{emailVerified:false},{primary:false},{testAccount:true},{approved:false},{firstCanonicalRegistration:false}, {email:' '}]){
  assert.deepEqual(await offers.issue({...company(1),...override}),{state:'ineligible'});
 }
 assert.equal((await db.query('SELECT count(*)::int AS n FROM timeax_promo_rehearsal.offers')).rows[0].n,0);
 assert.equal((await offers.issue({...company(1),kind:'factory',role:'factory_admin'})).slot,1);
});

test('one slot per canonical legal company and workspace, no slot eleven, and no raw email or code in ledger',async t=>{
 const {db,offers}=await setup(t);
 const first=await offers.issue(company(1));
 assert.equal(first.slot,1);
 assert.deepEqual(await offers.issue({...company(1),workspaceId:uuid(999)}),{state:'already-issued'});
 assert.deepEqual(await offers.issue({...company(2),workspaceId:company(1).workspaceId}),{state:'already-issued'});
 const many=await Promise.all(Array.from({length:11},(_,i)=>offers.issue(company(i+2))));
 assert.equal(many.filter(r=>r.state==='issued').length,9);
 assert.equal(many.filter(r=>r.state==='closed').length,2);
 assert.deepEqual(await offers.issue(company(13)),{state:'closed'});
 const rows=(await db.query('SELECT * FROM timeax_promo_rehearsal.offers ORDER BY slot')).rows;
 assert.deepEqual(rows.map(r=>r.slot),[1,2,3,4,5,6,7,8,9,10]);
 assert(!JSON.stringify(rows).includes(first.code));
 assert(!JSON.stringify(rows).includes(company(1).email));
});

test('binds exact workspace, legal company, recipient and verified email; replay is idempotent and expiry never recycles slots',async t=>{
 let clock=now;
 const {db,offers}=await setup(t,()=>clock);
 const s=company(1),first=await offers.issue(s);
 for(const bad of [{workspaceId:company(2).workspaceId},{subject:company(2).subject},{companyId:company(2).companyId},
   {email:'outside@example.test'},{emailVerified:false},{role:'worker'}]){
  assert.deepEqual(await offers.redeem({...s,...bad},first.code),{state:'invalid'});
 }
 assert.deepEqual(await offers.redeem(s,first.code.slice(1)),{state:'invalid'});
 assert.deepEqual(await offers.inspect(s,first.code),{state:'eligible',percent:50,paidMonths:3});
 assert.deepEqual(await offers.inspect(company(2),first.code),{state:'invalid'});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM timeax_promo_rehearsal.offers WHERE redeemed_at IS NOT NULL')).rows[0].n,0);
 const claim={state:'accepted',percent:50,paidMonths:3};
 assert.deepEqual(await offers.redeem({...s,email:' '+s.email.toUpperCase()+' '},first.code),claim);
 const second=await offers.issue(company(2));
 clock+=month;
 assert.deepEqual(await offers.inspect(company(2),second.code),{state:'invalid'});
 assert.deepEqual(await offers.redeem(company(2),second.code),{state:'invalid'});
 assert.deepEqual(await offers.redeem(s,first.code),claim);
 assert.deepEqual(await offers.issue(company(2)),{state:'already-issued'});
 assert.equal((await offers.issue(company(3))).slot,3);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM timeax_promo_rehearsal.offers WHERE redeemed_at IS NOT NULL')).rows[0].n,1);
});

test('existing commercial arithmetic counts settled paid months only, then charges normal term',async t=>{
 const {offers}=await setup(t),s=company(1),offer=await offers.issue(s);
 const accepted=await offers.redeem(s,offer.code);
 const workspaceId=s.workspaceId,payerId=s.companyId,contract={workspaceId,payerId,currency:'PLN',monthlyGross:21900,revision:1,pilotApproved:accepted.state==='accepted'};
 const settlements=[{workspaceId,payerId,state:'pending',kind:'subscription-month',verified:true,sequence:1,providerPaymentId:'pending'}];
 const quote=()=>renewalPreview({workspaceId,payerId,contract,settlements,renewsAt:now+1000,now});
 for(let sequence=1;sequence<=3;sequence++){
  assert.equal(quote().monthlyGross,10950);
  settlements.push({workspaceId,payerId,state:'settled',kind:'subscription-month',verified:true,sequence,providerPaymentId:'settled-'+sequence});
 }
 assert.equal(quote().monthlyGross,21900);
 assert.equal(quote().discount,false);
 assert.equal(quote().notice.monthlyGross,21900);
});
