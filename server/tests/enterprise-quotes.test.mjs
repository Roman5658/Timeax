import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createAccountAdminHandler} from '../lib/account-admin.mjs';
import {createEnterpriseQuoteService,createEnterpriseQuoteHandler,ENTERPRISE_ROLE,ENTERPRISE_SQL,ENTERPRISE_RPC} from '../lib/enterprise-quotes.server.mjs';
import {isApprovedRpcOwner} from '../lib/scoped-pg.mjs';
import {acceptedQuoteTerms,renewalPreview} from '../../src/modules/subscriptions/domain/renewal-preview.mjs';
import {capacityForExtras,packageTotal,standardPackages} from '../../src/modules/subscriptions/domain/package-pricing.ts';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),origin='https://timeax.pl';
test('over 1000 is custom: removing estimates restores the base, no paid expansion of the 1000-seat tier',()=>{
 const plan=standardPackages[0];assert.equal(packageTotal(plan,3).gross,23370);assert.equal(packageTotal(plan,0).gross,21900);
 assert.equal(capacityForExtras(1000),0);assert.throws(()=>packageTotal(standardPackages.at(-1),1),RangeError);
});
test('confirmed three discounted months, duplicates do not spend a month; fourth uses exact regular price and warning',()=>{
 const end=Date.UTC(2027,3,1),twoDays=2*86400000;
 const contract={workspaceId:id(1),payerId:id(11),revision:1,monthlyGross:59900,currency:'PLN',pilotApproved:true};
 const base={workspaceId:id(1),payerId:id(11),contract,renewsAt:end,now:end-twoDays};
 const paid=n=>({sequence:n,workspaceId:id(1),payerId:id(11),kind:'subscription-month',state:'settled',verified:true,providerPaymentId:'p-'+n});
 const noise=[{...paid(3),state:'failed'},{...paid(3),kind:'extra-seats'},{...paid(3),kind:'free'},{...paid(3),verified:false},
  {...paid(3),workspaceId:id(2)},{...paid(3),payerId:id(12)}];
 for(let i=0;i<3;i++){const p=renewalPreview({...base,settlements:Array.from({length:i},(_,n)=>paid(n+1))});assert.equal(p.monthlyGross,29950);assert.equal(p.notice,null)}
 const history=[paid(1),paid(2),paid(2),...noise];
 assert.equal(renewalPreview({...base,settlements:history}).cycle,3);
 const full=renewalPreview({...base,settlements:[...history,paid(3)]});
 assert.deepEqual(full,{cycle:4,discount:false,monthlyGross:59900,regularGross:59900,renewsAt:end,currency:'PLN',
  notice:{key:id(1)+':'+id(11)+':1:4',effectiveAt:end,currency:'PLN',monthlyGross:59900}});
 assert.equal(renewalPreview({...base,now:end-8*86400000,settlements:[...history,paid(3)]}).notice,null);
 assert.equal(renewalPreview({...base,settlements:[...history,paid(3),paid(4)]}).monthlyGross,59900);
 assert.equal(renewalPreview({...base,contract:{...contract,pilotApproved:false},settlements:[]}).monthlyGross,59900);
 assert.throws(()=>renewalPreview({...base,settlements:[paid(2)]}),/Missing/);
 assert.throws(()=>renewalPreview({...base,settlements:[paid(1),{...paid(2),providerPaymentId:'p-1'}]}),/Conflicting/);
});
test('request → owner inbox → gross offer → customer acceptance, exact cabinet and immutable price; no payment',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
 CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text DEFAULT 'active',nip text,name text);
 CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
 CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
 CREATE TABLE timeax_core.memberships(organization_id uuid,identity_id uuid,role text,state text DEFAULT 'active');
 INSERT INTO timeax_core.organizations(id,kind,nip,name) VALUES ('${id(1)}','agency','5260250274','Agency'),('${id(2)}','agency','5260250274','Sibling'),('${id(3)}','factory','5260250274','Factory');
 INSERT INTO timeax_core.identity_issuers VALUES('${ISSUER}',true);
 INSERT INTO timeax_core.identities(id,issuer,subject) VALUES ('${id(11)}','${ISSUER}','${id(11)}'),('${id(12)}','${ISSUER}','${id(12)}'),('${id(13)}','${ISSUER}','${id(13)}');
 INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES ('${id(1)}','${id(11)}','agency_admin'),('${id(1)}','${id(12)}','worker'),('${id(3)}','${id(13)}','factory_admin');
 `);
 await db.exec('BEGIN;'+await readFile(new URL('../operator/enterprise-quotes.sql',import.meta.url),'utf8')+'COMMIT;');
 assert.equal(isApprovedRpcOwner(ENTERPRISE_RPC,'postgres',ENTERPRISE_ROLE),true);
 assert.equal(isApprovedRpcOwner(ENTERPRISE_RPC,'postgres','timeax_billing_profile_login'),false);
 await db.exec('SET SESSION AUTHORIZATION timeax_enterprise_quote_login');
 await assert.rejects(db.query('SELECT gross FROM timeax_core.enterprise_quotes'),{code:'42501'});
 const service=createEnterpriseQuoteService({query:(q,a)=>{assert.equal(q,ENTERPRISE_SQL);return db.query(q,a);}});
 const make=(user,group=1,body,from=origin)=>createEnterpriseQuoteHandler({origin,service,resolveSession:async()=>user?{
  issuer:ISSUER,subject:id(user),state:'verified',isAnonymous:false,emailConfirmed:true,isActive:async()=>true,expiresAt:Date.now()+10000
 }:null})(new Request(origin+'/api/enterprise-quote/'+id(group),body?{
  method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)
 }:{}));
 const token='x'.repeat(43),keySha=createHash('sha256').update(token).digest('hex');
 const ownerHandler=createAccountAdminHandler({origin,keySha,lane:{query:()=>assert.fail()},revoked:()=>assert.fail(),enterpriseQuotes:service});
 const owners=(body,key=token)=>ownerHandler(new Request(origin+'/api/timeax/account-admin',{method:'POST',
  headers:{origin,authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(body)}));
 assert.equal((await make(0)).status,401);
 assert.equal((await make(12)).status,403);
 assert.equal((await make(11,2)).status,403);
 assert.equal((await make(13,1)).status,403);
 assert.deepEqual(await (await owners({action:'enterprise-quote-list'})).json(),{pending:0,requests:[]});
 assert.equal((await make(11,1,{action:'request',revision:0,seats:1000})).status,400);
 assert.equal((await make(11,1,{action:'request',revision:0,seats:1500},'https://else.test')).status,403);
 assert.equal((await make(11,1,{action:'request',revision:0,seats:1500})).status,200);
 const queue=await (await owners({action:'enterprise-quote-list'})).json();
 assert.equal(queue.pending,1);assert.equal(queue.requests[0].seats,1500);
 const offer={action:'enterprise-quote-offer',id:id(1),revision:1,gross:820000};
 assert.equal((await owners(offer,'y'.repeat(43))).status,401);
 assert.equal((await owners(offer)).status,200);
 assert.equal((await owners(offer)).status,409);
 assert.equal((await make(11,1,{action:'accept',revision:1})).status,409);
 assert.equal((await make(11,1,{action:'accept',revision:2,gross:100})).status,400);
 const closed=await (await make(11,1,{action:'accept',revision:2})).json();
 assert.deepEqual(acceptedQuoteTerms(closed,id(1),3),{workspaceId:id(1),revision:3,seats:1500,currency:'PLN',monthlyGross:820000});
 assert.throws(()=>acceptedQuoteTerms(closed,id(2),3));
 assert.equal((await owners({...offer,revision:3,gross:1_200_000})).status,409);
 assert.deepEqual(await (await make(11)).json(),closed);
 assert.equal((await make(13,3,{action:'request',revision:0,seats:1001})).status,200);
 await db.exec('SET SESSION AUTHORIZATION postgres');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM timeax_core.enterprise_quote_audit')).rows[0].n,4);
});
