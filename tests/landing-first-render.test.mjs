import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Writable} from 'node:stream';
import {createElement as h} from 'react';
import {renderToPipeableStream} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import {createServer} from 'vite';

function render(element){
 return new Promise((resolve,reject)=>{
  let html='';
  const out=new Writable({write(chunk,_encoding,done){html+=chunk.toString();done()}});
  const stream=renderToPipeableStream(element,{onAllReady(){stream.pipe(out)},onError:reject});
  out.on('finish',()=>resolve(html));
 });
}

// The landing page must be the first screen: rendering it may not wait for
// the session check (effects do not run during this render at all) or for
// the dictionary chunk. The installed launch keeps its splash instead.
test('browser entry renders the landing immediately; installed launch keeps the splash',async()=>{
 const original={location:globalThis.location,document:globalThis.document,window:globalThis.window};
 globalThis.location=new URL('https://timeax.pl/');
 globalThis.document={documentElement:{lang:'pl'}};
 globalThis.window={location:globalThis.location,matchMedia:()=>({matches:false}),
  fetch:()=>{throw Error('session check must not block the first render')}};
 const vite=await createServer({configFile:'vite.hosted.config.ts',server:{middlewareMode:true,ws:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
 try{
  const {InstalledAppResume}=await vite.ssrLoadModule('/src/hosted/InstalledAppResume.tsx');
  const page=url=>render(h(MemoryRouter,{initialEntries:[url]},
   h(InstalledAppResume,null,h('main',null,'landing-marker'))));
  for(const url of ['/','/login']){
   const html=await page(url);
   assert.match(html,/landing-marker/,url);
   assert.doesNotMatch(html,/boot-scene/,url);
  }
  const installed=await page('/app');
  assert.doesNotMatch(installed,/landing-marker/);
  assert.match(installed,/boot-scene/);
  assert.match(installed,/0 s|0 с/);
 }finally{
  await vite.close();
  globalThis.location=original.location;
  globalThis.document=original.document;
  globalThis.window=original.window;
 }
});
