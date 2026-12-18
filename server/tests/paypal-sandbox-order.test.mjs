import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSandboxPaypal} from '../lib/paypal-sandbox-order.mjs';
const seed={amount:11440,localOrderId:'timeax-quote-42',merchantId:'MERCHANT123',remoteOrderId:'ORDER123ABC',createKey:'timeax-create-42',captureKey:'timeax-capture-42'};
const money={currency_code:'PLN',value:'114.40'},payee={merchant_id:seed.merchantId};
function fixture(change=v=>v){
 const calls=[];
 const fx=createSandboxPaypal({clientId:'demo_client_id',clientSecret:'demo_client_secret',fetcher:async(url,request)=>{
  assert.equal(new URL(url).hostname,'api-m.sandbox.paypal.com');
  calls.push([url,request]);const path=new URL(url).pathname;
  if(path==='/v1/oauth2/token')return Response.json({access_token:'sandbox_token_12345'});
  if(path==='/v2/checkout/orders')return Response.json({id:seed.remoteOrderId,status:'CREATED',purchase_units:[{reference_id:seed.localOrderId,amount:money,payee}]});
  return Response.json(change({id:seed.remoteOrderId,status:'COMPLETED',purchase_units:[{reference_id:seed.localOrderId,payee,payments:{captures:[{id:'CAPTURE123ABC',status:'COMPLETED',final_capture:true,amount:money}]}}]}));
 }});
 return {fx,calls};
}
test('uses server-owned PLN total, exact merchant and distinct idempotency keys',async()=>{
 const {fx,calls}=fixture();
 assert.deepEqual(await fx.create(seed),{id:seed.remoteOrderId});
 assert.equal(JSON.parse(calls[1][1].body).purchase_units[0].amount.value,'114.40');
 assert.equal(calls[1][1].headers['PayPal-Request-Id'],seed.createKey);
 const capture=await fx.confirmCapture(seed,seed.remoteOrderId);assert.equal(capture.state,'settled-in-sandbox');
 assert.equal(calls[3][1].headers['PayPal-Request-Id'],seed.captureKey);
});
test('wrong checkout ID is rejected before network',async()=>{
 const {fx,calls}=fixture();
 await assert.rejects(fx.confirmCapture(seed,'ORDER999ABC'),/Unexpected/);assert.equal(calls.length,0);
});
test('pending status, unexpected payee, amount or currency are not accepted as payment',async()=>{
 for(const patch of [
  r=>{r.status='APPROVED';return r},
  r=>{r.purchase_units[0].payee={merchant_id:'OTHER12345'};return r},
  r=>{r.purchase_units[0].payments.captures[0].amount={currency_code:'PLN',value:'114.41'};return r},
  r=>{r.purchase_units[0].payments.captures[0].amount={currency_code:'USD',value:'114.40'};return r},
 ]){
  const {fx}=fixture(patch);await assert.rejects(fx.confirmCapture(seed,seed.remoteOrderId),/Unconfirmed/);
 }
});
