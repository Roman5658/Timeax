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

test('confirmed save attempts one close; rejected or uncertain records never do',async()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 const originalTimer=globalThis.setTimeout;
 try{
  for(const [state,expected] of [['started',1],['unknown',0],['shift-already-recorded',0]]){
   const el={};const get=id=>el[id]??=( {hidden:true,disabled:true,setAttribute(){},addEventListener(k,fn){this[k]=fn;}} );
   let closeCalls=0,callback;
   globalThis.document={documentElement:{},getElementById:get,hidden:false,addEventListener(){}};
   Object.defineProperty(globalThis,'navigator',{value:{language:'en'},configurable:true});
   globalThis.window={addEventListener(){},matchMedia:()=>({matches:false}),close(){closeCalls++},closed:false};
   globalThis.location={hash:'#tap='+'1'.repeat(32)+'.'+'2'.repeat(32)+'.'+'3'.repeat(16),pathname:'/nfc/stationary-clock'};
   globalThis.history={length:1,replaceState(){location.hash='';}};
   globalThis.fetch=async(path)=>path.endsWith('/claim')
    ?{status:200,json:async()=>({action:'start',offer:'a'.repeat(43),expiresInMs:1000})}
    :state==='shift-already-recorded'
     ?{status:409,json:async()=>({error:'shift-already-recorded'})}
     :{status:200,json:async()=>({state})};
   globalThis.setTimeout=(fn,ms)=>{if(ms===950){callback=fn;return undefined;}return originalTimer(fn,ms);};
   let remembered='pl';
   globalThis.localStorage={getItem:()=>remembered,setItem:(key,value)=>{assert.equal(key,'timeax-language');remembered=value;}};
   setupNfcPanel();
   await new Promise(setImmediate);
   assert.equal(document.documentElement.lang,'pl');
   assert.equal(get('record').textContent,'Rozpocznij zmianę');
   get('language').value='en';get('language').change();
   assert.equal(remembered,'en');
   assert.equal(get('record').textContent,'Start shift');
   assert.equal(get('record').disabled,false);
   await get('record').click();
   callback?.();
   assert.equal(closeCalls,expected);
   assert.equal(get('close-tab').hidden,!expected);
   assert.equal(get('close-hint').hidden,!expected);
   assert.match(get('status').textContent,expected?/Start saved/:state==='shift-already-recorded'?/already recorded.*No new shift/:/uncertain/);
  }
 }finally{
  globalThis.setTimeout=originalTimer;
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
