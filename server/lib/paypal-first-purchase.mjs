import {readBody} from './session-router.mjs';
import {ISSUER} from './provider-adapters.mjs';
import {ISOLATED_CHECKOUT_ISSUER} from './paypal-checkout-isolation.mjs';

export const CHECKOUT_ROLE='timeax_checkout_login';
export const CHECKOUT_RPC='timeax_api.paypal_first_purchase(text,text,text,uuid,uuid,jsonb,text,text)';
export const CHECKOUT_SQL='SELECT timeax_api.paypal_first_purchase($1::text,$2::text,$3::text,$4::uuid,$5::uuid,$6::jsonb,$7::text,$8::text) AS result';
export const FIRST_PURCHASE_PATH='/api/timeax/first-purchase';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const paypalId=/^[A-Z0-9]{8,32}$/;
const base=new Map([[30,21900],[50,33900],[100,59900],[200,104900],[500,229900],[1000,399900]]);
const bodyIs=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const response=(status,v)=>Response.json(v,{status,headers:{
 'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'
}});
const publicOrder=o=>({state:o.state,orderId:o.orderId,gross:o.gross,seats:o.planSeats,
 ...(o.state==='settled'?{startsAt:o.startsAt,endsAt:o.endsAt}:{})});
function approvalLink(href,remote,mode){
 const parsed=new URL(href);
 const origin=mode==='sandbox'?'https://www.sandbox.paypal.com':'https://www.paypal.com';
 if(parsed.origin!==origin||parsed.username||parsed.password||parsed.searchParams.get('token')!==remote)
  throw Error('Invalid PayPal approval link');
 return parsed.href;
}
export function createCheckoutJournal(lane){
 return async(action,mode,payer,actor,orderId=null,data={})=>{
  const r=await lane.query(CHECKOUT_SQL,[action,mode,payer.kind,payer.id,orderId,JSON.stringify(data),actor.issuer,actor.subject]);
  if(r.rows?.length!==1||!r.rows[0].result)throw Error('Checkout journal unavailable');
  return r.rows[0].result;
 };
}

/** Not registered in the production router. Authorization MUST be a fresh
 * server lookup for the exact billing payer. All provider clients are selected
 * server-side by pinned seller revision; the browser supplies neither mode
 * nor amount authority nor merchant. The one-off route rejects auto-renewal. */
