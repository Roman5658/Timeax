import test from 'node:test';
import assert from 'node:assert/strict';
import {createStationaryWeb} from '../tools/nfc-stationary-web/server.mjs';
import {mayCloseNewNfcTab,setupNfcPanel,resolveNfcLanguage} from '../tools/nfc-stationary-web/panel.mjs';

test('only a dedicated fresh NFC browser tab is eligible for close',()=>{
 assert.equal(mayCloseNewNfcTab({openedWithTap:true,historyLength:1,standalone:false}),true);
 for(const x of [{openedWithTap:false,historyLength:1,standalone:false},
  {openedWithTap:true,historyLength:2,standalone:false},{openedWithTap:true,historyLength:1,standalone:true}]){
  assert.equal(mayCloseNewNfcTab(x),false);
 }
});

test('only a confirmed NFC action quietly closes or returns to the cabinet',async()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator'),originalFetch=globalThis.fetch;
 const originalTimer=globalThis.setTimeout,originalClear=globalThis.clearTimeout;
 try{
  for(const s of [
   {state:'started',attempt:1,replace:1},
   {state:'ended',attempt:1,replace:0,closes:true},
   {state:'ended',attempt:0,replace:1,standalone:true},
   {state:'started',attempt:0,replace:1,historyLength:3},
   {state:'started',attempt:1,replace:1,background:true},
   {state:'unknown',attempt:0,replace:0},
   {state:'shift-already-recorded',attempt:0,replace:0},
  ]){
   const el={},docEvents={},winEvents={},timers=new Map();
   const get=id=>el[id]??={hidden:true,disabled:true,setAttribute(){},addEventListener(k,fn){this[k]=fn;}};
   let closeCalls=0,seq=0;const redirects=[];
   globalThis.document={documentElement:{},getElementById:get,hidden:false,addEventListener(k,fn){docEvents[k]=fn}};
   Object.defineProperty(globalThis,'navigator',{value:{language:'en',standalone:s.standalone},configurable:true});
   globalThis.window={addEventListener(k,fn){winEvents[k]=fn},matchMedia:()=>({matches:false}),close(){closeCalls++;if(s.closes)this.closed=true},closed:false};
   globalThis.location={hash:'#tap='+'1'.repeat(32)+'.'+'2'.repeat(32)+'.'+'3'.repeat(16),pathname:'/nfc/stationary-clock',replace(path){redirects.push(path)}};
   globalThis.history={length:s.historyLength??1,replaceState(){location.hash='';}};
   globalThis.fetch=async(path)=>path.endsWith('/claim')
    ?{status:200,json:async()=>({action:s.state==='ended'?'end':'start',offer:'a'.repeat(43),expiresInMs:1000})}
    :s.state==='shift-already-recorded'
     ?{status:409,json:async()=>({error:'shift-already-recorded'})}
     :{status:200,json:async()=>({state:s.state})};
   globalThis.setTimeout=(fn,ms)=>{timers.set(++seq,{fn,ms});return seq;};
   globalThis.clearTimeout=id=>timers.delete(id);
   const elapsed=async()=>{for(const ms of [180,150])for(const [id,t] of timers)if(t.ms===ms){timers.delete(id);t.fn();await Promise.resolve()}};
   let remembered='pl';
   globalThis.localStorage={getItem:()=>remembered,setItem:(key,value)=>{assert.equal(key,'timeax-language');remembered=value;}};
   setupNfcPanel();
   await new Promise(setImmediate);
   assert.equal(document.documentElement.lang,'pl');
   get('language').value='en';get('language').change();
   assert.equal(remembered,'en');
   assert.equal(get('record').textContent,s.state==='ended'?'End shift':'Start shift');
   assert.equal(get('record').disabled,false);
   await get('record').click();
   if(s.background){
    document.hidden=true;docEvents.visibilitychange();await elapsed();
    assert.equal(closeCalls,0);assert.deepEqual(redirects,[]);
    document.hidden=false;docEvents.visibilitychange();
   }
   await elapsed();
   assert.equal(closeCalls,s.attempt);
   assert.deepEqual(redirects,s.replace?['/app']:[]);
   assert.equal(el['close-tab'],undefined);
   assert.equal(el['close-hint'],undefined);
   if(['started','ended'].includes(s.state))assert.equal(get('status').textContent,'');
   else assert.match(get('status').textContent,s.state==='shift-already-recorded'?/already recorded.*No new shift/:/uncertain/);
  }
 }finally{
  globalThis.fetch=originalFetch;globalThis.setTimeout=originalTimer;globalThis.clearTimeout=originalClear;
  if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;
  for(const k of ['document','window','location','history','localStorage'])delete globalThis[k];
 }
});

test('NFC follows the chosen Timeax language before the phone language',()=>{
 const browser={language:'ru-RU',languages:['ru-RU','en-US']};
 assert.equal(resolveNfcLanguage({getItem(key){assert.equal(key,'timeax-language');return 'PL-pl';}},browser),'pl');
 assert.equal(resolveNfcLanguage({getItem:()=>null},browser),'ru');
 assert.equal(resolveNfcLanguage({getItem(){throw Error('disabled')}},browser),'ru');
 assert.equal(resolveNfcLanguage(null,{language:'de-DE',languages:['de-DE','uk-UA']}),'uk');
 assert.equal(resolveNfcLanguage(null,{language:'de-DE'}),'pl');
});

test('NFC record only exposes the reviewed overlap reason and never reports it as a save',async()=>{
 const origin='https://timeax.pl',issuer='test-nfc';
 const make=async (result,policy='direct-calendar')=>createStationaryWeb({
  origin,issuer,enabled:true,policy,
  resolveSession:async()=>({issuer,role:'worker',emailConfirmed:true,isAnonymous:false,
   subject:'10000000-0000-4000-8000-000000000001',sessionKey:'a'.repeat(64),
   dbSessionDigest:'b'.repeat(64),expiresAt:Date.now()+60_000,isActive:async()=>true}),
  verifyTap:async()=>null,store:{policy,reserve:async()=>null,record:async()=>result},
 });
 const send=(handler,action='start')=>handler(new Request(origin+'/api/nfc/stationary-clock/record',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
  body:JSON.stringify({offer:'a'.repeat(43),action}),
 }));
 const overlap=await send(await make({state:'shift-already-recorded'}));
 assert.equal(overlap.status,409);
 assert.deepEqual(await overlap.json(),{error:'shift-already-recorded'});
 for(const [result,action,policy] of [
  [null,'start','direct-calendar'],
  [{state:'shift-already-recorded',unexpected:'hidden'},'start','direct-calendar'],
  [{state:'shift-already-recorded'},'end','direct-calendar'],
  [{state:'shift-already-recorded'},'start','site-presence'],
 ]){
  const failed=await send(await make(result,policy),action);
  assert.equal(failed.status,409);
  assert.deepEqual(await failed.json(),{error:'check-status'});
 }
 const started=await send(await make({state:'started'}));
 assert.equal(started.status,200);
 assert.deepEqual(await started.json(),{state:'started'});
});
