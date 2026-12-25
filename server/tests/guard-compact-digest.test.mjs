import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,X509Certificate} from 'node:crypto';
import {rootCertificates} from 'node:tls';
import {PREFLIGHT_SQL,FUNCTION_CHECK_SQL,createScopedPgLane} from '../lib/scoped-pg.mjs';
import {SESSION_ROLE,SESSION_RPC,SESSION_SQL} from '../lib/web-session-store.mjs';
const host='aws-1-eu-central-1.pooler.supabase.com';
const ca=rootCertificates.find(pem=>{const x=new X509Certificate(pem);return x.ca&&Date.parse(x.validFrom)<Date.now()&&Date.parse(x.validTo)>Date.now()});
const signed='fixture definition';const digest=createHash('sha256').update(signed,'utf8').digest('hex');
test('compact SQL preserves exact UTF8 digest and authority projection instead of returning source text',()=>{
 assert.match(FUNCTION_CHECK_SQL,/pg_catalog\.encode\(pg_catalog\.sha256\(pg_catalog\.convert_to\(pg_catalog\.pg_get_functiondef\(p\.oid\),'UTF8'\)\),'hex'\) AS definition_sha256/);
 assert.doesNotMatch(FUNCTION_CHECK_SQL,/AS definition(?:[,\s]|$)/);
 assert.match(FUNCTION_CHECK_SQL,/prosecdef,p\.proconfig,has_function_privilege/);
 assert.match(PREFLIGHT_SQL,/WITH gate AS MATERIALIZED/);
});
test('fresh digest gate fails closed for malformed source, owner, ACL or SQL drift before any domain call',async()=>{
 let check=0,calls=0;
 const permitted={signature:SESSION_RPC,owner:'postgres',prosecdef:true,allowed:true,grantable:false,proconfig:['search_path=pg_catalog, pg_temp'],definition_sha256:digest};
 let proof={...permitted},ok=true;
 class FixtureClient{
  constructor(options){this.options=options}
  async query(sql){
   if(sql===PREFLIGHT_SQL){check++;return {rows:[{ok,functions:[proof]}]}}
   assert.equal(sql,SESSION_SQL);calls++;return {rows:[{session:null}]};
  }
 }
 class FixturePool{
  constructor(opt){this.client=new opt.Client();assert.equal(this.client.options.ssl.checkServerIdentity(host,{subjectaltname:'DNS:'+host}),undefined);this.client.release=()=>{}}
  on(){}
  async connect(){return this.client}
 }
 const db=createScopedPgLane({host,role:SESSION_ROLE,password:'a'.repeat(48),ca,namespace:'timeax_api',functions:[{signature:SESSION_RPC,owner:'postgres',sha256:digest}],statements:[SESSION_SQL],Client:FixtureClient,Pool:FixturePool});
 await db.query(SESSION_SQL,[]);
 const cases=[
  {definition_sha256:digest.toUpperCase()}, {definition_sha256:null}, {definition_sha256:undefined,definition:signed},
  {definition_sha256:'0'.repeat(64)}, {definition_sha256:{}}, {owner:'wrong_owner'}, {allowed:false}, {grantable:true},
  {proconfig:['search_path=public']}, {prosecdef:false}
 ];
 for(const change of cases){proof={...permitted,...change};await assert.rejects(db.query(SESSION_SQL,[]),/RPC fingerprint preflight denied/)}
 ok=false;proof=permitted;await assert.rejects(db.query(SESSION_SQL,[]),/role preflight/);
 assert.equal(calls,1);assert.equal(check,12);
});

test('combined candidate accepts only exact staged Team successors from the existing C pin',async()=>{
 const {TEAM_FUNCTION,TEAM_SQL}=await import('../lib/team-workflow.server.mjs');
 const C='e90893957ffd000e70f95c78c516c3d9ebb8b40a18626c1fdf2195c32d7a2197';
 const P='36b2d33d39cd4166640b11d32e5d0d4fe13780dc64d78b7f40b5fcae987c37e2';
 const H='43083628cb61dd1f6bb943c16912a102fbd7ca2941f35e9493ef071293a3e520';
 const PH='6e858fa2a35e8b11e7d3d8e9cff64f5998ba504d5c814ee95b564fd429b01135';
 let current=C,calls=0;
 class FixtureClient {
  constructor(options){this.options=options}
  async query(sql){
   if(sql===PREFLIGHT_SQL)return {rows:[{ok:true,functions:[{...TEAM_FUNCTION,allowed:true,grantable:false,prosecdef:true,proconfig:['search_path=pg_catalog, pg_temp'],definition_sha256:current}]}]};
   assert.equal(sql,TEAM_SQL);calls++;return {rows:[{value:{}}]};
  }
 }
 class FixturePool {
  constructor(opt){this.c=new opt.Client();assert.equal(this.c.options.ssl.checkServerIdentity(host,{subjectaltname:'DNS:'+host}),undefined);this.c.release=()=>{}}
  on(){}
  async connect(){return this.c}
 }
 const db=createScopedPgLane({host,role:'timeax_team_login',password:'a'.repeat(48),ca,namespace:'timeax_api',functions:[{...TEAM_FUNCTION,sha256:C}],statements:[TEAM_SQL],Client:FixtureClient,Pool:FixturePool});
 for(const hash of [C,P,H,PH]){current=hash;await db.query(TEAM_SQL,[])}
 current='0'.repeat(64);await assert.rejects(db.query(TEAM_SQL,[]),/RPC fingerprint preflight denied/);
 assert.equal(calls,4);
});
