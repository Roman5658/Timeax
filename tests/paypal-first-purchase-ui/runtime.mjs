import {createRequire} from 'node:module';
const {PGlite}=await import(createRequire(new URL('../../server/package.json',import.meta.url)).resolve('@electric-sql/pglite'));
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

import {assembleStagingCheckout} from '../../server/lib/paypal-checkout-staging.mjs';
import {ISSUER} from '../../server/lib/provider-adapters.mjs';

const origin='https://timeax-fixture.invalid',orgs=['10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003'];
const kinds=['agency','factory','agency'],merchants=['FIXTUREMERCH111','FIXTUREMERCH222'],ids=new Map(),orders=new Map();
const db=new PGlite(),subject=randomUUID(),actor=randomUUID();
await db.exec(`create schema timeax_api; create role anon; create role authenticated; create role service_role;
 create schema timeax_core;
 create table timeax_core.identities(id uuid primary key,issuer text,subject text, active boolean);
 create table timeax_core.identity_issuers(issuer text primary key,active boolean);
 create table timeax_core.organizations(id uuid primary key,kind text,state text);
 create table timeax_core.memberships(identity_id uuid,organization_id uuid,state text,role text);`);
await db.query('insert into timeax_core.identity_issuers values($1,true)',[ISSUER]);
await db.query('insert into timeax_core.identities values($1,$2,$3,true)',[actor,ISSUER,subject]);
for(const [i,id] of orgs.entries()){
 await db.query("insert into timeax_core.organizations values($1,$2,'active')",[id,kinds[i]]);
 await db.query("insert into timeax_core.memberships values($1,$2,'active',$3)",[actor,id,kinds[i]+'_admin']);
}
for(const name of ['owner-seller-profile.sql','paypal-first-purchase.sql'])
 await db.exec(await readFile(new URL('../../server/operator/'+name,import.meta.url),'utf8'));
await db.exec("insert into timeax_billing_private.seller_profile_revisions(revision,profile) values(1,'{}'),(2,'{}'); set role timeax_checkout_login;");
const env={
 TIMEAX_FIRST_PURCHASE_MODE:'isolated-sandbox-v1',TIMEAX_FIRST_PURCHASE_DB:'a'.repeat(43),TIMEAX_FIRST_PURCHASE_RPC_SHA256:'b'.repeat(64),
 TIMEAX_FIRST_PURCHASE_FIXTURES:orgs.slice(0,2).join(','),TIMEAX_FIRST_PURCHASE_ACTIVE_SELLER:'1',TIMEAX_FIRST_PURCHASE_SELLER_REVISIONS:'1,2',
 ...Object.fromEntries(merchants.flatMap((m,i)=>[
  ['TIMEAX_SANDBOX_SELLER_'+(i+1)+'_MERCHANT',m],
  ['TIMEAX_SANDBOX_SELLER_'+(i+1)+'_CLIENT_ID','sandbox_client'+(i+1)],
  ['TIMEAX_SANDBOX_SELLER_'+(i+1)+'_CLIENT_SECRET','sandbox_secret'+(i+1)]
 ]))
};
const response=(o,status=200)=>Response.json(o,{status});
function makeHandler(){
 const f=assembleStagingCheckout({env,config:{origin,webSessions:{persistent:true}},scoped:()=>db,
 workspaces:{get:async(s,id)=>s.subject===subject&&orgs.includes(id)?{organization:{id,kind:kinds[orgs.indexOf(id)]},membership:{role:kinds[orgs.indexOf(id)]+'_admin'}}:null},
 now:Date.now,fetchImpl:async(url,request)=>{
  const p=new URL(url);
  if(p.origin!=='https://api-m.sandbox.paypal.com')throw Error('Network forbidden in fixture');
  if(p.pathname.endsWith('/token')){
   const auth=request.headers.Authorization;
   const who=Buffer.from(auth.slice(6),'base64').toString('utf8');
   const i=['sandbox_client1:sandbox_secret1','sandbox_client2:sandbox_secret2'].indexOf(who);
   if(i<0)throw Error('Wrong credentials for this seller');
   return response({access_token:'sandbox_token_for_merchant_'+i});
  }
  const i=+request.headers.Authorization.slice(-1);
  if(p.pathname.endsWith('/orders')){
   const input=JSON.parse(request.body),unit=input.purchase_units[0],key=request.headers['PayPal-Request-Id'];
   if(merchants[i]!==unit.payee.merchant_id)throw Error('Wrong seller');
   if(ids.has(key))return response(orders.get(ids.get(key)).view);
   const id='TESTORDER'+(orders.size+100000),back=input.payment_source.paypal.experience_context.return_url;
   const view={id,status:'CREATED',purchase_units:[unit],links:[{rel:'approve',href:'https://www.sandbox.paypal.com/checkoutnow?token='+id}]};
   orders.set(id,{view,back,owner:i,captures:0});ids.set(key,id);return response(view);
  }
  const remote=p.pathname.match(/\/orders\/([A-Z0-9]+)/)?.[1], fixture=orders.get(remote);
  if(!fixture||fixture.owner!==i)throw Error('Must use the originally pinned merchant credentials');
  const v=fixture.view;
  if(p.pathname.endsWith('/capture')){
   if(v.status!=='APPROVED')throw Error('No approval');
   fixture.captures++;
   v.status='COMPLETED';
   v.purchase_units[0].payments={captures:[{id:'CAPTURE'+remote,status:'COMPLETED',final_capture:true,amount:v.purchase_units[0].amount,create_time:new Date().toISOString()}]};
  }
  return response(v);
 }});
 if(!f)throw Error('Fixture checkout not configured');
 return f(async req=>req.headers.get('cookie')==='session=fixture'?
  {issuer:ISSUER,subject,state:'verified',isAnonymous:false,emailConfirmed:true,expiresAt:Date.now()+60_000,isActive:async()=>true}:null);
}
let handle=makeHandler();
export const cleanup=()=>db.close();
export const handler=req=>{
 const u=new URL(req.url);
 if(u.pathname==='/api/timeax/first-purchase')return handle(req);
 if(u.pathname==='/api/fixture/approve'&&req.method==='POST'){
  const item=orders.get(u.searchParams.get('token'));
  if(!item||item.view.status!=='CREATED')return response({},400);
  item.view.status='APPROVED';
  return response({back:item.back+'&token='+item.view.id});
 }
 if(u.pathname==='/api/fixture/new-seller'&&req.method==='POST'){
  env.TIMEAX_FIRST_PURCHASE_ACTIVE_SELLER='2';handle=makeHandler();return response({});
 }
 if(u.pathname==='/api/fixture/captures')return response([...orders.values()].map(({captures,owner})=>({captures,owner})));
 if(u.pathname.includes('/billing-profile/'))return response({revision:1,organizationId:u.pathname.split('/').at(-1),
  profile:{name:'Sample',nip:'5260250274',street:'Testowa 1',postalCode:'87-100',city:'Toruń',email:'billing@example.invalid'}});
 if(u.pathname.includes('/enterprise-quote/'))return response({revision:0,stage:null});
 return response({},404);
};
