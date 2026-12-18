import http from 'node:http';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const base='https://api-m.sandbox.paypal.com';
const sku='timeax-sandbox-plan-30';
const value='219.00';
const validId=s=>typeof s==='string'&&/^[A-Z0-9]{8,32}$/.test(s);
const validKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{12,200}$/.test(s);
const isMoney=m=>m?.currency_code==='PLN'&&m.value===value;
const allowHost=s=>/^[a-z0-9-]+\.onrender\.com$/.test(s);
export function createProbe({guard,host,client,secret,fetcher=globalThis.fetch}){
 if(!/^[a-f0-9]{64}$/.test(guard??'')||!allowHost(host??''))throw Error('Missing isolated probe configuration');
 const origin='https://'+host;
 const gate=Buffer.from(guard);
 const createKey=randomUUID(),captureKey=randomUUID();
 const quoteRef=randomUUID();
 let order,receipt,pending=false;
 async function call(path,method,payload,key){
  const tokenRes=await fetcher(base+'/v1/oauth2/token',{method:'POST',redirect:'error',headers:{
   Authorization:'Basic '+Buffer.from(client+':'+secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials',signal:AbortSignal.timeout(10_000)});
  if(!tokenRes.ok)throw Error('sandbox-auth');
  const auth=await tokenRes.json();
  if(typeof auth.access_token!=='string'||!/^[a-zA-Z0-9._~-]{12,3000}$/.test(auth.access_token))throw Error('sandbox-auth-invalid');
  const headers={Authorization:'Bearer '+auth.access_token,Prefer:'return=representation'};
  if(payload){headers['Content-Type']='application/json';headers['PayPal-Request-Id']=key;}
  const res=await fetcher(base+path,{method,headers,redirect:'error',body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(10_000)});
  if(!res.ok)throw Error('sandbox-request');
  return res.json();
 }
 function checkScope(result,expectedId,merchant){
  const unit=result?.purchase_units?.[0];
  if(!validId(result?.id)||(expectedId&&result.id!==expectedId)||result.purchase_units.length!==1||
     unit.reference_id!==quoteRef||!validId(unit.payee?.merchant_id)||
     (merchant&&unit.payee.merchant_id!==merchant))throw Error('sandbox-scope');
  return unit;
 }
 return http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
  const send=(code,json)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(json))};
  if(req.method==='GET'&&req.url==='/health')return send(200,{service:'sandbox-capture-proof'});
  if(req.method==='GET'){
   const page=new URL(req.url,origin);
   if(page.pathname==='/sandbox/return'||page.pathname==='/sandbox/cancel'){
    const cancelled=page.pathname==='/sandbox/cancel';
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    return res.end('<!doctype html><meta charset="utf-8"><title>Timeax PayPal Sandbox</title><h1>'+
     (cancelled?'Test anulowany':'Powrót z PayPal Sandbox')+'</h1><p>'+
     (cancelled?'Nie potwierdzono żadnej płatności.':'To jest test. Poczekaj na weryfikację płatności przez Timeax.')+'</p>');
   }
  }
  if(req.method!=='POST'||!['/create','/capture','/status'].includes(req.url))return send(404,{state:'not-found'});
  const header=req.headers.authorization;
  const given=Buffer.from(typeof header==='string'?header:'');
  const expected=Buffer.concat([Buffer.from('Bearer '),gate]);
  if(given.length!==expected.length||!timingSafeEqual(given,expected))return send(403,{state:'denied'});
  if(!validKey(client)||!validKey(secret))return send(503,{state:'sandbox-config-missing'});
  if(req.url==='/status')return send(200,receipt??{state:order?'awaiting-buyer':'not-started'});
  if(receipt)return send(200,receipt);
  if(pending)return send(409,{state:'try-after-current-request'});
  pending=true;
  try{
   if(req.url==='/create'){
    if(!order){
     const result=await call('/v2/checkout/orders','POST',{intent:'CAPTURE',purchase_units:[
      {reference_id:quoteRef,description:'Timeax Sandbox: 30 seats',amount:{value,currency_code:'PLN'}}
     ],payment_source:{paypal:{experience_context:{
      landing_page:'LOGIN',shipping_preference:'NO_SHIPPING',user_action:'PAY_NOW',
      return_url:origin+'/sandbox/return',cancel_url:origin+'/sandbox/cancel'
     }}}},createKey);
     const unit=checkScope(result);
     const href=new URL((result.links??[]).find(x=>['approve','payer-action'].includes(x.rel))?.href??'https://invalid.invalid');
     if(!['CREATED','PAYER_ACTION_REQUIRED'].includes(result.status)||!isMoney(unit.amount)||
        href.origin!=='https://www.sandbox.paypal.com'||href.username||href.password||
        href.searchParams.get('token')!==result.id)throw Error('sandbox-create-mismatch');
     order={id:result.id,merchant:unit.payee.merchant_id,approvalUrl:href.href};
    }
    return send(200,{state:'awaiting-buyer',currency:'PLN',amount:value,approvalUrl:order.approvalUrl});
   }
   if(!order)return send(409,{state:'create-first'});
   const path='/v2/checkout/orders/'+order.id;
   const check=await call(path,'GET');
   const saved=checkScope(check,order.id,order.merchant);
   if(!isMoney(saved.amount))throw Error('sandbox-order-total');
   if(!['APPROVED','COMPLETED'].includes(check.status))return send(409,{state:'awaiting-buyer'});
   const result=check.status==='COMPLETED'?check:await call(path+'/capture','POST',{},captureKey);
   const unit=checkScope(result,order.id,order.merchant);
   const payment=unit.payments?.captures?.[0];
   if(result.status!=='COMPLETED'||unit.payments?.captures?.length!==1||
      payment.status!=='COMPLETED'||payment.final_capture!==true||!validId(payment.id)||!isMoney(payment.amount))
    throw Error('sandbox-capture-unconfirmed');
   receipt={state:'sandbox-payment-completed',amount:value,currency:'PLN',fixturePlan:sku,fixtureSeats:30};
   return send(200,receipt);
  }catch(e){
   const code=typeof e?.message==='string'&&/^sandbox-[a-z-]+$/.test(e.message)?e.message:'sandbox-unexpected';
   return send(502,{state:'not-confirmed',code});
  }finally{pending=false}
 });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 createProbe({guard:process.env.TIMEAX_PROBE_GUARD,host:process.env.RENDER_EXTERNAL_HOSTNAME,
 client:process.env.TIMEAX_SANDBOX_CLIENT_ID,secret:process.env.TIMEAX_SANDBOX_CLIENT_SECRET})
 .listen(Number(process.env.PORT??10000),'0.0.0.0');
}
