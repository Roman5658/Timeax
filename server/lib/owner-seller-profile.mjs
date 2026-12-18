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
