import {createCipheriv,createDecipheriv,randomBytes,timingSafeEqual} from 'node:crypto';

const format='ntag424-aes-sdm-uid-cnt-empty-mac-v1';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)&&!/^[0-]+$/.test(v);
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]+$/.test(v);

function scope(v){
 if(!uuid(v?.organizationId)||!uuid(v?.worksiteId)||!uuid(v?.cardId)||!hex(v?.binding,32))return null;
 return [v.organizationId,v.worksiteId,v.cardId,v.binding].join(':');
}
function secret(v,n){
 return Buffer.isBuffer(v)&&v.length===n&&v.some(x=>x!==0);
}

// Server-only envelope. A card moved to another tenant/site/binding cannot be
// opened even if somebody can copy a stored ciphertext. Master key 0 is never
// needed here, and is intentionally not accepted by this vault.
export function createCardKeyVault({currentKeyId,keys}){
 if(!token(currentKeyId)||currentKeyId.length>32||!Array.isArray(keys)||keys.length<1||keys.length>4)
  throw new Error('Stationary card vault unavailable');
 const map=new Map();
 for(const entry of keys){
  if(!token(entry?.id)||entry.id.length>32||map.has(entry.id)||!secret(entry.key,32))
   throw new Error('Stationary card vault unavailable');
  map.set(entry.id,Buffer.from(entry.key));
 }
 if(!map.has(currentKeyId))throw new Error('Stationary card vault unavailable');
 const aad=(id,card)=>Buffer.from('timeax:stationary-card:v1:'+id+':'+format+':'+card,'ascii');
 function seal(card){
  const authorized=scope(card);
  if(!authorized||card.profile!==format||!secret(card.uid,7)||!secret(card.metaKey,16)||!secret(card.readKey,16)||
    timingSafeEqual(card.metaKey,card.readKey))throw new Error('Invalid stationary card');
  const nonce=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',map.get(currentKeyId),nonce);
  c.setAAD(aad(currentKeyId,authorized));
  const clear=Buffer.concat([card.uid,card.metaKey,card.readKey]);
  try{
   const encrypted=Buffer.concat([c.update(clear),c.final()]);
   return ['v1',currentKeyId,nonce.toString('base64url'),encrypted.toString('base64url'),c.getAuthTag().toString('base64url')].join('.');
  }finally{clear.fill(0);}
 }
 function open(card){
  const authorized=scope(card);
  if(!authorized||card.profile!==format||typeof card.sealed!=='string'||card.sealed.length>132)return null;
  const [v,id,n,b,t,...tail]=card.sealed.split('.');
  if(v!=='v1'||!map.has(id)||tail.length||!token(n)||n.length!==16||!token(b)||b.length!==52||!token(t)||t.length!==22)return null;
  let clear;
  try{
   const d=createDecipheriv('aes-256-gcm',map.get(id),Buffer.from(n,'base64url'));
   d.setAAD(aad(id,authorized));
   d.setAuthTag(Buffer.from(t,'base64url'));
   clear=Buffer.concat([d.update(Buffer.from(b,'base64url')),d.final()]);
   if(clear.length!==39)return null;
   const uid=Buffer.from(clear.subarray(0,7)),metaKey=Buffer.from(clear.subarray(7,23)),readKey=Buffer.from(clear.subarray(23,39));
   return secret(uid,7)&&secret(metaKey,16)&&secret(readKey,16)&&!timingSafeEqual(metaKey,readKey)?{uid,metaKey,readKey}:null;
  }catch{return null;}
  finally{clear?.fill(0);}
 }
 return Object.freeze({seal,open});
}

export function createScopedCardLoader({store,vault}){
 if(typeof store?.loadActiveBinding!=='function'||typeof vault?.open!=='function')
  throw new Error('Stationary card registry unavailable');
 return async binding=>{
  if(!hex(binding,32))return null;
  const card=await store.loadActiveBinding(binding);
  if(card?.binding!==binding||card.active!==true||card.verified!==true||!scope(card))return null;
  const keys=vault.open(card);
  return keys?{active:true,profile:format,cardId:card.cardId,worksiteId:card.worksiteId,...keys}:null;
 };
}
