const root='https://api-m.sandbox.paypal.com';
const paypalId=v=>typeof v==='string'&&/^[A-Z0-9]{8,32}$/.test(v);
const idempotencyKey=v=>typeof v==='string'&&/^[a-zA-Z0-9-]{12,38}$/.test(v);
const identifier=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{8,64}$/.test(v);
const value=grosze=>(grosze/100).toFixed(2);
const exactMoney=(m,amount)=>m?.currency_code==='PLN'&&m.value===value(amount);

function validateOrder(v){
 if(!identifier(v?.localOrderId)||!paypalId(v?.merchantId)||!Number.isSafeInteger(v?.amount)||v.amount<100||v.amount>100000000||
    !idempotencyKey(v.createKey)||!idempotencyKey(v.captureKey)||v.createKey===v.captureKey)throw Error('Invalid sandbox order');
}

/** Credentials are supplied by the isolated integration environment, never by checkout.
 * The caller must pass a persisted server quote and store remote IDs before handing off to PayPal.
 * This module cannot use the production API. It does not activate subscriptions or create invoices.
 */
export function createSandboxPaypal({clientId,clientSecret,fetcher=globalThis.fetch}){
 for(const secret of [clientId,clientSecret])if(typeof secret!=='string'||!/^[A-Za-z0-9_-]{12,200}$/.test(secret))throw Error('Missing PayPal Sandbox credentials');
 const token=async()=>{
  const r=await fetcher(root+'/v1/oauth2/token',{method:'POST',redirect:'error',headers:{
   Authorization:'Basic '+Buffer.from(clientId+':'+clientSecret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'
  },body:'grant_type=client_credentials',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('PayPal Sandbox authentication failed');
  const body=await r.json();if(typeof body.access_token!=='string'||!/^[A-Za-z0-9._~-]{12,3000}$/.test(body.access_token))throw Error('Invalid PayPal Sandbox token');
  return body.access_token;
 };
 const post=async(path,key,body,access)=>{
  const r=await fetcher(root+path,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json','PayPal-Request-Id':key,Prefer:'return=representation'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('PayPal Sandbox request failed');
  return r.json();
 };
 return {
  async create(quote){
   validateOrder(quote);
   const result=await post('/v2/checkout/orders',quote.createKey,{intent:'CAPTURE',purchase_units:[
    {reference_id:quote.localOrderId,amount:{currency_code:'PLN',value:value(quote.amount)},payee:{merchant_id:quote.merchantId}}
   ]},await token());
   const units=result.purchase_units;
   if(!paypalId(result.id)||!['CREATED','PAYER_ACTION_REQUIRED','APPROVED'].includes(result.status)||units?.length!==1||
    units[0].reference_id!==quote.localOrderId||units[0].payee?.merchant_id!==quote.merchantId||
    !exactMoney(units[0].amount,quote.amount))throw Error('PayPal Sandbox order scope mismatch');
   return {id:result.id};
  },
  async confirmCapture(quote,remoteId){
   validateOrder(quote);if(!paypalId(remoteId)||remoteId!==quote.remoteOrderId)throw Error('Unexpected PayPal Sandbox order');
   const result=await post('/v2/checkout/orders/'+remoteId+'/capture',quote.captureKey,{},await token());
   const unit=result.purchase_units?.[0],captures=unit?.payments?.captures;
   if(result.id!==remoteId||result.status!=='COMPLETED'||result.purchase_units?.length!==1||
    unit.reference_id!==quote.localOrderId||unit.payee?.merchant_id!==quote.merchantId||captures?.length!==1||
    !paypalId(captures[0].id)||captures[0].status!=='COMPLETED'||captures[0].final_capture!==true||
    !exactMoney(captures[0].amount,quote.amount))throw Error('Unconfirmed PayPal Sandbox capture');
   return {state:'settled-in-sandbox',currency:'PLN',amount:quote.amount,remoteOrderId:remoteId,captureId:captures[0].id};
  }
 };
}
