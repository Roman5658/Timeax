import test from 'node:test';
import assert from 'node:assert/strict';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createTeamHandler,validatedTeamBadge} from '../lib/team-workflow.server.mjs';
import {validTeamBadge} from '../../src/hosted/team-badge.ts';
const id=n=>'73000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),member=id(2),other=id(3),origin='https://timeax.example.test',url=origin+'/api/team/'+org+'/badge';
const base={state:'verified',issuer:ISSUER,subject:'fixture',emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+1e6,isActive:async()=>true,workspaceRole:'worker',workspaceMembershipId:member,sessionKey:'fixture'};
const badge={organizationId:org,membershipId:member,role:'worker',unread:2,keys:['team-message-'+id(4),'team-notice-'+id(5)]};
const run=(invoke,actor=base)=>createTeamHandler({origin,resolveSession:async()=>actor,store:{invoke}});
test('badge GET uses one scoped query, returns only count and disposition keys; 304 still performs live auth and query',async()=>{
 let calls=0,checks=0;
 const actor={...base,isActive:async()=>{checks++;return true}};
 const handler=run(async(s,action,input)=>{calls++;assert.equal(action,'badge');assert.equal(s.subject,base.subject);assert.deepEqual(input,{organizationId:org});return {...badge,secret:'not returned'}},actor);
 const first=await handler(new Request(url));assert.equal(first.status,200);assert.deepEqual(await first.json(),badge);
 assert.equal(calls,1);assert.equal(checks,2);
 const tag=first.headers.get('etag');if(tag){const repeated=await handler(new Request(url,{headers:{'if-none-match':tag}}));assert.equal(repeated.status,304);assert.equal(calls,2);assert.equal(checks,4);}
});
test('old Team procedure compatibility uses exact fallback error and existing scoped context; arbitrary denial is never retried',async()=>{
 const calls=[];const handler=run(async(_,action)=>{calls.push(action);if(action==='badge')throw Object.assign(Error('Operation required'),{code:'22023'});
 return {...badge,entries:[{id:id(4),kind:'message',read:false,outgoing:false,payload:{text:'private'}},{id:id(5),kind:'schedule',read:false,outgoing:false,payload:{secret:'private'}},{id:id(6),kind:'message',read:true,outgoing:false}],recipients:[{secret:'hidden'}]};});
 const r=await handler(new Request(url));assert.equal(r.status,200);assert.deepEqual(await r.json(),badge);assert.deepEqual(calls,['badge','context']);
 let denied=0;const separate=run(async()=>{denied++;throw Object.assign(Error('Own membership required'),{code:'42501'});});assert.equal((await separate(new Request(url))).status,403);assert.equal(denied,1);
});
test('cross workspace, wrong member, invalid IDs, duplicates, forged origin, and revocation cannot surface count',async()=>{
 for(const bad of [{...badge,organizationId:other},{...badge,membershipId:other},{...badge,role:'factory_admin'},{...badge,keys:['nfc-secret-'+id(4)]},{...badge,keys:[badge.keys[0],badge.keys[0]]},{...badge,unread:0}]){
  assert.equal((await run(async()=>bad)(new Request(url))).status,503);
 }
 assert.equal(validTeamBadge(badge,org,member),true);assert.equal(validTeamBadge(badge,other,member),false);
 assert.equal(validatedTeamBadge(badge,org,base).unread,2);
 assert.equal((await run(async()=>assert.fail('forged origin'))(new Request(url,{headers:{origin:'https://other.example.test'}}))).status,403);
 let active=0;assert.equal((await run(async()=>badge,{...base,isActive:async()=>++active===1})(new Request(url))).status,401);
});
