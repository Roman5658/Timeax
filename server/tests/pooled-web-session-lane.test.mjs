import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,X509Certificate} from 'node:crypto';
import {rootCertificates} from 'node:tls';
import {PREFLIGHT_SQL,createScopedPgLane,scopedPoolSize} from '../lib/scoped-pg.mjs';
import {SESSION_ROLE,SESSION_RPC,SESSION_SQL} from '../lib/web-session-store.mjs';
import {WORKSPACE_ROLE,WORKSPACE_FUNCTIONS} from '../lib/workspace-read.contract.mjs';
import {INTEGRATED_LANES} from '../lib/integrated.contract.mjs';
import {WORKSPACE_SQL} from '../lib/workspace-read.server.mjs';

const host='aws-1-eu-central-1.pooler.supabase.com';
const ca=rootCertificates.find(pem=>{const x=new X509Certificate(pem);return x.ca&&Date.parse(x.validFrom)<Date.now()&&Date.parse(x.validTo)>Date.now()});
const original='fixture definition';
const fingerprint=definition=>createHash('sha256').update(definition,'utf8').digest('hex');
test('scoped session connections can be reused while TLS and per-operation authority checks remain mandatory',async()=>{
 let op=0,checks=0,connections=0,leases=[],definition=original,peer=host;
 class Client{
  constructor(options){this.options=options}
  async verify(){connections++;const err=this.options.ssl.checkServerIdentity(host,{subjectaltname:'DNS:'+peer});if(err)throw err}
  async query(sql){
   if(sql===PREFLIGHT_SQL){checks++;return {rows:[{ok:true,functions:[{signature:SESSION_RPC,owner:'postgres',prosecdef:true,allowed:true,grantable:false,proconfig:['search_path=pg_catalog, pg_temp'],definition_sha256:fingerprint(definition)}]}]}}
   assert.equal(sql,SESSION_SQL);op++;return {rows:[{session:null}]}
  }
 }
 class Pool{
  constructor(options){assert.equal(options.max,4);assert.equal(options.maxLifetimeSeconds,60);this.Client=options.Client}
  on(){}
  async connect(){if(!this.c){this.c=new this.Client();try{await this.c.verify()}catch(e){this.c=null;throw e}}
   this.c.release=problem=>{leases.push(problem?.message??'ok');if(problem)this.c=null};return this.c
  }
 }
 const db=createScopedPgLane({host,role:SESSION_ROLE,password:'a'.repeat(48),ca,namespace:'timeax_api',
  functions:[{signature:SESSION_RPC,owner:'postgres',sha256:createHash('sha256').update(original).digest('hex')}],statements:[SESSION_SQL],Client,Pool});
 await db.preflight();await db.query(SESSION_SQL,[]);await db.query(SESSION_SQL,[]);
 assert.deepEqual({op,checks,connections},{op:2,checks:3,connections:1});
 definition='modified';await assert.rejects(db.query(SESSION_SQL,[]),/fingerprint/);
 assert.equal(op,2);assert.equal(leases.at(-1),'RPC fingerprint preflight denied');
 definition=original;peer='another.example';await assert.rejects(db.query(SESSION_SQL,[]),/Hostname|does not match|altnames/i);
 assert.equal(op,2);
});

test('workspace gate pools four verified connections so one slow read cannot serialize the cabinet',async()=>{
 const calls=[];
 class MockClient {
  constructor(options){this.options=options}
  async query(sql){
   calls.push(sql);
   if(sql===PREFLIGHT_SQL)return {rows:[{ok:true,functions:WORKSPACE_FUNCTIONS.map(({signature,owner})=>({signature,owner,prosecdef:true,allowed:true,grantable:false,proconfig:['search_path=pg_catalog, pg_temp'],definition_sha256:fingerprint(original)}))}]};
   return {rows:[]};
  }
 }
 class MockPool {
  constructor(opt){assert.equal(opt.max,4);this.client=new opt.Client();this.client.release=()=>{};const err=this.client.options.ssl.checkServerIdentity(host,{subjectaltname:'DNS:'+host});assert.equal(err,undefined)}
  on(){}
  async connect(){return this.client}
 }
 const sha256=createHash('sha256').update(original).digest('hex');
 const db=createScopedPgLane({host,role:WORKSPACE_ROLE,password:'b'.repeat(48),ca,namespace:'timeax_api',
  functions:WORKSPACE_FUNCTIONS.map(fn=>({...fn,sha256})),statements:[WORKSPACE_SQL],Client:MockClient,Pool:MockPool});
 await db.query(WORKSPACE_SQL,[]);await db.query(WORKSPACE_SQL,[]);
 assert.deepEqual(calls,[PREFLIGHT_SQL,WORKSPACE_SQL,PREFLIGHT_SQL,WORKSPACE_SQL]);
});

