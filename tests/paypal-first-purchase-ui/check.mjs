import assert from 'node:assert/strict';
const {Window}=await import(process.env.TIMEAX_HAPPY_DOM_MODULE ?? 'happy-dom');
import {handler,cleanup} from './runtime.mjs';
import React,{createElement as e,act} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {I18nextProvider} from 'react-i18next';
import i18next from 'i18next';
const origin='https://timeax-fixture.invalid';
const orgs=['10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003'];
const window=new Window({url:origin}),navigations=[];
Object.defineProperty(window.location,'assign',{value:function(url){navigations.push(url)}});
Object.assign(global,{window,document:window.document,HTMLElement:window.HTMLElement,HTMLDialogElement:window.HTMLDialogElement,CustomEvent:window.CustomEvent,Event:window.Event,IS_REACT_ACT_ENVIRONMENT:true});
const {SubscriptionSummary,SubscriptionCheckoutPreview,PayPalPurchaseReturn}=await import('./build/entry.js');
const inflight=new Set();
function hit(url,options={},withCookie=true){
 const p=Promise.resolve().then(()=>handler(new Request(new URL(url,origin),{
  ...options,headers:{Origin:origin,...(withCookie?{Cookie:'session=fixture'}:{}),...options.headers}
 })));
 inflight.add(p);p.then(()=>inflight.delete(p),()=>inflight.delete(p));return p;
}
global.fetch=hit;
const status=async(url,options,auth)=>{const r=await hit(url,options,auth);return [r.status,await r.json()]};
const post=(path,input,auth)=>status(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)},auth);
const api=(input,auth)=>post('/api/timeax/first-purchase',input,auth);
const button=(root,text)=>[...root.querySelectorAll('button')].find(x=>x.textContent.trim()===text);
async function drain(){for(let i=0;i<5;i++){await act(async()=>{await Promise.allSettled([...inflight]);await new Promise(r=>setImmediate(r));});if(!inflight.size)break;}}
const mount=async(Component,props={},path='/')=>{
 const host=document.body.appendChild(document.createElement('main')),root=createRoot(host);
 await act(async()=>root.render(e(I18nextProvider,{i18n:i18next},e(MemoryRouter,{initialEntries:[path]},e(Component,props)))));
 await drain();
 return [host,async()=>{await act(async()=>root.unmount());host.remove();}];
};
const click=async node=>{assert(node);await act(async()=>node.click());await drain();};
const captures=async()=> (await status('/api/fixture/captures'))[1];
try{
 await i18next.init({lng:'ru',resources:{ru:{translation:{fixture:'fixture'}}}});
 for(const i of [0,1]){
  const organizationId=orgs[i],kind=i===0?'agency':'factory';
  const [before,unmountBefore]=await mount(SubscriptionSummary,{organizationId,kind,used:2});
  assert.match(before.textContent,/Тариф не активирован/);await unmountBefore();
  const [host,unmount]=await mount(SubscriptionCheckoutPreview,{organizationId,kind,lang:'ru',
   plan:{seats:32,baseGross:21900,extraSeats:2,extrasGross:980,gross:22880}});
  await click(button(host,'Итог перед оплатой'));
  const dialog=host.querySelector('dialog[open]');
  assert.match(dialog.textContent,/228,80/);
  const pay=button(dialog,'Оплатить'),auto=dialog.querySelector('input[type=checkbox]');
  assert.equal(pay.disabled,false);await click(auto);assert.equal(pay.disabled,true);
  await click(auto);await click(pay);await unmount();
  const token=new URL(navigations.at(-1)).searchParams.get('token');
  assert.equal(new URL(navigations.at(-1)).origin,'https://www.sandbox.paypal.com');
  assert.deepEqual((await captures()).at(-1),{captures:0,owner:i});
  if(i===0)assert.equal((await post('/api/fixture/new-seller',{}))[0],200);
  const [,approval]=await post('/api/fixture/approve?token='+token,{});
  const back=new URL(approval.back),orderId=back.searchParams.get('order');
  assert.equal(back.searchParams.get('org'),organizationId);
  let [node,dispose]=await mount(PayPalPurchaseReturn,{},back.pathname+back.search+'&cancel=1');
  assert.match(node.textContent,/Возврат без подтверждения оплаты/);assert.equal(button(node,'Проверить оплату'),undefined);await dispose();
  [node,dispose]=await mount(PayPalPurchaseReturn,{},back.pathname+back.search.replace(organizationId,orgs[2]));
  await click(button(node,'Проверить оплату'));assert.match(node.textContent,/Не удалось подтвердить оплату/);await dispose();
  [node,dispose]=await mount(PayPalPurchaseReturn,{},back.pathname+back.search.replace(token,'WRONGTOKEN123'));
  await click(button(node,'Проверить оплату'));assert.match(node.textContent,/Оплата пока не подтверждена/);await dispose();
  assert.equal((await api({action:'finish',organizationId,orderId,providerToken:token},false))[0],401);
  assert.equal((await captures()).at(-1).captures,0);
  for(let n=0;n<2;n++){
   [node,dispose]=await mount(PayPalPurchaseReturn,{},back.pathname+back.search);
   await click(button(node,'Проверить оплату'));assert.match(node.textContent,/Оплата подтверждена.*Места32/);
   assert.match(node.textContent,/228,80/);assert.deepEqual((await captures()).at(-1),{captures:1,owner:i});await dispose();
  }
  [node,dispose]=await mount(SubscriptionSummary,{organizationId,kind,used:2});
  assert.match(node.textContent,/Свободные места30/);await dispose();
  assert.equal((await api({action:'summary',organizationId:orgs[2]}))[0],403);
  console.log(kind+': checkout, fake PayPal, cancellations, wrong token, cross-account, no cookie, duplicate return, 32 seats and correct seller verified');
 }
}catch(e){console.error(e);process.exitCode=1;}finally{await cleanup();await window.happyDOM.close();}
