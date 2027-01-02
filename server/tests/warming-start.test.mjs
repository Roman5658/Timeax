import test from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {brotliDecompressSync} from 'node:zlib';
import {createRuntimeServer,createDeferredRuntime} from '../lib/node-host.mjs';

const asset='/assets/hosted-TKpUPfXU.js';
const body=Buffer.from('console.log("synthetic");\n'.repeat(100));

async function fixture(t,runtime,options={}){
 const publicDir=await mkdtemp(join(tmpdir(),'timeax-warming-test-'));
 t.after(()=>rm(publicDir,{recursive:true,force:true}));
 await mkdir(join(publicDir,'assets'));
 await writeFile(join(publicDir,'index.html'),'<!doctype html><body><main>Landing</main></body>');
 await writeFile(join(publicDir,asset.slice(1)),body);
 const server=await createRuntimeServer({runtime,origin:'https://timeax.pl',publicDir,...options});
 await new Promise((resolve,reject)=>server.on('error',reject).listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const get=(path,headers={},method='GET',payload)=>new Promise((resolve,reject)=>{
  const r=request({host:'127.0.0.1',port:server.address().port,path,method,
   headers:{host:'timeax.pl',...headers}},res=>{
   const chunks=[];res.on('data',c=>chunks.push(c));
   res.on('end',()=>resolve({status:res.statusCode,h:res.headers,body:Buffer.concat(chunks)}));
   res.on('error',reject);
  });
  r.on('error',reject);r.end(payload);
 });
 return {server,get};
}

test('landing serves while lanes warm up; API answers honest 503 warming, then works',async t=>{
 let release;
 const assembly=new Promise(resolve=>{release=resolve});
 const runtime=createDeferredRuntime(assembly);
 const {get}=await fixture(t,runtime);
 const landing=await get('/');
 assert.equal(landing.status,200);
 assert.match(landing.body.toString(),/Landing/);
 const api=await get('/api/team/context',{'Content-Type':'application/json'},'POST','{}');
 assert.equal(api.status,503);
 assert.deepEqual(JSON.parse(api.body.toString()),{error:'warming',state:'warming'});
 assert.equal(api.h['retry-after'],'2');
 const health=await get('/healthz');
 assert.equal(JSON.parse(health.body.toString()).status,'warming');
 const ready=await get('/readyz');
 assert.equal(ready.status,503);
 assert.equal(JSON.parse(ready.body.toString()).state,'warming');
 release({state:'public-email-auth',publicRegistrationEnabled:true,
  preflight:async()=>true,
  handler:async()=>Response.json({ok:true})});
 await runtime.ready;
 const after=await get('/api/team/context');
 assert.equal(after.status,200);
 assert.deepEqual(JSON.parse(after.body.toString()),{ok:true});
 assert.equal((await get('/readyz')).status,200);
});

test('assembled public-email runtime without a repeat preflight is ready, not closed',async t=>{
 const runtime=createDeferredRuntime(Promise.resolve({state:'public-email-auth',
  publicRegistrationEnabled:true,handler:async()=>Response.json({ok:true})}));
 const {get}=await fixture(t,runtime);
 await runtime.ready;
 assert.equal((await get('/readyz')).status,200);
 assert.equal(JSON.parse((await get('/healthz')).body.toString()).status,'public-email-auth');
});

test('failed assembly stays closed instead of pretending to warm forever',async()=>{
 const runtime=createDeferredRuntime(Promise.reject(Error('DB role preflight denied')));
 await assert.rejects(runtime.ready,/preflight/);
 assert.equal(runtime.state,'closed');
 const response=await runtime.handler(new Request('https://timeax.pl/api/team/context'));
 assert.equal(response.status,503);
 assert.deepEqual(await response.json(),{error:'unavailable',state:'closed'});
});

test('deferred compression serves identity immediately and Brotli once ready',async t=>{
 const runtime={state:'test',handler:async()=>Response.json({ok:true})};
 const {server,get}=await fixture(t,runtime,{deferCompression:true});
 const first=await get(asset,{'Accept-Encoding':'br'});
 assert.equal(first.status,200);
 // Either identity (compression still running) or Brotli (already done).
 assert.deepEqual(first.h['content-encoding']==='br'?brotliDecompressSync(first.body):first.body,body);
 await server.compressionReady;
 const compressed=await get(asset,{'Accept-Encoding':'br'});
 assert.equal(compressed.h['content-encoding'],'br');
 assert.deepEqual(brotliDecompressSync(compressed.body),body);
});
