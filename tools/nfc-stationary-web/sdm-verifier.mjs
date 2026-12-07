import {createCipheriv,createDecipheriv,createHash,timingSafeEqual} from 'node:crypto';

const blockBytes=16;
const zero=Buffer.alloc(blockBytes);
const ndefProfile='ntag424-aes-sdm-uid-cnt-empty-mac-v1';
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)&&!/^[0-]+$/.test(v);
const key=v=>Buffer.isBuffer(v)&&v.length===blockBytes;
function aes(k,block){
 const enc=createCipheriv('aes-128-ecb',k,null).setAutoPadding(false);
 return Buffer.concat([enc.update(block),enc.final()]);
}
function dbl(buffer){
 const out=Buffer.alloc(blockBytes);let carry=0;
 for(let i=blockBytes-1;i>=0;i--){
  out[i]=(buffer[i]<<1)|carry;
  carry=buffer[i]>>>7;
 }
 if(carry)out[blockBytes-1]^=0x87;
 return out;
}
function xor(a,b){return Buffer.from(a.map((x,i)=>x^b[i]));}

// NIST SP 800-38B / RFC 4493. Only used with the bounded SDM vector/empty input.
function aesCmac(k,data){
 const first=dbl(aes(k,zero));
 const complete=data.length!==0&&data.length%blockBytes===0;
 const blocks=Math.max(1,Math.ceil(data.length/blockBytes));
 const rest=data.subarray((blocks-1)*blockBytes);
 let last;
 if(complete)last=xor(rest,first);
 else{
  const padded=Buffer.alloc(blockBytes);rest.copy(padded);padded[rest.length]=0x80;
  last=xor(padded,dbl(first));
 }
 let temp=zero;
 for(let i=0;i<blocks-1;i++)temp=aes(k,xor(temp,data.subarray(i*blockBytes,(i+1)*blockBytes)));
 return aes(k,xor(temp,last));
}

// Narrow AN12196 Table 4 profile: encrypted PICC identity + 24-bit SDM read
// counter, then the 8-byte truncated MAC with an empty file-input range.
// This only authenticates what the chip emitted. The counter is NOT a clock.
export function verifyNtag424SampleProfile({encrypted,mac,metaKey,readKey,expectedUid}={}){
 if(typeof encrypted!=='string'||!/^[a-f0-9]{32}$/i.test(encrypted)||
    typeof mac!=='string'||!/^[a-f0-9]{16}$/i.test(mac)||
    !key(metaKey)||!key(readKey)||!Buffer.isBuffer(expectedUid)||expectedUid.length!==7)return null;
 const dec=createDecipheriv('aes-128-cbc',metaKey,zero).setAutoPadding(false);
 const picc=Buffer.concat([dec.update(Buffer.from(encrypted,'hex')),dec.final()]);
 if(picc[0]!==0xc7||!timingSafeEqual(expectedUid,picc.subarray(1,8)))return null;
 const sessionKey=aesCmac(readKey,Buffer.concat([Buffer.from('3cc300010080','hex'),picc.subarray(1,11)]));
 const full=aesCmac(sessionKey,Buffer.alloc(0)),truncated=Buffer.alloc(8);
 for(let i=0;i<8;i++)truncated[i]=full[i*2+1];
 if(!timingSafeEqual(truncated,Buffer.from(mac,'hex')))return null;
 return {counter:picc.readUIntLE(8,3)};
}

function validatedSdm(loadCard){
 if(typeof loadCard!=='function')throw Error('Missing NFC card registry');
 return async({message,actor})=>{
  if(typeof message!=='string'||!/^[a-f0-9]{32}\.[a-f0-9]{32}\.[a-f0-9]{16}$/i.test(message)||
     !id(actor?.subject)||!hex(actor?.sessionKey))return null;
  const [binding,encrypted,mac]=message.split('.');
  const card=await loadCard(binding.toLowerCase());
  if(card?.active!==true||card.profile!==ndefProfile||!id(card.cardId)||!id(card.worksiteId)||
     !key(card.metaKey)||!key(card.readKey)||timingSafeEqual(card.metaKey,zero)||
     timingSafeEqual(card.readKey,zero)||timingSafeEqual(card.metaKey,card.readKey))return null;
  const verified=verifyNtag424SampleProfile({encrypted,mac,metaKey:card.metaKey,readKey:card.readKey,expectedUid:card.uid});
  if(!verified||verified.counter<1)return null;
  return {card,counter:verified.counter,tapDigest:createHash('sha256').update('timeax-sdm-v1:'+card.cardId+':'+verified.counter).digest('hex')};
 };
}

// A valid output can be submitted only once, but it does not prove where
// the worker is at submission. The store must enforce card-wide counter
// consumption and explicit direct calendar opt-in for this worksite.
export function createSdmCalendarVerifier({loadCard}){
 const validate=validatedSdm(loadCard);
 return async input=>{
  const result=await validate(input);
  return result?{kind:'sdm-registered-card',cardId:result.card.cardId,counter:result.counter,tapDigest:result.tapDigest}:null;
 };
}

export function createSdmPresenceVerifier({loadCard,readTrustedPresence,now=Date.now}){
 if([readTrustedPresence,now].some(fn=>typeof fn!=='function'))throw Error('Missing NFC proof dependencies');
 const validate=validatedSdm(loadCard);
 return async input=>{
  const result=await validate(input);
  if(!result)return null;
  const {card,tapDigest}=result, {actor}=input;
  // Must come from a separately authenticated site system that signs a fresh,
  // audience-bound, per-worker/per-session observation. Never derive from query,
  // copied NDEF, browser location or a client-supplied forwarding/network claim.
  const presence=await readTrustedPresence({actor,worksiteId:card.worksiteId});
  const time=now();
  if(presence?.kind!=='verified-local-station'||presence.worksiteId!==card.worksiteId||
     presence.subject!==actor.subject||presence.sessionKey!==actor.sessionKey||
     !hex(presence.receipt)||!Number.isSafeInteger(presence.expiresAt)||
     presence.expiresAt<=time||presence.expiresAt>time+20000)return null;
  return {kind:'sdm-and-site-presence',cardId:card.cardId,
   tapDigest,
   presenceReceipt:presence.receipt,presenceExpiresAt:presence.expiresAt};
 };
}
