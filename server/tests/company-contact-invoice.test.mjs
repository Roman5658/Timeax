import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createAgencyOnboardingRoutes} from '../lib/agency-onboarding.server.mjs';
import {createCompanyContactHandler,COMPANY_CONTACT_SQL} from '../lib/company-contact.server.mjs';
import {invoiceRecipientForOrder} from '../lib/invoice-checkout.server.mjs';
import {createFactoryRegistrationStore,FACTORY_REGISTRATION_WITH_CONTACT_SQL} from '../lib/factory-registration.server.mjs';
import {createBranchSignupStore,BRANCH_SIGNUP_WITH_CONTACT_SQL} from '../lib/company-location-self-signup.server.mjs';

const origin='https://timeax.pl',subject='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const agency='44444444-4444-4444-8444-444444444444',factory='55555555-5555-4555-8555-555555555555',order='66666666-6666-4666-8666-666666666666',branch='77777777-7777-4777-8777-777777777777';
const loginEmail='login@example.test',companyEmail='office@example.test',invoiceEmail='billing@example.test';
const actor={issuer:ISSUER,subject,email:loginEmail,emailConfirmed:true,isAnonymous:false,state:'verified',expiresAt:Date.now()+60_000,flow:'password',isActive:async()=>true};
function req(path,body,from=origin){
 return new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin:from,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
}
const draft={nip:'1234567883',termsVersion:'2026-11-27'};
const address={city:'Toruń',postalCode:'87-100',streetAddress:'Testowa 1'};
test('agency, factory and independent branch add only the explicitly entered contact',async()=>{
 for(const [key,input,id] of [
  ['agency',{agencyName:'Test Agency'},agency],
  ['factory',{factoryName:'Test Factory',siteName:'Hall'},factory],
  ['agency',{agencyName:'Test Branch',locationAddress:address},branch],
 ]){
  let saved;
  const store={get:async()=>null,create:async(a,b)=>{saved=[a,b];return id}};
  const service=createAgencyOnboardingRoutes({origin,provider:{passwordLogin:async()=>null,setPassword:async()=>true},readSession:async()=>({...actor}),issueSession:async()=>undefined,isActive:async()=>true,
    store,getFactoryStore:()=>store,branchSignupStore:store.create,companyContactEnabled:true});
  const path='/api/timeax/'+key+'/setup';
  assert.equal((await (await service.handler(req(path))).json()).companyContactRequired,true);
  assert.equal((await service.handler(req(path,{...draft,...input}))).status,400);
  assert.equal((await service.handler(req(path,{...draft,...input,companyEmail:'not-an-email'}))).status,400);
  assert.equal(saved,undefined);
  assert.deepEqual(await (await service.handler(req(path,{...draft,...input,companyEmail:' Office@Example.test '}))).json(),{state:'ready',organizationId:id});
  assert.equal(saved[1].companyEmail,companyEmail);
  assert.notEqual(saved[1].companyEmail,loginEmail);
 }
});
test('factory and branch use a transaction-local contact and do not change legacy RPC payload shape',async()=>{
 const checks=[{sql:FACTORY_REGISTRATION_WITH_CONTACT_SQL,store:createFactoryRegistrationStore,run:(v)=>v.invoke(actor,'create-private',{name:'Factory',companyEmail})},
 {sql:BRANCH_SIGNUP_WITH_CONTACT_SQL,store:createBranchSignupStore,run:v=>v(actor,{name:'Branch',companyEmail})}];
 for(const c of checks){
  const lane={query:async(sql,args)=>{assert.equal(sql,c.sql);assert.equal(args.at(-1),companyEmail);
   assert.ok(!JSON.stringify(args.slice(0,-1)).includes(companyEmail));return {rows:[{value:{organizationId:factory},result:branch}]} }};
  await c.run(c.store(lane));
 }
});
test('profile HTTP sees only scoped contact and rejects non-origin writes',async()=>{
 const endpoint='/api/company-contact/';
 const handler=createCompanyContactHandler({origin,resolveSession:async()=>actor,lane:{query:async(sql,[issuer,id,scope,value])=>{
  assert.equal(sql,COMPANY_CONTACT_SQL);assert.equal(issuer,ISSUER);assert.equal(id,subject);
  if(scope!==agency)throw Object.assign(Error(),{code:'42501'});
  return {rows:[{value:{organizationId:agency,companyEmail:value??companyEmail}}]};
 }}});
 assert.equal((await handler(req(endpoint+factory))).status,403);
 assert.equal((await handler(req(endpoint+agency,{companyEmail},'https://elsewhere.test'))).status,403);
 assert.equal((await handler(req(endpoint+agency,{companyEmail:'bad address'}))).status,400);
 assert.deepEqual(await (await handler(req(endpoint+agency))).json(),{organizationId:agency,companyEmail});
 assert.deepEqual(await (await handler(req(endpoint+agency,{companyEmail:' new@example.test '}))).json(),{organizationId:agency,companyEmail:'new@example.test'});
});
test('checkout without a request needs no email; it cannot silently use a login, company or leftover address',()=>{
 const context={payerOrganizationId:agency,beneficiaryOrganizationId:branch,orderId:order};
 assert.deepEqual(invoiceRecipientForOrder({sendInvoiceEmail:false},context),{...context,sendInvoiceEmail:false,invoiceEmail:null});
 for(const value of [{},{loginEmail},{companyEmail},{invoiceEmail},{sendInvoiceEmail:false,invoiceEmail},{sendInvoiceEmail:'false'},{sendInvoiceEmail:false,invoiceRequired:false},[]])
  assert.throws(()=>invoiceRecipientForOrder(value,context),/invalid-invoice-email/);
});
test('checkout with an email request validates and snapshots the explicit address separately from issuance',()=>{
 const context={payerOrganizationId:agency,beneficiaryOrganizationId:branch,orderId:order};
 for(const value of [{sendInvoiceEmail:true},{sendInvoiceEmail:true,invoiceEmail:'bad'},{sendInvoiceEmail:true,invoiceEmail,orderId:other},{sendInvoiceEmail:true,invoiceEmail,invoiceRequired:false}])
  assert.throws(()=>invoiceRecipientForOrder(value,context),/invalid-invoice-email/);
 const value=invoiceRecipientForOrder({sendInvoiceEmail:true,invoiceEmail:' Billing@Example.test '},context);
 assert.deepEqual(value,{...context,sendInvoiceEmail:true,invoiceEmail});
 assert.notEqual(value.invoiceEmail,companyEmail);assert.notEqual(value.invoiceEmail,loginEmail);
 assert.throws(()=>{value.invoiceEmail='elsewhere@example.test'},TypeError);
});
test('database registration trigger keeps old data untouched and isolates organization contacts',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE ROLE timeax_agency_onboarding_login; CREATE ROLE timeax_factory_registration_login; CREATE ROLE timeax_location_self_signup_login;
  CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
  CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text DEFAULT 'active');
  CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean DEFAULT true);
  CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
  CREATE TABLE timeax_core.memberships(organization_id uuid,identity_id uuid,role text,state text DEFAULT 'active');
  CREATE TABLE timeax_core.agency_contact_settings(organization_id uuid PRIMARY KEY,contact_email text);
  INSERT INTO timeax_core.organizations(id,kind) VALUES('${agency}','agency');
  INSERT INTO timeax_core.agency_contact_settings VALUES('${agency}','legacy-invoices@example.test');
  INSERT INTO timeax_core.identity_issuers(issuer) VALUES('${ISSUER}');
  INSERT INTO timeax_core.identities(id,issuer,subject) VALUES('${subject}','${ISSUER}','${subject}'),('${other}','${ISSUER}','${other}');
  INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES('${agency}','${subject}','agency_admin');
  CREATE FUNCTION timeax_api.fixture_create(p_id uuid,p_kind text,p_identity uuid) RETURNS uuid SECURITY DEFINER LANGUAGE plpgsql SET search_path=pg_catalog AS $$
  BEGIN INSERT INTO timeax_core.organizations(id,kind) VALUES(p_id,p_kind);
   INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES(p_id,p_identity,p_kind||'_admin'); RETURN p_id; END $$;
  REVOKE ALL ON FUNCTION timeax_api.fixture_create(uuid,text,uuid) FROM PUBLIC;
  GRANT USAGE ON SCHEMA timeax_api TO timeax_agency_onboarding_login, timeax_factory_registration_login, timeax_location_self_signup_login;
  GRANT EXECUTE ON FUNCTION timeax_api.fixture_create(uuid,text,uuid) TO timeax_agency_onboarding_login, timeax_factory_registration_login, timeax_location_self_signup_login;
 `);
 await db.exec(await readFile(new URL('../operator/company-registered-contact-email.sql',import.meta.url),'utf8'));
 for(const [role,id,kind,email] of [['timeax_factory_registration_login',factory,'factory',companyEmail],['timeax_location_self_signup_login',branch,'agency','branch@example.test']]){
  await db.exec('SET SESSION AUTHORIZATION '+role);
  await db.query("WITH contact AS MATERIALIZED(SELECT set_config('timeax.registration_company_email',$4::text,true) AS v) SELECT timeax_api.fixture_create($1,$2,$3) FROM contact WHERE v=$4",[id,kind,other,email]);
  await db.exec('SET SESSION AUTHORIZATION postgres');
 }
 const legacy=await db.query('SELECT contact_email FROM timeax_core.agency_contact_settings WHERE organization_id=$1',[agency]);
 assert.equal(legacy.rows[0].contact_email,'legacy-invoices@example.test');
 await db.exec('SET SESSION AUTHORIZATION timeax_company_contact_login');
 assert.deepEqual((await db.query(COMPANY_CONTACT_SQL,[ISSUER,subject,agency,null])).rows[0].value,{organizationId:agency,companyEmail:null});
 await assert.rejects(db.query(COMPANY_CONTACT_SQL,[ISSUER,subject,factory,null]),{code:'42501'});
 await assert.rejects(db.query(COMPANY_CONTACT_SQL,[ISSUER,subject,branch,'wrong@example.test']),{code:'42501'});
 assert.deepEqual((await db.query(COMPANY_CONTACT_SQL,[ISSUER,other,factory,null])).rows[0].value,{organizationId:factory,companyEmail});
 assert.equal((await db.query(COMPANY_CONTACT_SQL,[ISSUER,other,branch,null])).rows[0].value.companyEmail,'branch@example.test');
 await db.exec('SET SESSION AUTHORIZATION postgres; SET SESSION AUTHORIZATION authenticated');
 await assert.rejects(db.query('SELECT email FROM timeax_core.company_registered_contact_emails'),{code:'42501'});
});
