const orders={
 sandbox:{api:'https://api-m.sandbox.paypal.com',web:'https://www.sandbox.paypal.com'},
 live:{api:'https://api-m.paypal.com',web:'https://www.paypal.com'}
};
const id=/^[A-Z0-9]{8,32}$/;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const secretPattern=/^[A-Za-z0-9_-]{12,200}$/;
const money=x=>(x/100).toFixed(2);
const exact=(v,o)=>v?.currency_code==='PLN'&&v?.value===money(o.gross);
function verifyQuote(o,remote=false){
 if(!uuid.test(o?.organizationId)||!uuid.test(o?.orderId)||!uuid.test(o?.createKey)||!uuid.test(o?.captureKey)||
    o.createKey===o.captureKey||!id.test(o?.merchant)||!Number.isSafeInteger(o.gross)||o.gross<21900||
    o.gross>399900||(remote&&!id.test(o.providerOrder)))throw Error('Invalid persisted checkout quote');
}
function requireScope(payload,o){
 const unit=payload?.purchase_units?.[0];
 if(!id.test(payload?.id)||o.providerOrder&&payload.id!==o.providerOrder||payload.purchase_units?.length!==1||
    unit.reference_id!==o.orderId||unit.payee?.merchant_id!==o.merchant)
  throw Error('PayPal order does not match pinned seller and quote');
 return unit;
}
const postHeaders={'Content-Type':'application/json',Prefer:'return=representation'};
export function createPayPalCheckoutProvider({mode,clientId,clientSecret,merchant,returnOrigin,fetcher=globalThis.fetch}){
 const peer=orders[mode],site=new URL(returnOrigin);
 if(!peer||!secretPattern.test(clientId??'')||!secretPattern.test(clientSecret??'')||!id.test(merchant??'')||
    site.protocol!=='https:'||site.origin!==returnOrigin||site.username||site.password)
  throw Error('Incomplete payment provider settings');
 const token=async()=>{
  const r=await fetcher(peer.api+'/v1/oauth2/token',{method:'POST',redirect:'error',headers:{
   Authorization:'Basic '+Buffer.from(clientId+':'+clientSecret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'
  },body:'grant_type=client_credentials',signal:AbortSignal.timeout(10_000)});
  if(!r.ok)throw Error('PayPal authentication failed');
  const v=await r.json();if(typeof v.access_token!=='string'||!/^[a-zA-Z0-9._~-]{12,3000}$/.test(v.access_token))throw Error('Invalid PayPal token');
  return v.access_token;
 };
 const call=async(path,access,body,key)=>{
  const headers={Authorization:'Bearer '+access,Accept:'application/json'};
  if(body)Object.assign(headers,postHeaders,{'PayPal-Request-Id':key});
  const r=await fetcher(peer.api+'/v2/checkout/orders'+path,{method:body?'POST':'GET',headers,redirect:'error',
   body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10_000)});
  if(!r.ok)throw Error('PayPal order request failed');
  return r.json();
 };
 const approval=(v,o)=>{
  const h=new URL(v.links?.find(x=>['approve','payer-action'].includes(x.rel))?.href??'https://invalid.invalid');
  if(!exact(requireScope(v,o).amount,o)||!['CREATED','PAYER_ACTION_REQUIRED'].includes(v.status)||h.origin!==peer.web||
     h.username||h.password||h.searchParams.get('token')!==v.id)throw Error('Invalid PayPal approval');
  return {id:v.id,approvalUrl:h.href};
 };
 const check=(o,hasRemote)=>{verifyQuote(o,hasRemote);if(o.merchant!==merchant)throw Error('Wrong seller adapter')};
 const verifiedCapture=(f,o)=>{
   const captures=requireScope(f,o).payments?.captures,c=captures?.[0];
   if(f.status!=='COMPLETED'||captures?.length!==1||!id.test(c?.id)||c.status!=='COMPLETED'||
      c.final_capture!==true||!exact(c.amount,o)||typeof c.create_time!=='string'||!Number.isFinite(Date.parse(c.create_time)))return null;
   return {providerOrder:o.providerOrder,capture:c.id,merchant:o.merchant,gross:o.gross,currency:'PLN',
    status:'COMPLETED',final:true,paidAt:new Date(c.create_time).toISOString()};
 };
 return {
  mode,
  async inspectCompleted(o){
   check(o,true);
   const v=await call('/'+o.providerOrder,await token());
   if(!exact(requireScope(v,o).amount,o))throw Error('Wrong provider total');
   return verifiedCapture(v,o);
  },
  async create(o){
   check(o,false);
   const back=returnOrigin+'/billing/paypal-return?order='+o.orderId+'&org='+o.organizationId;
   return approval(await call('',await token(),{intent:'CAPTURE',purchase_units:[
    {reference_id:o.orderId,amount:{value:money(o.gross),currency_code:'PLN'},payee:{merchant_id:o.merchant}}
   ],payment_source:{paypal:{experience_context:{landing_page:'LOGIN',shipping_preference:'NO_SHIPPING',user_action:'PAY_NOW',
    return_url:back,cancel_url:back+'&cancel=1'
   }}}},o.createKey),o);
  },
  async getApproval(o){check(o,true);return approval(await call('/'+o.providerOrder,await token()),o);},
  async confirm(o,{beforeCapture}={}){
   check(o,true);
   const a=await token(),v=await call('/'+o.providerOrder,a);
   if(!exact(requireScope(v,o).amount,o))throw Error('Wrong provider total');
   if(!['APPROVED','COMPLETED'].includes(v.status)||typeof beforeCapture!=='function'||!await beforeCapture())return null;
   const f=v.status==='COMPLETED'?v:await call('/'+o.providerOrder+'/capture',a,{},o.captureKey);
   return verifiedCapture(f,o);
  }
 };
}
