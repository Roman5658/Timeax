import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createProbe} from './probe.mjs';
const id='PAYPALORDER123',merchant_id='PAYPALMERCH123',auth='f'.repeat(64),guard='Bearer '+auth;
function fixture(t,patch=()=>{}){
 let ref,approved=false, captures=0;const keys=[];
 const purchase=()=>({reference_id:ref,payee:{merchant_id},amount:{value:'219.00',currency_code:'PLN'}});
 const server=createProbe({guard:auth,host:'test-123.onrender.com',client:'sandbox-client-fixture',secret:'sandbox-secret-fixture',
  fetcher:async(url,request)=>{
   const u=new URL(url);assert.equal(u.origin,'https://api-m.sandbox.paypal.com');
   if(u.pathname.endsWith('/token'))return Response.json({access_token:'sandbox_token_12345'});
   if(u.pathname.endsWith('/orders')){
    const input=JSON.parse(request.body);
    ref=input.purchase_units[0].reference_id;
    assert.deepEqual(input.payment_source.paypal.experience_context,{
     landing_page:'LOGIN',shipping_preference:'NO_SHIPPING',user_action:'PAY_NOW',
     return_url:'https://test-123.onrender.com/sandbox/return',
     cancel_url:'https://test-123.onrender.com/sandbox/cancel'
    });
    keys.push(request.headers['PayPal-Request-Id']);
    return Response.json({id,status:'CREATED',purchase_units:[purchase()],links:[{rel:'approve',href:'https://www.sandbox.paypal.com/checkoutnow?token='+id}]});
   }
   if(!u.pathname.endsWith('/capture'))return Response.json({id,status:approved?'APPROVED':'CREATED',purchase_units:[purchase()]});
   captures++;keys.push(request.headers['PayPal-Request-Id']);
   const body={id,status:'COMPLETED',purchase_units:[{...purchase(),payments:{captures:[{id:'PPCAPTURE123',status:'COMPLETED',final_capture:true,amount:purchase().amount}]}}]};
   patch(body);return Response.json(body);
  }
 });
 t.after(()=>server.close());
 const ready=once(server.listen(0,'127.0.0.1'),'listening');
 return {async returnPage(){
  await ready;
  return fetch('http://127.0.0.1:'+server.address().port+'/sandbox/return?token=fake').then(r=>r.text());
 },approve(){approved=true},captures:()=>captures,keys,async send(path,token=guard){
  await ready;
  const r=await fetch('http://127.0.0.1:'+server.address().port+path,{method:'POST',headers:{Authorization:token}});
  return [r.status,await r.json()];
 }};
}
test('approval is required; completion yields one isolated 30-seat fixture even on replay',async t=>{
 const f=fixture(t);
 assert.equal((await f.send('/create','bad'))[0],403);
 assert.equal((await f.send('/capture'))[1].state,'create-first');
 assert.equal((await f.send('/create'))[1].amount,'219.00');
 assert.match(await f.returnPage(),/Poczekaj na weryfikację/);
 assert.equal((await f.send('/capture'))[1].state,'awaiting-buyer');assert.equal(f.captures(),0);
 f.approve();
 const [,receipt]=await f.send('/capture');assert.equal(receipt.fixtureSeats,30);
 assert.deepEqual((await f.send('/capture'))[1],receipt);assert.equal(f.captures(),1);
 assert.equal(new Set(f.keys).size,2);
});
for(const [name,patch] of [
 ['wrong amount',b=>{b.purchase_units[0].payments.captures[0].amount.value='209.00'}],
 ['pending',b=>{b.purchase_units[0].payments.captures[0].status='PENDING'}],
 ['wrong merchant',b=>{b.purchase_units[0].payee.merchant_id='WRONGMERCHANT123'}]
])test(name+' never activates the fixture',async t=>{
 const f=fixture(t,patch);await f.send('/create');f.approve();assert.equal((await f.send('/capture'))[0],502);
 assert.equal((await f.send('/status'))[1].fixtureSeats,undefined);
});
