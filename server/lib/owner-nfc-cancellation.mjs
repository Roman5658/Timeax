import {randomBytes} from 'node:crypto';

export const NFC_CANCEL_ROLE='timeax_owner_nfc_cancel_login';
export const NFC_CANCEL_SIGNATURE='timeax_api.admin_cancel_nfc(text,uuid,text,text,uuid,jsonb)';
export const NFC_CANCEL_SQL='SELECT timeax_api.admin_cancel_nfc($1::text,$2::uuid,$3::text,$4::text,$5::uuid,$6::jsonb) AS result';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const compactToken=v=>typeof v==='string'&&/^[-_A-Za-z0-9]{43}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<=999999999;
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const reason=x=>typeof x==='string'&&x.length>=3&&x.length<=200&&x===x.trim()&&!/[\p{Cc}\p{Cf}]/u.test(x);
const failure=state=>({status:{'owner-required':403,missing:404,blocked:409,changed:409,invalid:400,wait:429,unavailable:503}[state]??503,body:{error:state}});
const ok=body=>({status:200,body});
const clock=v=>typeof v==='string'&&/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(v);
const date=v=>typeof v==='string'&&/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(v);

// This controller is only called after the existing owner bearer has been checked.
// A bearer alone cannot list or cancel an NFC shift. The separate database lane
// independently requires the named owner and validates the durable cookie digest.
export function createOwnerNfcCancellation({lane,resolveSession,issuer,now=Date.now}){
 if(typeof lane?.query!=='function'||typeof resolveSession!=='function'||typeof issuer!=='string'||!issuer)
  throw Error('NFC cancellation configuration invalid');
 const previews=new Map();
 async function owner(request){
  const s=await resolveSession(request);
  return s?.state==='verified'&&s.issuer===issuer&&uuid(s.subject)&&sha(s.pushSessionKey)&&
   s.emailConfirmed===true&&s.isAnonymous===false&&s.expiresAt>now()?s:null;
 }
 async function db(s,action,accountId,input){
  const rows=(await lane.query(NFC_CANCEL_SQL,[issuer,s.subject,s.pushSessionKey,action,accountId,JSON.stringify(input)])).rows;
  if(rows?.length!==1||typeof rows[0].result?.state!=='string')throw Error('Invalid NFC cancellation response');
  return rows[0].result;
 }
 return Object.freeze({
  async list(request,accountId,period){
   const s=await owner(request);
   if(!s)return [];
   const r=await db(s,'list',accountId,{from:period.from,to:period.to});
   if(r.state!=='ready')return [];
   if(!Array.isArray(r.ids)||r.ids.length>200||!r.ids.every(uuid))throw Error('Invalid NFC cancellation list');
   return r.ids;
  },
  async handle(request,v){
   if(!uuid(v?.accountId))return failure('invalid');
   const preview=v.action==='support-cancel-nfc-preview';
   if(preview?(!exact(v,['action','accountId','id','revision'])||!uuid(v.id)||!revision(v.revision)):
     (v.action!=='support-cancel-nfc-confirm'||!exact(v,['action','accountId','token','reason','confirmed'])||
      v.confirmed!==true||!reason(v.reason)||!compactToken(v.token)))return failure('invalid');
   const s=await owner(request);
   if(!s)return failure('owner-required');
   const at=now();
   for(const [key,p] of previews)if(p.expires<=at)previews.delete(key);
   if(preview){
    if(previews.size>=64)return failure('wait');
    const r=await db(s,'preview',v.accountId,{id:v.id,revision:v.revision});
    if(['blocked','changed','missing','owner-required'].includes(r.state))return failure(r.state);
    const shift=r.shift;
    if(r.state!=='preview'||r.id!==v.id||shift?.revision!==v.revision||!date(shift.localDate)||!clock(shift.startTime)||!clock(shift.endTime))
     throw Error('Invalid NFC preview');
    if(previews.size>=64)return failure('wait');
    const token=randomBytes(32).toString('base64url');
    previews.set(token,{subject:s.subject,session:s.pushSessionKey,accountId:v.accountId,id:v.id,revision:v.revision,expires:now()+120000});
    return ok({state:'preview',token,id:v.id,shift:{localDate:shift.localDate,startTime:shift.startTime,endTime:shift.endTime,revision:shift.revision}});
   }
   const p=previews.get(v.token);
   if(!p||p.subject!==s.subject||p.session!==s.pushSessionKey||p.accountId!==v.accountId||p.expires<=now())return failure('changed');
   previews.delete(v.token);
   const r=await db(s,'cancel',p.accountId,{id:p.id,revision:p.revision,reason:v.reason});
   if(['blocked','changed','missing','owner-required'].includes(r.state))return failure(r.state);
   if(r.state!=='cancelled'||r.id!==p.id)throw Error('Invalid NFC cancellation result');
   return ok({state:'cancelled',id:r.id});
  }
 });
}



// Opt into a separate fingerprint-pinned lane; failure must not take account
// admin, ordinary login, or the rest of Timeax down.
export async function assembleOwnerNfcCancellation({origin,env,host,ca,issuer,scoped,usedPasswords=[],now=Date.now}){
 if(origin!=='https://timeax.pl'||env?.TIMEAX_OWNER_NFC_CANCEL_MODE!=='named-owner-nfc-cancel-v1'||
  !/^[-_A-Za-z0-9]{43,128}$/.test(env.TIMEAX_OWNER_NFC_CANCEL_DB??'')||
  !sha(env.TIMEAX_OWNER_NFC_CANCEL_RPC_SHA256)||usedPasswords.includes(env.TIMEAX_OWNER_NFC_CANCEL_DB)||
  typeof host!=='string'||!host||typeof ca!=='string'||!ca||typeof scoped!=='function')return null;
 try{
  const lane=scoped({host,ca,role:NFC_CANCEL_ROLE,password:env.TIMEAX_OWNER_NFC_CANCEL_DB,namespace:'timeax_api',
   functions:[{signature:NFC_CANCEL_SIGNATURE,owner:'postgres',sha256:env.TIMEAX_OWNER_NFC_CANCEL_RPC_SHA256}],statements:[NFC_CANCEL_SQL]});
  await lane.preflight();
  return resolveSession=>createOwnerNfcCancellation({lane,resolveSession,issuer,now});
 }catch{return null;}
}
