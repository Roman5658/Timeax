import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createFactorySetupHandler} from '../lib/factory-enrollment.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://timeax.example';
const nip='1234563218';
const hash=x=>createHash('sha256').update(x).digest('hex');
test('exact NIP actions require verified login and explicit confirmation',async()=>{
 const calls=[];
 const handler=createFactorySetupHandler({origin,productionRoles:true,now:()=>1,resolveSession:async r=>r.headers.has('cookie')?{issuer:ISSUER,subject:'a',state:'verified',isActive:async()=>true,emailConfirmed:true,isAnonymous:false,expiresAt:10}:null,
   store:{invoke:async(_a,op,b)=>{calls.push([op,b]);return {matches:[]}}}});
 const go=(op,b,logged=true)=>handler(new Request(origin+'/api/factory-setup/company-connection-'+op,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(logged?{Cookie:'s=1'}:{})},body:JSON.stringify(b)}));
 assert.equal((await go('search',{organizationId:id(1),nip},false)).status,401);
 assert.equal((await go('search',{organizationId:id(1),nip:'1234567890'})).status,400);
 assert.equal((await go('search',{organizationId:id(1),nip,limit:10})).status,400);
 assert.equal((await go('send',{organizationId:id(1),targetId:id(2),worksiteId:null,nip,confirmed:false})).status,400);
 assert.equal((await go('decide',{organizationId:id(1),id:id(2),decision:'accept',worksiteId:null,confirmed:false})).status,400);
 assert.equal((await go('search',{organizationId:id(1),nip})).status,200);
 assert.equal(calls.length,1);
});

