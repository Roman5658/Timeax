// Optional, event-scoped owner recovery. Never returns an encrypted vault
// envelope, a server vault key or card master key (Key 0) to a browser.
import {createHash} from 'node:crypto';
import {verifyNtag424SampleProfile} from './sdm-verifier.mjs';

const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const HEX_32=/^[a-f0-9]{32}$/;
const TAP=/^[a-f0-9]{32}\.[a-f0-9]{32}\.[a-f0-9]{16}$/i;
const profile='ntag424-aes-sdm-uid-cnt-empty-mac-v1';
const MAX_WINDOW=60*60*1000;
const FRESH_OTP=5*60*1000;

function readConfiguration(input){
 if(typeof input!=='string'||input.length>600)return null;
 try{
  const c=JSON.parse(input);
  const fields=['authorizationId','subject','organizationId','worksiteId','cardId','binding','startsAt','expiresAt'];
  if(!c||Object.keys(c).length!==fields.length||fields.some(k=>!Object.hasOwn(c,k)))return null;
  if(fields.slice(0,5).some(k=>typeof c[k]!=='string'||!UUID.test(c[k]))||
     typeof c.binding!=='string'||!HEX_32.test(c.binding))return null;
  if(!['startsAt','expiresAt'].every(k=>typeof c[k]==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(c[k])))return null;
  const start=Date.parse(c.startsAt),end=Date.parse(c.expiresAt);
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start||end-start>MAX_WINDOW)return null;
  return {...c,start,end,tokenDigest:createHash('sha256').update('timeax:owner-nfc-recovery:v1:'+c.authorizationId).digest('hex')};
 }catch{return null;}
}

export function createOwnedCardRecovery({configuration,store,vault,now=Date.now}){
 const c=readConfiguration(configuration);
 if(!c||typeof store?.loadActiveBinding!=='function'||typeof store?.consumeOwnedRecovery!=='function'||typeof vault?.open!=='function')return null;
 const matches=(s,x,time)=>s?.state==='verified'&&s.subject===c.subject&&s.emailConfirmed===true&&s.isAnonymous===false&&
  s.expiresAt>time&&typeof s.isActive==='function'&&x?.organizationId===c.organizationId&&x?.worksiteId===c.worksiteId&&
  time>=c.start&&time<c.end;
 const fresh=(s,time)=>Number.isSafeInteger(s.nfcEmailOtpAt)&&s.nfcEmailOtpAt>=c.start&&s.nfcEmailOtpAt<=time&&time-s.nfcEmailOtpAt<FRESH_OTP;
 function offer(s,scope){
  const time=now();
  return matches(s,scope,time)?{cardId:c.cardId,fresh:fresh(s,time)}:null;
 }
 async function redeem(s,actor,scope,request,signal){
  try{
   const time=now();
   if(!matches(s,scope,time)||request?.cardId!==c.cardId||actor?.subject!==c.subject||actor.issuer!==s.issuer||
    actor.sessionDigest!==s.pushSessionKey||signal?.aborted||!await s.isActive())return null;
   if(!fresh(s,time))return {freshRequired:true};
   if(typeof request.tagEntry!=='string'||!TAP.test(request.tagEntry))return null;
   const [binding,encrypted,mac]=request.tagEntry.toLowerCase().split('.');
   if(binding!==c.binding)return null;
   const card=await store.loadActiveBinding(binding);
   if(card?.binding!==binding||card.active!==true||card.verified!==true||card.profile!==profile||
      card.cardId!==c.cardId||card.organizationId!==c.organizationId||card.worksiteId!==c.worksiteId)return null;
   const secret=vault.open(card);
   if(!secret)return null;
   try{
    const hit=verifyNtag424SampleProfile({encrypted,mac,metaKey:secret.metaKey,readKey:secret.readKey,expectedUid:secret.uid});
    if(!hit||hit.counter<1||signal?.aborted||!matches(s,scope,now())||!fresh(s,now())||!await s.isActive())return null;
    const claim=await store.consumeOwnedRecovery(actor,scope,{tokenDigest:c.tokenDigest,recoveryId:c.authorizationId,
     cardId:c.cardId,binding,counter:hit.counter});
    if(claim?.state!=='claimed'||claim.cardId!==c.cardId||signal?.aborted||!matches(s,scope,now())||!fresh(s,now())||!await s.isActive())return null;
    return {keys:{metaKey:secret.metaKey.toString('hex'),readKey:secret.readKey.toString('hex')}};
   }finally{secret.uid.fill(0);secret.metaKey.fill(0);secret.readKey.fill(0);}
  }catch{return null;}
 }
 return Object.freeze({offer,redeem});
}
