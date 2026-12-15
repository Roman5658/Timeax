import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublicNipHandler,PUBLIC_NIP_SQL,validPublicNip} from '../lib/public-nip.server.mjs';
const origin='https://timeax.pl',path=origin+'/api/timeax/public/nip';
const nip='1234563218',id='10000000-0000-4000-8000-000000000001',site='10000000-0000-4000-8000-000000000002';
const projection={organizationId:id,worksiteId:site,name:'Workplace',address:'Main street 8',kind:'agency',acceptsWorkerApplications:true};
const post=(body={nip},from=origin)=>new Request(path,{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)});
test('exact valid NIP uses a single bounded scoped projection and returns only approved keys',async()=>{
 assert.equal(validPublicNip(nip),true);
 assert.equal(validPublicNip('0000000000'),false);
 const called=[];
 const handler=createPublicNipHandler({origin,lane:{query:async(...a)=>{called.push(a);return {rows:[{result:[projection]}]}}}});
 assert.deepEqual(await (await handler(new Request(path))).json(),{enabled:true});
 for(const input of [{nip:'1234'},{nip:'1234563219'},{nip,startsWith:true},{nip:'9'.repeat(500)}]){
  assert.equal((await handler(post(input))).status,400);
 }
 assert.equal((await handler(post({nip},'https://example.net'))).status,403);
 assert.deepEqual(called,[]);
 const r=await handler(post());
 assert.equal(r.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(await r.json(),{matches:[projection],limited:false});
 assert.deepEqual(called,[[PUBLIC_NIP_SQL,[nip]]]);
 const wrong=createPublicNipHandler({origin,lane:{query:async()=>({rows:[{result:[{...projection,email:'private@example.com'}]}]})}});
 assert.equal((await wrong(post())).status,503);
 assert.deepEqual(await (await createPublicNipHandler({origin})(new Request(path))).json(),{enabled:false});
});
test('caps both simultaneous calls and total admitted requests',async()=>{
 let time=0,count=0,send;
 const handler=createPublicNipHandler({origin,now:()=>time,lane:{query:async()=>{if(++count===1)await new Promise(r=>send=r);return {rows:[{result:[]}]}}}});
 const first=handler(post());
 while(!send)await new Promise(setImmediate);
 assert.equal((await handler(post())).status,429);
 send();assert.equal((await first).status,200);
 for(let i=0;i<11;i++)assert.equal((await handler(post())).status,200);
 assert.equal((await handler(post())).status,429);
 time+=60001;assert.equal((await handler(post())).status,200);
});

test('management HTTP consumes a verified first-party session, explicit consent and exact scoped payload',async()=>{
 const {createPublicNipManagementHandler,NIP_MANAGE_PATH,NIP_MANAGE_SQL}=await import('../lib/public-nip.server.mjs');
 const seen=[];let active=true;
 const actor={state:'verified',isAnonymous:false,emailConfirmed:true,isActive:async()=>active,subject:id,issuer:'fixture'};
 const manage=createPublicNipManagementHandler({origin,resolveSession:async()=>actor,lane:{query:async(...a)=>{
  seen.push(a);return {rows:[{result:{organizationId:id,publicEligible:true,workerSearchEnabled:true,sites:[{id:site,name:'Location',businessAddress:'',fixedAddress:false,published:false}]}}]};
 }}});
 const send=(action,input,from=origin)=>manage(new Request(origin+NIP_MANAGE_PATH,{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify({action,input})}));
 assert.equal((await send('publish',{organizationId:id,worksiteId:site,address:'Street 1',confirmed:false})).status,400);
 assert.equal((await send('worker-search',{organizationId:id,enabled:false},'https://example.net')).status,403);
 assert.equal((await send('get',{organizationId:id})).status,200);
 const input={organizationId:id,worksiteId:site,address:'Business Street 1, 00-940 Warsaw',confirmed:true};
 assert.equal((await send('publish',input)).status,200);
 assert.deepEqual(seen.at(-1),[NIP_MANAGE_SQL,['fixture',id,'publish',input]]);
 active=false;
 assert.equal((await send('unpublish',{organizationId:id,worksiteId:site})).status,401);
});
