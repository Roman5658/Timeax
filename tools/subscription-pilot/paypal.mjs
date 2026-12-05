// Orders v2, sandbox only. This module cannot use the live PayPal API.
const api = 'https://api-m.sandbox.paypal.com';
const iso = /^[A-Z0-9]{8,40}$/;
const amount = cents => (cents / 100).toFixed(2);
export function sandboxPayPal({client, secret, request = fetch}) {
 if (!client || !secret) throw Error('sandbox-credentials-required');
 async function send(path, options) {
  const r = await request(api + path, {...options,redirect:'error',signal:AbortSignal.timeout(12000)});
  if (!r.ok) throw Error('sandbox-paypal-' + r.status);
  return r.json();
 }
 async function call(path, body, requestId) {
  const auth = await send('/v1/oauth2/token',{method:'POST',
   headers:{Authorization:'Basic '+Buffer.from(client+':'+secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials'});
  if(typeof auth.access_token!=='string'||!auth.access_token) throw Error('sandbox-invalid-response');
  return send(path,{ method:body?'POST':'GET',headers:{Authorization:'Bearer '+auth.access_token,
   'Content-Type':'application/json',Prefer:'return=representation',...(requestId?{'PayPal-Request-Id':requestId}:{})},
   body:body?JSON.stringify(body):undefined});
 }
 function unitMatches(order, quote){
  const units=order?.purchase_units, unit=units?.[0];
  return units?.length===1 && unit?.custom_id===quote.id
   && unit.amount?.currency_code==='PLN' && unit.amount?.value===amount(quote.cents);
 }
 return {
  async create(quote,origin) {
   const order=await call('/v2/checkout/orders',{intent:'CAPTURE',purchase_units:[{custom_id:quote.id,amount:{currency_code:'PLN',value:amount(quote.cents)}}],
    payment_source:{paypal:{experience_context:{user_action:'PAY_NOW',shipping_preference:'NO_SHIPPING',
     return_url:origin+'/?return='+quote.id,cancel_url:origin+'/?cancel='+quote.id}}}},quote.id);
   if(!iso.test(order?.id??'')) throw Error('sandbox-invalid-order');
   const href=order.links?.find(x=>['payer-action','approve'].includes(x.rel))?.href;
   const url=new URL(href);
   if(url.origin!=='https://www.sandbox.paypal.com'||url.username||url.password||url.searchParams.get('token')!==order.id)throw Error('sandbox-invalid-approval');
   return {id:order.id,approve:url.href};
  },
  async capture(quote) {
   if(!iso.test(quote.providerId))throw Error('sandbox-invalid-order');
   const path='/v2/checkout/orders/'+quote.providerId;
   const before=await call(path);
   if(before.id!==quote.providerId||!unitMatches(before,quote))throw Error('sandbox-order-mismatch');
   if(!['APPROVED','COMPLETED'].includes(before.status))throw Error('sandbox-not-approved');
   const result=before.status==='COMPLETED'?before:await call(path+'/capture',{},quote.captureKey);
   const detail=result.purchase_units?.[0]?.payments?.captures;
   const capture=detail?.[0];
   if(result.id!==quote.providerId||result.status!=='COMPLETED'||!unitMatches(result,quote)||detail?.length!==1
    ||capture?.status!=='COMPLETED'||capture.amount?.currency_code!=='PLN'||capture.amount?.value!==amount(quote.cents)||!iso.test(capture.id??''))throw Error('sandbox-payment-unconfirmed');
   return capture.id;
  }
 };
}
