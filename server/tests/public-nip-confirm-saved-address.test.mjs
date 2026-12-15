import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
const iid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=iid(1),branch=iid(2),fake=iid(3),hidden=iid(4),main=iid(11),extra=iid(12),unverified=iid(13),privateSite=iid(14);
const nip='1234563218', factory=iid(7),factorySite=iid(17), testUser=iid(30);
test('global toggle uses the authoritative saved business address and stays independent per address',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api; CREATE SCHEMA auth;
   CREATE ROLE timeax_factory_setup_login LOGIN;
   CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz NOT NULL,email text,is_anonymous boolean DEFAULT false,deleted_at timestamptz,banned_until timestamptz);
   CREATE TABLE timeax_core.worker_hidden_agencies(agency_id uuid PRIMARY KEY);
   CREATE TABLE timeax_core.agency_contact_settings(organization_id uuid PRIMARY KEY,address text);
   CREATE TABLE timeax_core.factory_connection_profiles(organization_id uuid,business_address text,directory_visible boolean);
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,state text DEFAULT 'active',kind text DEFAULT 'agency',name text DEFAULT 'Test company');
   CREATE TABLE timeax_core.company_nip_registry(nip text PRIMARY KEY,organization_id uuid NOT NULL);
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,active boolean DEFAULT true,UNIQUE(owner_organization_id,id));
   CREATE TABLE timeax_core.company_location_cabinets(organization_id uuid,owner_organization_id uuid,worksite_id uuid,archived_at timestamptz,
    directory_visible boolean DEFAULT true,worker_applications_enabled boolean DEFAULT true,organization_kind text DEFAULT 'agency',label text DEFAULT 'Branch',city text DEFAULT 'Toruń',postal_code text DEFAULT '87-100',street_address text DEFAULT 'Street 2');
   CREATE TABLE timeax_core.company_location_invites(cabinet_id uuid,owner_organization_id uuid,claimed_at timestamptz,revoked_at timestamptz);
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),issuer text,subject text,active boolean DEFAULT true,UNIQUE(issuer,subject));
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identity_id uuid,organization_id uuid,role text,state text DEFAULT 'active');
   CREATE TABLE timeax_core.factory_worker_applications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identity_id uuid,factory_id uuid,first_name text,last_name text,state text DEFAULT 'pending',created_at timestamptz DEFAULT statement_timestamp(),selected_worksite_id uuid);
   CREATE TABLE timeax_core.agency_worker_applications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),agency_id uuid,issuer text,subject text,approved_at timestamptz,
    claimed_at timestamptz,source_kind text,applicant_first_name text,applicant_last_name text,selected_worksite_id uuid);
   CREATE FUNCTION timeax_core.worker_terms_current(text,text) RETURNS boolean LANGUAGE sql AS $$ SELECT $2 IN ('worker-one','${testUser}') $$;
   INSERT INTO timeax_core.organizations(id) VALUES('${org}'),('${branch}'),('${fake}'),('${hidden}');
   INSERT INTO timeax_core.company_nip_registry VALUES('${nip}','${org}');
   INSERT INTO timeax_core.worksites(id,owner_organization_id) VALUES('${main}','${org}'),('${extra}','${branch}'),('${unverified}','${fake}'),('${privateSite}','${hidden}');
   INSERT INTO timeax_core.company_location_cabinets(organization_id,owner_organization_id,worksite_id,directory_visible) VALUES
    ('${branch}','${org}','${extra}',true),('${fake}','${org}','${unverified}',true),('${hidden}','${org}','${privateSite}',false);
   INSERT INTO timeax_core.company_location_invites(cabinet_id,owner_organization_id,claimed_at)
    VALUES('${branch}','${org}',statement_timestamp()),('${hidden}','${org}',statement_timestamp());
   INSERT INTO timeax_core.organizations(id,kind) VALUES('${factory}','factory');
   INSERT INTO timeax_core.company_nip_registry VALUES('9876543210','${factory}');
   INSERT INTO timeax_core.worksites(id,owner_organization_id) VALUES('${factorySite}','${factory}');
   INSERT INTO timeax_core.identities(id,issuer,subject) VALUES('${iid(32)}','test','factory-admin');
   INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES('${factory}','${iid(32)}','factory_admin');
   INSERT INTO auth.users(id,email_confirmed_at,email) VALUES('${testUser}',now(),'synthetic@example.test');
  `);
  const read=path=>readFile(new URL(path,import.meta.url),'utf8');
  const app=await read('../operator/company-location-applications.sql');
  await db.exec(app.slice(app.indexOf('CREATE FUNCTION timeax_core.submit_selected_location_application'),app.lastIndexOf('COMMIT;')));
  await db.exec(await read('../operator/company-location-directory.sql'));
  const d=await read('../operator/direct-factory-worker-applications.sql');
  await db.exec(d.slice(d.indexOf('CREATE FUNCTION timeax_core.factory_worker_application'),d.indexOf('ALTER FUNCTION timeax_core.factory_worker_application')));
  await db.exec(await read('../operator/worker-nip-search-settings.sql'));
  await db.exec(await read('../operator/public-worker-nip.sql'));
  await db.exec(await read('../operator/worker-nip-routing.sql'));
  await db.exec(await read('../operator/public-worker-nip-management.sql'));
  await db.exec("CREATE ROLE timeax_location_cabinet_login LOGIN;");
  await db.exec(await read('../operator/public-agency-office-nip.sql'));
  await db.exec(await read('../operator/public-nip-confirm-saved-address.sql'));
  const agency=iid(41),admin=iid(42),worker2=iid(43),identity=iid(44),nip2='8567346215';
  const issuer='https://rohgpgogsdtiltbocdao.supabase.co/auth/v1';
  await db.exec(`
   CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean DEFAULT true);
   ALTER TABLE timeax_core.worksites ADD COLUMN name text DEFAULT 'Site';
   ALTER TABLE auth.users ALTER COLUMN email_confirmed_at SET DEFAULT now();
   INSERT INTO timeax_core.identity_issuers VALUES('${issuer}',true);
   INSERT INTO timeax_core.organizations(id,name) VALUES('${agency}','Agency without a factory');
   INSERT INTO timeax_core.company_nip_registry VALUES('${nip2}','${agency}');
   INSERT INTO auth.users(id,email) VALUES('${admin}','owner@example.test'),('${worker2}','worker@example.test');
   INSERT INTO timeax_core.identities(id,issuer,subject) VALUES('${identity}','${issuer}','${admin}');
   INSERT INTO timeax_core.memberships(organization_id,identity_id,role) VALUES('${agency}','${identity}','agency_admin');
  `);
  async function scoped(role,sql,args){
   return db.transaction(async x=>{
    await x.exec('SET LOCAL SESSION AUTHORIZATION '+role);
    const v=(await x.query(sql,args)).rows[0].v;
    await x.exec('SET SESSION AUTHORIZATION postgres');return v;
   });
  }
  const mg=(act,body={})=>scoped('timeax_nip_management_login','SELECT timeax_api.public_worker_nip_manage($1,$2,$3,$4) v',[issuer,admin,act,{organizationId:agency,...body}]);
  const lookup=()=>scoped('timeax_public_nip_login','SELECT timeax_api.public_worker_nip($1) v',[nip2]);
  const apply=(organizationId,worksiteId)=>db.query("SELECT timeax_core.submit_selected_location_application('test','worker-one',$1::jsonb) v",[JSON.stringify({organizationId,worksiteId,nip:nip2,firstName:'Synthetic',lastName:'Worker'})]);
  assert.deepEqual(await lookup(),[]);
  assert.equal((await mg('get')).sites[0].id,agency);
  assert.equal((await mg('get')).sites[0].published,false);
  await assert.rejects(mg('publish',{worksiteId:agency,address:'Office Street 1',confirmed:true}),e=>e.code==='22023');
  await db.query('INSERT INTO timeax_core.agency_contact_settings VALUES($1,$2)',[agency,'Office Street 1']);
  assert.equal((await mg('get')).sites[0].businessAddress,'Office Street 1');
  await assert.rejects(mg('publish',{worksiteId:agency,address:'Someone Else 77',confirmed:true}),e=>e.code==='22023');
  // Publication from the previous release keeps its explicitly confirmed address.
  await db.query('INSERT INTO timeax_core.public_worker_nip_agency_offices(organization_id,public_address) VALUES($1,$2)',[agency,'Previously approved address 2']);
  assert.equal((await lookup())[0].address,'Previously approved address 2');
  await mg('unpublish',{worksiteId:agency});

  await assert.rejects(mg('publish',{worksiteId:agency,address:'Office Street 1',confirmed:false}),e=>e.code==='22023');
  await assert.rejects(mg('publish',{worksiteId:factorySite,address:'Office Street 1',confirmed:true}),e=>e.code==='42501');
  assert.equal((await mg('publish',{worksiteId:agency,address:'Office Street 1',confirmed:true})).sites[0].published,true);
  assert.deepEqual(await lookup(),[{organizationId:agency,worksiteId:agency,name:'Agency without a factory',address:'Office Street 1',kind:'agency',acceptsWorkerApplications:true}]);
  await assert.rejects(apply(agency,factorySite),e=>e.code==='42501');
  const request=(await apply(agency,agency)).rows[0].v;
  assert.equal(request.state,'pending');
  assert.deepEqual((await apply(agency,agency)).rows[0].v,request);
  assert.deepEqual((await db.query('SELECT selected_worksite_id FROM timeax_core.agency_worker_applications WHERE agency_id=$1',[agency])).rows,[{selected_worksite_id:null}]);
  assert.deepEqual((await db.query('SELECT count(*)::int v FROM timeax_core.worksites WHERE owner_organization_id=$1',[agency])).rows,[{v:0}]);
  await db.query('UPDATE timeax_core.agency_contact_settings SET address=$2 WHERE organization_id=$1',[agency,'Office Street 2']);
  assert.equal((await lookup())[0].address,'Office Street 2');
  await mg('worker-search',{enabled:false});
  assert.equal((await lookup())[0].acceptsWorkerApplications,false);
  await assert.rejects(apply(agency,agency),e=>e.code==='42501');
  await mg('worker-search',{enabled:true});
  // A separately enabled, exact invited branch under this NIP is unaffected.
  const secondOffice=iid(61),secondPlace=iid(62);
  await db.exec(`
   INSERT INTO timeax_core.organizations(id,name) VALUES('${secondOffice}','Second authorized branch');
   INSERT INTO timeax_core.worksites(id,owner_organization_id) VALUES('${secondPlace}','${secondOffice}');
   INSERT INTO timeax_core.company_location_cabinets(organization_id,owner_organization_id,worksite_id)
     VALUES('${secondOffice}','${agency}','${secondPlace}');
   INSERT INTO timeax_core.company_location_invites(cabinet_id,owner_organization_id,claimed_at)
     VALUES('${secondOffice}','${agency}',statement_timestamp());
   INSERT INTO timeax_core.public_worker_nip_locations(organization_id,worksite_id,label,public_address)
     VALUES('${secondOffice}','${secondPlace}','Second authorized branch','Branch work address');
  `);
  assert.deepEqual((await lookup()).map(r=>r.organizationId),[agency,secondOffice]);
  await mg('unpublish',{worksiteId:agency});
  assert.deepEqual((await lookup()).map(r=>r.organizationId),[secondOffice]);
  await assert.rejects(apply(agency,agency),e=>e.code==='42501');
 }finally{await db.close()}
});