test('both directions require actual admins, exact save and consent on the selected site',async()=>{
 const db=new PGlite();
 const sql=(await readFile(new URL('../operator/company-connections-by-nip.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
 // Production patch checksum is tested at release separately; fixture has its own function fingerprint.
 const definitions=sql.slice(sql.indexOf('BEGIN;'),sql.indexOf('DO $guard$'))+'COMMIT;';
 try{
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
   CREATE ROLE timeax_factory_setup_login LOGIN NOINHERIT; CREATE ROLE timeax_factory_setup_owner NOLOGIN;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api;
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,name text,kind text,state text,self_reported_nip text);
   CREATE TABLE timeax_core.factory_connection_profiles(organization_id uuid PRIMARY KEY,business_address text,directory_visible boolean);
   ALTER TABLE timeax_core.factory_connection_profiles ENABLE ROW LEVEL SECURITY;
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean);
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,identity_id uuid,role text,state text);
   CREATE TABLE timeax_core.self_service_agencies(organization_id uuid,nip_claim text);
   ALTER TABLE timeax_core.self_service_agencies ENABLE ROW LEVEL SECURITY;
   CREATE TABLE timeax_core.agency_verified_nips(agency_id uuid,nip text,active boolean);
   CREATE TABLE timeax_core.factory_worker_placements(id uuid PRIMARY KEY,worksite_id uuid,agency_id uuid,membership_id uuid,state text,created_at timestamptz DEFAULT now());
   CREATE TABLE timeax_core.worksite_membership_grants(organization_id uuid,worksite_id uuid,membership_id uuid,state text);
   CREATE TABLE timeax_core.leader_team_assignments(worksite_id uuid,worker_id uuid);
   CREATE TABLE timeax_core.factory_roster_links(worksite_id uuid,membership_id uuid);
   CREATE TABLE timeax_core.agency_worksite_preferences(organization_id uuid,worksite_id uuid,planned_time_mode text,alias text,PRIMARY KEY(organization_id,worksite_id));
   CREATE TABLE timeax_core.nfc_calendar_cards(id uuid PRIMARY KEY,organization_id uuid,worksite_id uuid,active boolean);
   CREATE TABLE timeax_core.nfc_calendar_open(card_id uuid);
   CREATE TABLE timeax_core.nfc_stationary_enrollment(card_id uuid,expires_at timestamptz,consumed_at timestamptz);
   CREATE TABLE timeax_core.factory_timecard_events(worksite_id uuid,actor_identity uuid,operation_id uuid,action text,input jsonb,result jsonb,created_at timestamptz);
   CREATE TABLE timeax_core.received_factory_timecards(id uuid,snapshot jsonb);
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid,name text,active boolean);
   CREATE TABLE timeax_core.factory_connection_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),factory_id uuid,worksite_id uuid,agency_id uuid,requested_by uuid,state text DEFAULT 'pending',decided_by uuid,decided_at timestamptz,UNIQUE(worksite_id,agency_id));
   CREATE TABLE timeax_core.worksite_organization_grants(worksite_id uuid,owner_organization_id uuid,organization_id uuid,state text DEFAULT 'active',UNIQUE(worksite_id,organization_id));
   GRANT USAGE ON SCHEMA timeax_core,timeax_api TO timeax_factory_setup_owner;
   GRANT USAGE ON SCHEMA timeax_api TO timeax_factory_setup_login;
   GRANT SELECT,INSERT,UPDATE ON timeax_core.factory_worker_placements,timeax_core.worksites,timeax_core.organizations,timeax_core.identities,timeax_core.memberships,timeax_core.factory_connection_requests,timeax_core.worksite_organization_grants,timeax_core.agency_verified_nips TO timeax_factory_setup_owner;
   CREATE FUNCTION timeax_core.setup_admin(text,text,uuid,text) RETURNS uuid LANGUAGE SQL AS $$ SELECT m.id FROM timeax_core.memberships m JOIN timeax_core.identities i ON i.id=m.identity_id WHERE i.issuer=$1 AND i.subject=$2 AND i.active AND m.organization_id=$3 AND m.role=$4||'_admin' AND m.state='active' $$;
   INSERT INTO timeax_core.organizations VALUES ('${id(1)}','Agency','agency','active',null),('${id(2)}','Factory A','factory','active','1234563218'),('${id(3)}','Factory B','factory','active','1234563218');
   INSERT INTO timeax_core.factory_connection_profiles VALUES ('${id(2)}','Factory A industrial address',true),('${id(3)}','hidden address',false);
   INSERT INTO timeax_core.self_service_agencies VALUES ('${id(1)}','8567346215');
   INSERT INTO timeax_core.identities VALUES ('${id(11)}','fixture','agency',true),('${id(12)}','fixture','factory',true),('${id(13)}','fixture','other',true);
   INSERT INTO timeax_core.memberships VALUES ('${id(21)}','${id(1)}','${id(11)}','agency_admin','active'),('${id(22)}','${id(2)}','${id(12)}','factory_admin','active'),('${id(23)}','${id(3)}','${id(13)}','factory_admin','active');
   INSERT INTO timeax_core.worksites VALUES ('${id(31)}','${id(2)}','Site A',true),('${id(32)}','${id(2)}','Site B',true),('${id(33)}','${id(3)}','Foreign site',true);
  `);
  await db.exec(definitions);
  for(const name of ['company-connection-bell-timestamp','factory-placement-bell-projection']){
   const migration=(await readFile(new URL('../operator/'+name+'.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
   const old=(await db.query("SELECT pg_get_functiondef('timeax_core.company_connection_self_service(text,text,text,jsonb)'::regprocedure) d")).rows[0].d;
   const a=migration.split('$a$')[1],b=migration.split('$b$')[1];
   let index=0;
   await db.exec(migration.replace(/'[0-9a-f]{64}'/g,()=>"'"+[hash(old),hash(old.replace(a,()=>b))][index++]+"'"));
   assert.equal(index,2);
  }
  await db.exec(`
   CREATE FUNCTION timeax_api.fixture_rpc(text,text,jsonb) RETURNS jsonb
   LANGUAGE SQL SECURITY DEFINER AS $$ SELECT timeax_core.company_connection_self_service('fixture',$1,$2,$3) $$;
   ALTER FUNCTION timeax_api.fixture_rpc(text,text,jsonb) OWNER TO timeax_factory_setup_owner;
   REVOKE ALL ON FUNCTION timeax_api.fixture_rpc(text,text,jsonb) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION timeax_api.fixture_rpc(text,text,jsonb) TO timeax_factory_setup_login;
  `);
  const call=async(subject,op,body)=>{
   await db.exec('SET SESSION AUTHORIZATION timeax_factory_setup_login');
   try{return (await db.query('SELECT timeax_api.fixture_rpc($1,$2,$3::jsonb) v',[subject,'company-connection-'+op,JSON.stringify(body)])).rows[0].v}
   finally{await db.exec('SET SESSION AUTHORIZATION postgres')}
  };
  const n=async(t)=>(await db.query('SELECT count(*)::int n FROM timeax_core.'+t)).rows[0].n;
  const result=await call('agency','search',{organizationId:id(1),nip});
  assert.deepEqual(result.matches,[{id:id(2),name:'Factory A',address:'Factory A industrial address',declared:true}]);
  await assert.rejects(call('other','search',{organizationId:id(1),nip}));
  await assert.rejects(call('agency','send',{organizationId:id(1),targetId:id(3),worksiteId:null,nip,confirmed:true}));
  const send={organizationId:id(1),targetId:id(2),worksiteId:null,nip,confirmed:true};
  await call('agency','send',send);await call('agency','send',send);
  assert.equal(await n('company_connection_offers'),1);assert.equal(await n('worksite_organization_grants'),0);
  const a=(await call('factory','list',{organizationId:id(2)})).offers[0];
  assert.equal(a.incoming,true);assert.ok(Number.isFinite(Date.parse(a.createdAt)));
  assert.deepEqual((await call('other','list',{organizationId:id(3)})).offers,[]);
  const decision={id:a.id,decision:'accept',confirmed:true};
  await assert.rejects(call('agency','decide',{...decision,organizationId:id(1),worksiteId:id(31)}));
  await assert.rejects(call('factory','decide',{...decision,organizationId:id(2),worksiteId:id(33)}));
  assert.equal(await n('worksite_organization_grants'),0);
  const approved={...decision,organizationId:id(2),worksiteId:id(31)};
  assert.equal((await call('factory','decide',approved)).state,'accepted');
  assert.equal((await call('factory','decide',approved)).state,'accepted');
  assert.equal(await n('worksite_organization_grants'),1);
  const ag=(await call('factory','search',{organizationId:id(2),nip:'8567346215'})).matches;
  assert.deepEqual(ag,[{id:id(1),name:'Agency',address:null,declared:true}]);
  await call('factory','send',{organizationId:id(2),targetId:id(1),worksiteId:id(32),nip:'8567346215',confirmed:true});
  const b=(await call('agency','list',{organizationId:id(1)})).offers[0];
  assert.equal(b.siteName,'Site B');assert.equal(await n('worksite_organization_grants'),1);
  assert.equal((await call('agency','decide',{organizationId:id(1),id:b.id,decision:'accept',worksiteId:null,confirmed:true})).state,'accepted');
  assert.equal(await n('worksite_organization_grants'),2);
  await db.query("INSERT INTO timeax_core.identities VALUES($1,'fixture','worker',true)",[id(14)]);
  await db.query("INSERT INTO timeax_core.memberships VALUES($1,$2,$3,'worker','active')",[id(24),id(1),id(14)]);
  await db.query("INSERT INTO timeax_core.factory_worker_placements(id,worksite_id,agency_id,membership_id,state) VALUES($1,$4,$7,$8,'pending'),($2,$5,$7,$8,'approved'),($3,$6,$7,$8,'pending')",[id(41),id(42),id(43),id(31),id(32),id(33),id(1),id(24)]);
  const placement=(await call('factory','list',{organizationId:id(2)})).placements;
  assert.equal(placement.length,1);assert.equal(placement[0].id,id(41));assert.equal(placement[0].siteName,'Site A');assert.equal(placement[0].agencyName,'Agency');
  assert.deepEqual(Object.keys(placement[0]).sort(),['agencyName','createdAt','id','siteName']);
  assert.deepEqual((await call('agency','list',{organizationId:id(1)})).placements,[]);
  assert.deepEqual((await call('other','list',{organizationId:id(3)})).placements,[]);
  await db.query("UPDATE timeax_core.factory_worker_placements SET state='approved' WHERE id=$1",[id(41)]);
  assert.deepEqual((await call('factory','list',{organizationId:id(2)})).placements,[]);

  await db.query("UPDATE timeax_core.factory_connection_requests SET state='revoked' WHERE worksite_id=$1",[id(32)]);
  await db.query("UPDATE timeax_core.worksite_organization_grants SET state='revoked' WHERE worksite_id=$1",[id(32)]);
  await call('factory','send',{organizationId:id(2),targetId:id(1),worksiteId:id(32),nip:'8567346215',confirmed:true});
  const c=(await call('agency','list',{organizationId:id(1)})).offers[0];
  await assert.rejects(call('agency','decide',{organizationId:id(1),id:c.id,decision:'accept',worksiteId:null,confirmed:true}));
  assert.equal((await db.query("SELECT state FROM timeax_core.worksite_organization_grants WHERE worksite_id=$1",[id(32)])).rows[0].state,'revoked');

  const reconnect=(await readFile(new URL('../operator/reconnect-revoked-factory-agency.sql',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
  const predecessor=(await db.query("SELECT pg_get_functiondef('timeax_core.company_connection_self_service(text,text,text,jsonb)'::regprocedure) d")).rows[0].d;
  let successor=predecessor;
  for(let i=0;i<2;i++){
   const a=reconnect.split('$a'+i+'$')[1],b=reconnect.split('$b'+i+'$')[1];
   assert.equal(successor.split(a).length,2,'Anchor '+i);
   successor=successor.replace(a,()=>b);
  }
  let fingerprintIndex=0;
  await db.exec(reconnect.replace(/'[0-9a-f]{64}'/g,()=>"'"+[hash(predecessor),hash(successor)][fingerprintIndex++]+"'"));
  assert.equal(fingerprintIndex,2);
  assert.equal((await db.query("SELECT pg_get_functiondef('timeax_core.company_connection_self_service(text,text,text,jsonb)'::regprocedure) d")).rows[0].d,successor);
  const oldDecision={organizationId:id(1),id:c.id,decision:'accept',worksiteId:null,confirmed:true};
  await assert.rejects(call('agency','decide',oldDecision),error=>error.message==='new reconnect offer required');
  assert.equal((await call('agency','decide',{...oldDecision,id:b.id})).state,'accepted');
  const link=async()=> (await db.query("SELECT state FROM timeax_core.factory_connection_requests WHERE worksite_id=$1",[id(32)])).rows[0].state;
  assert.equal(await link(),'revoked');
  await db.exec(`
   INSERT INTO timeax_core.worksite_membership_grants VALUES
    ('${id(1)}','${id(32)}','${id(24)}','active'), ('${id(1)}','${id(31)}','${id(24)}','active'), ('${id(2)}','${id(32)}','${id(22)}','active');
   INSERT INTO timeax_core.factory_roster_links VALUES ('${id(32)}','${id(24)}'), ('${id(31)}','${id(24)}');
   INSERT INTO timeax_core.leader_team_assignments VALUES ('${id(32)}','${id(24)}'), ('${id(31)}','${id(24)}');
   INSERT INTO timeax_core.agency_worksite_preferences VALUES ('${id(1)}','${id(32)}','nfc_stationary','Saved label'), ('${id(1)}','${id(31)}','nfc_stationary','Other site');
   INSERT INTO timeax_core.nfc_calendar_cards VALUES ('${id(51)}','${id(1)}','${id(32)}',true), ('${id(52)}','${id(1)}','${id(31)}',true);
   INSERT INTO timeax_core.nfc_calendar_open VALUES ('${id(51)}'), ('${id(52)}');
   INSERT INTO timeax_core.nfc_stationary_enrollment VALUES ('${id(51)}',clock_timestamp()+interval '1 day',NULL), ('${id(52)}',clock_timestamp()+interval '1 day',NULL);
   INSERT INTO timeax_core.received_factory_timecards VALUES ('${id(53)}','{"rows":["immutable"]}');
  `);
  const earlierScope=(await db.query("SELECT last_disconnected_at FROM timeax_core.factory_connection_requests WHERE worksite_id=$1",[id(32)])).rows[0].last_disconnected_at;
  assert.ok(earlierScope);
  await call('factory','send',{organizationId:id(2),targetId:id(1),worksiteId:id(32),nip:'8567346215',confirmed:true});
  const fresh=(await call('agency','list',{organizationId:id(1)})).offers[0];
  assert.notEqual(fresh.id,c.id);
  const accept={...oldDecision,id:fresh.id};
  await assert.rejects(call('factory','decide',{...accept,organizationId:id(2),worksiteId:id(32)}),error=>error.code==='42501');
  await assert.rejects(call('agency','decide',accept),error=>error.message==='connection has open NFC shift');
  assert.equal(await link(),'revoked');
  assert.equal((await db.query("SELECT state FROM timeax_core.factory_worker_placements WHERE id=$1",[id(42)])).rows[0].state,'approved');
  await db.query("DELETE FROM timeax_core.nfc_calendar_open WHERE card_id=$1",[id(51)]);
  assert.equal((await call('agency','decide',accept)).state,'accepted');
  assert.equal((await call('agency','decide',accept)).state,'accepted');
  assert.equal(await link(),'active');
  assert.deepEqual((await db.query("SELECT state FROM timeax_core.worksite_organization_grants ORDER BY worksite_id")).rows,[{state:'active'},{state:'active'}]);
  assert.deepEqual((await db.query("SELECT id,state FROM timeax_core.factory_worker_placements ORDER BY id")).rows,
   [{id:id(41),state:'approved'},{id:id(42),state:'revoked'},{id:id(43),state:'pending'}]);
  assert.deepEqual((await db.query("SELECT organization_id,worksite_id,state FROM timeax_core.worksite_membership_grants ORDER BY organization_id,worksite_id")).rows,
   [{organization_id:id(1),worksite_id:id(31),state:'active'},{organization_id:id(1),worksite_id:id(32),state:'revoked'},{organization_id:id(2),worksite_id:id(32),state:'active'}]);
  assert.deepEqual((await db.query("SELECT worksite_id FROM timeax_core.leader_team_assignments")).rows,[{worksite_id:id(31)}]);
  assert.deepEqual((await db.query("SELECT worksite_id FROM timeax_core.factory_roster_links")).rows,[{worksite_id:id(31)}]);
  assert.deepEqual((await db.query("SELECT result FROM timeax_core.factory_timecard_events WHERE action='revoke-placement'")).rows,[{result:{id:id(42),state:'revoked'}}]);
  assert.deepEqual((await db.query("SELECT snapshot FROM timeax_core.received_factory_timecards")).rows,[{snapshot:{rows:['immutable']}}]);
  assert.deepEqual((await db.query("SELECT planned_time_mode,alias FROM timeax_core.agency_worksite_preferences ORDER BY worksite_id")).rows,
   [{planned_time_mode:'nfc_stationary',alias:'Other site'},{planned_time_mode:'leader',alias:'Saved label'}]);
  assert.deepEqual((await db.query("SELECT id,active FROM timeax_core.nfc_calendar_cards ORDER BY id")).rows,[{id:id(51),active:false},{id:id(52),active:true}]);
  assert.deepEqual((await db.query("SELECT card_id,expires_at<=clock_timestamp() AS expired FROM timeax_core.nfc_stationary_enrollment ORDER BY card_id")).rows,
   [{card_id:id(51),expired:true},{card_id:id(52),expired:false}]);
  assert.equal((await db.query("SELECT has_function_privilege('timeax_factory_setup_login','timeax_core.reset_factory_access_for_confirmed_reconnect(uuid,uuid,uuid)','EXECUTE') AS direct")).rows[0].direct,false);

  // Later disconnection stamps again and the same old accepted offer cannot reconnect.
  await db.query("UPDATE timeax_core.factory_connection_requests SET state='revoked' WHERE worksite_id=$1",[id(32)]);
  await db.query("UPDATE timeax_core.worksite_organization_grants SET state='revoked' WHERE worksite_id=$1",[id(32)]);
  assert.ok((await db.query("SELECT last_disconnected_at FROM timeax_core.factory_connection_requests WHERE worksite_id=$1",[id(32)])).rows[0].last_disconnected_at>earlierScope);
  assert.equal((await call('agency','decide',accept)).state,'accepted');
  assert.equal(await link(),'revoked');
  await call('agency','send',send);
  const reverse=(await call('factory','list',{organizationId:id(2)})).offers[0];
  const choose={...approved,id:reverse.id,worksiteId:id(32)};
  await assert.rejects(call('factory','decide',{...choose,worksiteId:id(33)}),error=>error.code==='42501');
  assert.equal((await call('factory','decide',choose)).state,'accepted');
  assert.equal(await link(),'active');
  assert.equal((await db.query("SELECT count(*)::int total FROM timeax_core.factory_timecard_events")).rows[0].total,1);
 }finally{await db.close()}
});
