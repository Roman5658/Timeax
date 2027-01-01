import test from 'node:test';
import assert from 'node:assert/strict';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createTeamHandler} from '../lib/team-workflow.server.mjs';
import {projectTeamHome} from '../lib/team-home.mjs';
const id=n=>'73000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),member=id(2),other=id(3),origin='https://timeax.example.test',url=origin+'/api/team/'+org+'/home?month=2026-12';
const actor={state:'verified',issuer:ISSUER,subject:'fixture',emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+1e6,isActive:async()=>true,workspaceRole:'agency_admin',workspaceMembershipId:member,sessionKey:'fixture'};
const entry=(n,kind,payload,read=false)=>({id:id(n),kind,payload,read,outgoing:false,siteId:id(9),sender:other,revision:1,createdAt:'2026-12-01T10:00:00Z',state:'active',recipients:[],recipientCount:null});
const full={organizationId:org,membershipId:member,role:'agency_admin',unread:2,entries:[entry(4,'message',{text:'secret old unread'}),entry(5,'message',{text:'secret old read'},true),entry(6,'absence',{dateFrom:'2026-10-01',dateTo:'2026-10-05'}),entry(7,'absence',{dateFrom:'2026-11-30',dateTo:'2026-12-02'},true)],sites:[],templates:[],agencySchedule:[],recipients:[{secret:'private'}],invitations:[{email:'secret'}]};
const handler=(invoke,session=actor)=>createTeamHandler({origin,resolveSession:async()=>session,store:{invoke}});
const compact=projectTeamHome(full,org,'2026-12');
test('home GET requests selected month and only authorized minimal calendar/unread fields; badge remains all-period; 304 rechecks',async()=>{
 let count=0,checks=0;
 const h=handler(async(s,action,input)=>{count++;assert.equal(action,'home');assert.deepEqual(input,{month:'2026-12',organizationId:org});return {...compact,unwanted:'secret'};},{...actor,isActive:async()=>{checks++;return true}});
 const r=await h(new Request(url));assert.equal(r.status,200);const data=await r.json();assert.deepEqual(data,compact);
 assert.equal(JSON.stringify(data).includes('secret'),false);assert.equal(data.badge.unread,2);assert.equal(data.badge.keys.length,2);assert.equal(data.entries.length,2);
 const tag=r.headers.get('etag');assert.ok(tag);
 assert.equal((await h(new Request(url,{headers:{'if-none-match':tag}}))).status,304);assert.equal(count,2);assert.equal(checks,4);
});
test('app-first fallback only exact unsupported action, scoped output equivalent; denial, invalid input and revoked actor fail closed',async()=>{
 let calls=[];const h=handler(async(s,action,input)=>{calls.push(action);if(action==='home')throw Object.assign(Error('Operation required'),{code:'22023'});assert.deepEqual(input,{organizationId:org});return full;});
 const result=await h(new Request(url));assert.equal(result.status,200);assert.deepEqual(await result.json(),compact);assert.deepEqual(calls,['home','context']);
 for(const path of ['?month=2026-13','?month=2026-12&member=foreign','?month=2026-12&month=2026-12',''])assert.equal((await handler(async()=>assert.fail())(new Request(url.split('?')[0]+path))).status,400);
 for(const role of ['factory_admin','team_leader','accountant'])assert.equal((await handler(async()=>assert.fail(),{...actor,workspaceRole:role})(new Request(url))).status,403);
 assert.equal((await handler(async()=>({...compact,scopeMonth:'2026-11'}))(new Request(url))).status,503);
 assert.equal((await handler(async()=>({...compact,organizationId:other}))(new Request(url))).status,503);
 assert.equal((await handler(async()=>({...compact,badge:{...compact.badge,membershipId:other}}))(new Request(url))).status,503);
 let denied=0;assert.equal((await handler(async()=>{denied++;throw Object.assign(Error('Own membership required'),{code:'42501'})})(new Request(url))).status,403);assert.equal(denied,2);
 // Cabinet owner: month-scoped home denied by RPC, plain context allowed -> data still loads.
 const ownerCalls=[];const owner=handler(async(s,action)=>{ownerCalls.push(action);if(action==='home')throw Object.assign(Error('Own membership required'),{code:'42501'});return full;});
 const ownerResult=await owner(new Request(url));assert.equal(ownerResult.status,200);assert.deepEqual(await ownerResult.json(),compact);assert.deepEqual(ownerCalls,['home','context']);
 let active=0;assert.equal((await handler(async()=>compact,{...actor,isActive:async()=>++active===1})(new Request(url))).status,401);
});