for(const [role,fn,statement,max,idle=30000] of [
 ['timeax_team_login',(await import('../lib/team-workflow.server.mjs')).TEAM_FUNCTION,(await import('../lib/team-workflow.server.mjs')).TEAM_SQL,4],
 [(await import('../lib/inbox.server.mjs')).INBOX_ROLE,{signature:(await import('../lib/inbox.server.mjs')).INBOX_SIGNATURE,owner:'postgres'},(await import('../lib/inbox.server.mjs')).INBOX_SQL,2],
 ...INTEGRATED_LANES.filter(lane=>['names','timecards','factoryTimecards'].includes(lane.id)).map(lane=>[lane.role,lane.functions[0],lane.statements[0],2,15000]),
])test(role+' pools within its role limit and still checks fresh RPC authority',async()=>{
 let opened=0,rpcCalls=0,checks=0,allowed=true;
 class FixtureClient{
  constructor(options){this.options=options}
  async query(sql){
   if(sql===PREFLIGHT_SQL){checks++;return {rows:[{ok:allowed,functions:[{...fn,prosecdef:true,allowed:true,grantable:false,proconfig:['search_path=pg_catalog, pg_temp'],definition_sha256:fingerprint(original)}]}]}}
   assert.equal(sql,statement);rpcCalls++;return {rows:[]};
  }
 }
 class FixturePool{
  constructor(options){
   assert.equal(options.max,max);assert.equal(options.idleTimeoutMillis,idle);opened++;
   this.client=new options.Client();this.client.release=()=>{};
   assert.equal(this.client.options.ssl.checkServerIdentity(host,{subjectaltname:'DNS:'+host}),undefined);
  }
  on(){}
  async connect(){return this.client}
 }
 const db=createScopedPgLane({host,role,password:'a'.repeat(48),ca,namespace:'timeax_api',
  functions:[{...fn,sha256:createHash('sha256').update(original).digest('hex')}],statements:[statement],Client:FixtureClient,Pool:FixturePool});
 await db.preflight();await db.query(statement,[]);await db.query(statement,[]);
 allowed=false;await assert.rejects(db.query(statement,[]),/role preflight/);
 assert.deepEqual({opened,rpcCalls,checks},{opened:1,rpcCalls:2,checks:4});
});

test('office preflight sheds its boot connection without weakening any later role checks',async()=>{
 const {INBOX_ROLE,INBOX_SIGNATURE,INBOX_SQL}=await import('../lib/inbox.server.mjs');
 let checks=0,queries=0;const releases=[];
 class Client{
  constructor(options){this.options=options}
  async query(sql){
   if(sql===PREFLIGHT_SQL){checks++;return {rows:[{ok:true,functions:[{signature:INBOX_SIGNATURE,owner:'postgres',prosecdef:true,allowed:true,grantable:false,proconfig:['search_path=pg_catalog, pg_temp'],definition_sha256:fingerprint(original)}]}]}}
   assert.equal(sql,INBOX_SQL);queries++;return {rows:[]};
  }
 }
 class Pool{
  constructor(options){this.Client=options.Client}
  on(){}
  async connect(){
   const client=new this.Client();
   assert.equal(client.options.ssl.checkServerIdentity(host,{subjectaltname:'DNS:'+host}),undefined);
   client.release=remove=>releases.push(remove);
   return client;
  }
 }
 const db=createScopedPgLane({host,role:INBOX_ROLE,password:'a'.repeat(48),ca,namespace:'timeax_api',
  functions:[{signature:INBOX_SIGNATURE,owner:'postgres',sha256:createHash('sha256').update(original).digest('hex')}],statements:[INBOX_SQL],Client,Pool});
 await db.preflight({discard:true});await db.query(INBOX_SQL,[]);
 assert.deepEqual(releases,[true,undefined]);
 assert.equal(checks,2);assert.equal(queries,1);
});

test('pool ceilings cover entry lanes without exploding total connections',()=>{
 // Entry-path lanes every cabinet request waits on.
 for(const role of [SESSION_ROLE,WORKSPACE_ROLE,'timeax_team_login','timeax_device_session_login'])
  assert.equal(scopedPoolSize(role),4,role);
 // Interactive/polling lanes that previously opened a connection per query.
 for(const role of ['timeax_payroll_login','timeax_factory_registration_login','timeax_account_login',
  'timeax_agency_profile_login','timeax_worker_enrollment_login','timeax_pay_notice_login',
  'timeax_pay_estimate_login','timeax_inbox_login','timeax_web_push_login'])
  assert.equal(scopedPoolSize(role),2,role);
 // Deliberately single-connection role caps and unknown future lanes stay at 1.
 for(const role of ['timeax_billing_profile_login','timeax_enterprise_quote_login',
  'timeax_location_self_signup_login','timeax_nip_management_login','timeax_future_login'])
  assert.equal(scopedPoolSize(role),1,role);
});

test('payroll lane reuses its pooled connections and still preflights every operation',async()=>{
 const lane=INTEGRATED_LANES.find(l=>l.id==='payroll');
 let checks=0,queries=0,opened=0;
 class Client{
  constructor(options){this.options=options}
  async query(sql){
   if(sql===PREFLIGHT_SQL){checks++;return {rows:[{ok:true,functions:[{...lane.functions[0],prosecdef:true,allowed:true,grantable:false,proconfig:['search_path=pg_catalog, pg_temp'],definition_sha256:fingerprint(original)}]}]}}
   queries++;return {rows:[{value:{}}]};
  }
 }
 class Pool{
  constructor(options){assert.equal(options.max,2);opened++;this.Client=options.Client}
  on(){}
  async connect(){const client=new this.Client();client.release=()=>{};
   assert.equal(client.options.ssl.checkServerIdentity(host,{subjectaltname:'DNS:'+host}),undefined);return client}
 }
 const db=createScopedPgLane({host,role:lane.role,password:'a'.repeat(48),ca,namespace:'timeax_api',
  functions:[{...lane.functions[0],sha256:fingerprint(original)}],statements:lane.statements,Client,Pool});
 await db.query(lane.statements[0],[]);await db.query(lane.statements[0],[]);
 assert.deepEqual({opened,checks,queries},{opened:1,checks:2,queries:2});
});
