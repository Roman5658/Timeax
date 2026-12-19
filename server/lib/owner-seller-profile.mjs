import {isPolishNip} from '../../src/modules/subscriptions/domain/billing-profile.mjs';
export const OWNER_SELLER_ROLE='timeax_owner_seller_login';
export const OWNER_SELLER_SIGNATURE='timeax_api.owner_seller_profile(text,integer,jsonb)';
export const ownerSellerSQL='SELECT timeax_api.owner_seller_profile($1::text,$2::integer,$3::jsonb) AS result';
const keys=['legalName','nip','registeredAddress','invoiceEmail','provider','invoiceIssuer'];
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const revision=n=>Number.isSafeInteger(n)&&n>=0&&n<2147483647;
export function validateOwnerSellerProfile(v){
 if(!exact(v,keys)||keys.some(k=>typeof v[k]!=='string'||v[k].length>240||/[\p{Cc}\p{Cf}]/u.test(v[k])))return null;
 const p=Object.fromEntries(keys.map(k=>[k,v[k].trim()]));
 if(p.legalName.length<2||p.registeredAddress.length<4||p.invoiceIssuer.length<2||!isPolishNip(p.nip)||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.invoiceEmail)||!['PayPal Business','Przelewy24','Other'].includes(p.provider)||
    Buffer.byteLength(JSON.stringify(p))>1550)return null;
 return p;
}
export async function administerSellerProfile(lane,input){
 const read=input?.action==='seller-profile-read'&&exact(input,['action']);
 const profile=input?.action==='seller-profile-save'&&exact(input,['action','revision','profile'])&&revision(input.revision)
  ?validateOwnerSellerProfile(input.profile):null;
 if(!read&&!profile)return {status:400,body:{error:'invalid'}};
 const {rows}=await lane.query(ownerSellerSQL,read?['read',null,null]:['save',input.revision,JSON.stringify(profile)]);
 const r=rows?.length===1?rows[0].result:null;
 if(r?.state==='changed')return {status:409,body:{error:'changed'}};
 if(!r||r.state!=='ready'||!revision(r.revision)||(r.revision===0?r.profile!==null:!validateOwnerSellerProfile(r.profile)))throw Error('Invalid seller storage result');
 if(!read&&(r.revision!==input.revision+1||keys.some(k=>r.profile[k]!==profile[k])))throw Error('Seller save mismatch');
 return {status:200,body:{profile:r.profile,revision:r.revision}};
}

/** Only this owner-only boundary can activate a previously verified adapter.
 * The browser supplies two revisions for compare-and-swap, never credentials or a merchant. */
export async function administerSellerRouting(lane,input,merchants){
 if(!lane||!merchants?.size)return {status:404,body:{error:'unavailable'}};
 const read=input?.action==='seller-routing-read'&&exact(input,['action']);
 const activate=input?.action==='seller-routing-activate'&&exact(input,['action','expected','revision'])&&
  revision(input.expected)&&revision(input.revision)&&input.revision>0;
 if(!read&&!activate)return {status:400,body:{error:'invalid'}};
 const merchant=activate?merchants.get(input.revision):null;
 if(activate&&!merchant)return {status:409,body:{error:'unavailable'}};
 const params=read?['sandbox-routing-read',null,null]:
  ['sandbox-routing-activate',input.expected,JSON.stringify({revision:input.revision,merchant})];
 const {rows}=await lane.query(ownerSellerSQL,params);
 const r=rows?.length===1?rows[0].result:null;
 if(r?.state==='changed'||r?.state==='unavailable')return {status:409,body:{error:r.state}};
 if(!r||r.state!=='routing-ready'||!revision(r.active)||!revision(r.generation)||!Array.isArray(r.options)||r.options.length>20)throw Error('Invalid seller routing result');
 if(activate&&r.active!==input.revision)throw Error('Seller routing mismatch');
 const options=r.options.filter(o=>revision(o?.revision)&&o.revision>0&&merchants.get(o.revision)===o.merchant&&
  typeof o.legalName==='string'&&o.legalName.trim().length>1&&o.legalName.length<=240)
  .map(o=>({revision:o.revision,name:o.legalName,accountSuffix:o.merchant.slice(-4)}));
 return {status:200,body:{active:r.active,generation:r.generation,options}};
}
