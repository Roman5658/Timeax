import test from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {brotliDecompressSync,gunzipSync} from 'node:zlib';
import {createRuntimeServer} from '../lib/node-host.mjs';

const asset='/assets/hosted-TKpUPfXU.js';
const css='/assets/hosted-BF83a317.css';
const image='/assets/timeax-brand-CYBis2dH.webp';
const imageBody=Buffer.from('synthetic WebP variant');
const body=Buffer.from('console.log("repeated synthetic script content");\n'.repeat(100));
const sheet=Buffer.from('.synthetic { color: plum; }\n'.repeat(100));
const origin='https://timeax.pl';
const runtime={state:'test',handler:async ()=>new Response(JSON.stringify({state:'synthetic-session'}),{
 headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','Vary':'Cookie'}})};

async function fixture(t,localReload=false,html='<!doctype html><body><main>Test source</main></body>',siteOrigin=origin) {
 const publicDir=await mkdtemp(join(tmpdir(),'timeax-static-http-test-'));
 t.after(()=>rm(publicDir,{recursive:true,force:true}));
 await mkdir(join(publicDir,'assets'));
 await Promise.all([
  writeFile(join(publicDir,'index.html'),html),
  writeFile(join(publicDir,asset.slice(1)),body),
  writeFile(join(publicDir,css.slice(1)),sheet),
  writeFile(join(publicDir,image.slice(1)),imageBody),
  writeFile(join(publicDir,'logo.webp'),imageBody),
  writeFile(join(publicDir,'assets','helper.js'),body),
  writeFile(join(publicDir,'assets','ticket-Aa1Bb2Cc.svg'),'<svg xmlns="http://www.w3.org/2000/svg"/>'),
  writeFile(join(publicDir,'apple-touch-icon.png'),imageBody),
  writeFile(join(publicDir,'timeax.webmanifest'),'{"name":"Timeax"}'),
  writeFile(join(publicDir,'timeax-push-sw.js'),'self.addEventListener("push",()=>{})'),
 ]);
 const server=await createRuntimeServer({runtime,origin:localReload?'http://127.0.0.1:55081':siteOrigin,publicDir,localReload});
 await new Promise((resolve,reject)=>server.on('error',reject).listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const get=(path,encoding,method='GET',host=localReload?'127.0.0.1:55081':'timeax.pl',extra={})=>new Promise((resolve,reject)=>{
  const r=request({host:'127.0.0.1',port:server.address().port,path,method,headers:{
   host,...(encoding===undefined?{}:{'Accept-Encoding':encoding}),...extra,
  }},res=>{
   const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,h:res.headers,body:Buffer.concat(chunks)}));res.on('error',reject);
  });
  r.on('error',reject);r.end();
 });
 return {get,html};
}

test('content-hashed text negotiates Brotli, GZip or identity and caches each representation',async t=>{
 const {get}=await fixture(t);
 const br=await get(asset,'gzip, br');
 assert.equal(br.status,200);
 assert.equal(br.h['content-type'],'text/javascript; charset=utf-8');
 assert.equal(br.h['content-encoding'],'br');
 assert.equal(br.h['cache-control'],'public, max-age=31536000, immutable');
 assert.equal(br.h.vary,'Accept-Encoding');
 assert.equal(Number(br.h['content-length']),br.body.length);
 assert.ok(br.body.length<body.length);
 assert.deepEqual(brotliDecompressSync(br.body),body);
 assert.deepEqual(brotliDecompressSync((await get(css,'br')).body),sheet);
 const gzip=await get(asset,'br;q=0.5, GZIP;q=0.9, identity;q=0.1');
 assert.equal(gzip.h['content-encoding'],'gzip');
 assert.deepEqual(gunzipSync(gzip.body),body);
 for(const encoding of [undefined,'br;q=0,gzip;q=0','identity','gzip;q=0.2,identity;q=0.7','*;q=0,identity;q=1']){
  const original=await get(asset,encoding);
  assert.equal(original.h['content-encoding'],undefined);
  assert.equal(original.h.vary,'Accept-Encoding');
  assert.deepEqual(original.body,body);
 }
 const wildcard=await get(asset,'*;q=0.7,br;q=0');
 assert.equal(wildcard.h['content-encoding'],'gzip');
 const notAcceptable=await get(asset,'*;q=0');
 assert.equal(notAcceptable.status,406);
 assert.equal(notAcceptable.h['cache-control'],'no-store');
 assert.equal(notAcceptable.h.vary,'Accept-Encoding');
 const head=await get(asset,'br','HEAD');
 assert.equal(head.body.length,0);
 for(const key of ['content-type','content-encoding','cache-control','content-length','vary']){
  assert.equal(head.h[key],br.h[key]);
 }
});

test('only the canonical production homepage is indexable and appears in the sitemap',async t=>{
 const html=await readFile(new URL('../../hosted.html',import.meta.url),'utf8');
 const {get}=await fixture(t,false,html);
 for(const path of ['/','/?utm_source=demo']){
  const page=await get(path);
  assert.equal(page.status,200);
  assert.equal(page.h['x-robots-tag'],undefined);
  assert.doesNotMatch(page.body.toString(),/noindex/);
  assert.match(page.body.toString(),/<link rel="canonical" href="https:\/\/timeax\.pl\/"/);
  assert.match(page.body.toString(),/<title>Timeax \| Ewidencja czasu pracy dla agencji<\/title>/);
  assert.match(page.body.toString(),/<meta name="description" content="Timeax/);
 }
 for(const path of ['/app','/login','/register','/workspace/test','/privacy','/index.html']){
  const page=await get(path);
  assert.equal(page.h['x-robots-tag'],'noindex, nofollow');
  assert.match(page.body.toString(),/noindex,nofollow/);
 }
 const robots=await get('/robots.txt');
 assert.match(robots.h['content-type'],/^text\/plain/);
 assert.match(robots.body.toString(),/Sitemap: https:\/\/timeax\.pl\/sitemap\.xml/);
 const sitemap=await get('/sitemap.xml');
 assert.match(sitemap.h['content-type'],/^application\/xml/);
 assert.deepEqual([...sitemap.body.toString().matchAll(/<loc>(.*?)<\/loc>/g)].map(match=>match[1]),['https://timeax.pl/']);
 assert.equal((await get('/sitemap.xml',undefined,'HEAD')).body.length,0);
 for(const host of ['www.timeax.pl','preview.onrender.com']){
  assert.equal((await get('/',undefined,'GET',host)).h['x-robots-tag'],'noindex, nofollow');
  assert.doesNotMatch((await get('/robots.txt',undefined,'GET',host)).body.toString(),/Sitemap:/);
  assert.equal((await get('/sitemap.xml',undefined,'GET',host)).status,404);
 }
 const stage=await fixture(t,false,html,'https://staging.invalid');
 assert.equal((await stage.get('/')).h['x-robots-tag'],'noindex, nofollow');
 const dev=await fixture(t,true,html);
 assert.equal((await dev.get('/')).h['x-robots-tag'],'noindex, nofollow');
});

test('shell revalidates, hashed SVG is immutable, auth and unhashed JS stay uncached',async t=>{
 const {get,html}=await fixture(t);
 for(const path of ['/','/login','/index.html']){
  const value=await get(path,'gzip,br');
  assert.equal(value.status,200);
  assert.equal(value.h['cache-control'],'no-cache');
  assert.ok(value.h.etag);
  assert.equal(value.h['content-encoding'],undefined);
  assert.equal(value.body.toString(),html);
  const revalidated=await get(path,undefined,'GET','timeax.pl',{'If-None-Match':value.h.etag});
  assert.equal(revalidated.status,304);
  assert.equal(revalidated.body.length,0);
  assert.equal(revalidated.h.etag,value.h.etag);
 }
 const svg=await get('/assets/ticket-Aa1Bb2Cc.svg','gzip,br');
 assert.equal(svg.h['cache-control'],'public, max-age=31536000, immutable');
 for(const path of ['/assets/helper.js','/healthz','/v1/session/timeax-email','/api/test']){
  const value=await get(path,'gzip,br');
  assert.equal(value.status,200);
  assert.match(value.h['cache-control'],/no-store/);
  assert.equal(value.h['content-encoding'],undefined);
  if(path.startsWith('/api/')||path.startsWith('/v1/'))assert.equal(value.h.vary,'Cookie');
 }
});

test('icons and manifest are publicly cacheable with ETags; the push worker revalidates',async t=>{
 const {get}=await fixture(t);
 const icon=await get('/apple-touch-icon.png');
 assert.equal(icon.h['cache-control'],'public, max-age=86400, stale-while-revalidate=604800');
 assert.ok(icon.h.etag);
 assert.equal(Number(icon.h['content-length']),icon.body.length);
 const icon304=await get('/apple-touch-icon.png',undefined,'GET','timeax.pl',{'If-None-Match':icon.h.etag});
 assert.equal(icon304.status,304);
 assert.equal(icon304.body.length,0);
 const manifest=await get('/timeax.webmanifest');
 assert.equal(manifest.h['cache-control'],'public, max-age=3600, must-revalidate');
 assert.ok(manifest.h.etag);
 const worker=await get('/timeax-push-sw.js');
 assert.equal(worker.h['cache-control'],'no-cache');
 assert.ok(worker.h.etag);
 const local=await fixture(t,true);
 for(const path of ['/apple-touch-icon.png','/timeax.webmanifest','/timeax-push-sw.js','/'])
  assert.equal((await local.get(path)).h['cache-control'],'no-store',path);
});

test('fingerprinted WebP is delivered as an immutable image without recompression',async t=>{
 const {get}=await fixture(t);
 const value=await get(image,'br,gzip');
 assert.equal(value.status,200);
 assert.equal(value.h['content-type'],'image/webp');
 assert.equal(value.h['cache-control'],'public, max-age=31536000, immutable');
 assert.equal(value.h['content-encoding'],undefined);
 assert.deepEqual(value.body,imageBody);
 assert.equal((await get('/logo.webp')).h['cache-control'],'public, max-age=86400, stale-while-revalidate=604800');
 const local=await fixture(t,true);
 assert.equal((await local.get(image)).h['cache-control'],'no-store');
});

test('local live reload continues to serve raw uncached assets',async t=>{
 const {get}=await fixture(t,true);
 const result=await get(asset,'br,gzip');
 assert.equal(result.status,200);
 assert.equal(result.h['content-encoding'],undefined);
 assert.equal(result.h['cache-control'],'no-store');
 assert.deepEqual(result.body,body);
});

test('HSTS is sent for the HTTPS origin (static and API) and not on local HTTP',async t=>{
 const {get}=await fixture(t);
 assert.equal((await get('/')).h['strict-transport-security'],'max-age=31536000');
 assert.equal((await get('/api/timeax/auth/public/password',undefined,'POST')).h['strict-transport-security'],'max-age=31536000');
 const local=await fixture(t,true);
 assert.equal((await local.get('/')).h['strict-transport-security'],undefined);
});