export function createFirstPurchaseHandler({mode,origin,journal,resolveSession,authorizePayer,currentSeller,providerFor,useSandboxRouting=false,now=Date.now}){
 if((useSandboxRouting&&mode!=='sandbox')||!['sandbox','live'].includes(mode)||![journal,resolveSession,authorizePayer,currentSeller,providerFor].every(x=>typeof x==='function'))
  throw Error('Incomplete payment configuration');
 const expectedIssuer=mode==='sandbox'?ISOLATED_CHECKOUT_ISSUER:ISSUER;
 const verifySession=async(req,s)=>!req.signal.aborted&&s?.issuer===expectedIssuer&&s.state==='verified'&&s.emailConfirmed===true&&
 s.isAnonymous===false&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
 return async req=>{
  try{
   const url=new URL(req.url);
   if(url.origin!==origin||url.pathname!==FIRST_PURCHASE_PATH||url.search||url.hash)return response(404,{state:'not-found'});
   if(req.method!=='POST')return response(405,{state:'method'});
   const site=req.headers.get('sec-fetch-site');
   if(req.headers.get('origin')!==origin||(site!==null&&site!=='same-origin')||req.headers.has('authorization'))return response(403,{state:'denied'});
   if(req.headers.has('content-encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('content-type')??''))
    return response(400,{state:'invalid'});
   let b;try{b=JSON.parse(await readBody(req,2048));}catch{return response(400,{state:'invalid'});}
   const action=b?.action;
   const bodyOK=action==='create'?bodyIs(b,['action','organizationId','baseSeats','extras','displayGross','autoRenew','buyerRevision','deliveryEmail']):
    action==='summary'?bodyIs(b,['action','organizationId']):
    (action==='status'||action==='cancel'||action==='reconcile')?bodyIs(b,['action','organizationId','orderId'])&&uuid.test(b.orderId??''):
    action==='finish'?bodyIs(b,['action','organizationId','orderId','providerToken'])&&
     typeof b.orderId==='string'&&uuid.test(b.orderId)&&typeof b.providerToken==='string'&&paypalId.test(b.providerToken):false;
   if(!bodyOK||typeof b.organizationId!=='string'||!uuid.test(b.organizationId))return response(400,{state:'invalid'});
   const s=await resolveSession(req);
   if(!await verifySession(req,s))return response(401,{state:'login'});
   const payer=await authorizePayer(s,b.organizationId);
   if(!payer||payer.id!==b.organizationId||!['agency','factory'].includes(payer.kind))return response(403,{state:'denied'});
   if(!await verifySession(req,s))return response(401,{state:'login'});
   let o,provider;
   if(action==='summary')return response(200,await journal('summary',mode,payer,s));
   if(action==='create'){
    const limit=b.baseSeats===30?10:b.baseSeats===1000?0:3;
    if(!base.has(b.baseSeats)||!Number.isInteger(b.extras)||b.extras<0||b.extras>limit||b.autoRenew!==false)
     return response(400,{state:'unsupported-order'});
    const gross=base.get(b.baseSeats)+490*b.extras;
    if(!Number.isInteger(b.buyerRevision)||b.buyerRevision<1||b.buyerRevision>2147483647||
       typeof b.deliveryEmail!=='string'||b.deliveryEmail.length>254||/[\u0000- \u007f]/u.test(b.deliveryEmail)||
       (b.deliveryEmail!==''&&!/^[^@]+@[^@]+[.][^@]+$/.test(b.deliveryEmail)))
     return response(400,{state:'unsupported-order'});
    if(b.displayGross!==gross)return response(409,{state:'price-changed'});
    let route={useRouting:true};
    if(!useSandboxRouting){
     const seller=await currentSeller();
     if(!seller||!Number.isInteger(seller.revision)||seller.revision<1||!paypalId.test(seller.merchant))
      return response(503,{state:'payment-unavailable'});
     route={sellerRevision:seller.revision,merchant:seller.merchant};
    }
    o=await journal('create',mode,payer,s,null,{...route,baseSeats:b.baseSeats,extras:b.extras,gross,buyerRevision:b.buyerRevision,deliveryEmail:b.deliveryEmail});
    if(o.state==='buyer-changed')return response(409,{state:'buyer-changed'});
    if(o.state==='plan-active')return response(409,{state:'plan-active'});
    if(o.state==='seller-unavailable')return response(503,{state:'payment-unavailable'});
    if(o.state==='another-order-exists'||o.state==='capturing')return response(409,{state:o.state,orderId:o.orderId});
    if(o.state==='settled')return response(200,publicOrder(o));
    provider=await providerFor(o.sellerRevision,o.merchant,mode);
    if(provider?.mode!==mode)return response(503,{state:'payment-unavailable'});
    const result=o.providerOrder?await provider.getApproval(o):await provider.create(o);
    if(!paypalId.test(result?.id)||(o.providerOrder&&result.id!==o.providerOrder))throw Error('Unexpected checkout order');
    const href=approvalLink(result.approvalUrl,result.id,mode);
    if(!o.providerOrder)o=await journal('attach',mode,payer,s,o.orderId,{providerOrder:result.id});
    if(o.providerOrder!==result.id)throw Error('Order link not persisted');
    return response(200,{...publicOrder(o),approvalUrl:href});
   }
   if(action==='cancel'){
    const out=await journal('cancel',mode,payer,s,b.orderId);
    return response(out.state==='cancelled'?200:out.state==='not-found'?404:409,{state:out.state});
   }
   o=await journal('read',mode,payer,s,b.orderId);
   if(o.state==='not-found')return response(404,{state:'not-found'});
   if(o.state==='cancelled')return response(409,{state:'cancelled'});
   if(action==='status')return response(200,publicOrder(o));
   if(action==='finish'&&(!o.providerOrder||o.providerOrder!==b.providerToken))return response(409,{state:'order-not-confirmed'});
   if(action==='reconcile'&&o.state!=='settled'&&(o.state!=='capturing'||!o.providerOrder))return response(409,{state:'not-confirmed'});
   if(o.state==='settled')return response(200,publicOrder(o));
   provider=await providerFor(o.sellerRevision,o.merchant,mode);
   if(provider?.mode!==mode)return response(503,{state:'payment-unavailable'});
   const paid=action==='reconcile'?await provider.inspectCompleted(o):await provider.confirm(o,{beforeCapture:async()=>{
    if(!await verifySession(req,s))return false;
    const locked=await journal('claim',mode,payer,s,o.orderId,{providerOrder:o.providerOrder});
    return locked.state==='capturing';
   }});
   if(!paid)return response(409,{state:'not-confirmed'});
   // Even if the web request is aborted after provider capture, persist first,
   // so replay can reconcile with the same provider order and idempotency key.
   const result=await journal('settle',mode,payer,s,o.orderId,paid);
   return response(200,publicOrder(result));
  }catch(e){return response(e?.code==='42501'?403:503,{state:'payment-unavailable'});}
 };
}
