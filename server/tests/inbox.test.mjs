import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInboxHandler} from '../lib/inbox.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
const org='a0000000-0000-4000-8000-000000000001',id='a0000000-0000-4000-8000-000000000002',origin='https://timeax.pl';
const body={id,kind:'team-message',state:'archived'};
const request=(a='context',data,from=origin)=>new Request(origin+'/api/inbox/'+org+'/'+a,data?{method:'POST',headers:{origin:from,'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
test('inbox uses verified session and pathname, rejects foreign-origin and invalid updates before database',async()=>{
 const calls=[];
 const s={issuer:ISSUER,subject:'fixture-actor',state:'verified',emailConfirmed:true,isAnonymous:false,expiresAt:10,isActive:async()=>true};
 const handle=createInboxHandler({origin,now:()=>0,resolveSession:async()=>s,store:{invoke:async(...args)=>{calls.push(args);return {state:'archived'}}}});
 assert.equal((await handle(request('set',body,'https://example.org'))).status,403);
 assert.equal((await handle(request('set',{...body,organizationId:id}))).status,400);
 assert.equal((await handle(request('set',{...body,kind:'earlier-shift'}))).status,400);
 assert.equal((await handle(request('set',{...body,id:null}))).status,400);
 assert.deepEqual(calls,[]);
 const response=await handle(request('set',body));
 assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'no-store, private');
 assert.deepEqual(calls,[[s,'set',{...body,organizationId:org}]]);
 s.isActive=async()=>false;
 assert.equal((await handle(request())).status,401);
 assert.equal(calls.length,1);
});


test('receipt read is a dedicated inbox action, never an archive or confirmation',async()=>{
 const calls=[];
 const s={issuer:ISSUER,subject:'fixture-actor',state:'verified',emailConfirmed:true,isAnonymous:false,expiresAt:10,isActive:async()=>true};
 const handle=createInboxHandler({origin,now:()=>0,resolveSession:async()=>s,store:{invoke:async(...args)=>{calls.push(args);return {state:'read'}}}});
 const receipt={id,kind:'factory-receipt',state:'read'};
 for(const value of [{...receipt,state:'archived'},{...receipt,state:'active'},{...receipt,state:'deleted'},{...receipt,state:'approved'},{...receipt,kind:'team-message'}])
  assert.equal((await handle(request('set',value))).status,400);
 assert.deepEqual(calls,[]);
 const response=await handle(request('set',receipt));
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{state:'read'});
 assert.deepEqual(calls,[[s,'set',{...receipt,organizationId:org}]]);
});

test('worker can dismiss a factory decision but not mutate an actionable notification',async()=>{
 const calls=[];
 const s={issuer:ISSUER,subject:'fixture-worker',workspaceRole:'worker',state:'verified',emailConfirmed:true,isAnonymous:false,expiresAt:10,isActive:async()=>true};
 const handle=createInboxHandler({origin,now:()=>0,resolveSession:async()=>s,store:{invoke:async(...args)=>{calls.push(args);return {state:args[2].state}}}});
 for(const kind of ['factory-shift','factory-review','earlier-shift'])assert.equal((await handle(request('set',{...body,kind}))).status,400);
 assert.equal(calls.length,0);
 for(const state of ['archived','active','deleted']){
  const data={...body,kind:'factory-presence',state};
  const response=await handle(request('set',data));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{state});
  assert.deepEqual(calls.at(-1),[s,'set',{...data,organizationId:org}]);
 }
});
