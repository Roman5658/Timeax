// Detached hosted handlers for the shared timecards transport. The production
// caller must provide only the fingerprint-pinned, allowlisted timecards lane.
import {CLOCK_MISSING_END,createStationaryWeb} from './server.mjs';
import {createMissingEndHandler} from './missing-end-http.mjs';
import {createCardKeyVault,createScopedCardLoader} from './card-key-vault.mjs';
import {createStationaryAgencyHandler,matchesStationaryAgencyPath,matchesStationaryFactoryPath} from './registry-http.mjs';
import {createSdmCalendarVerifier} from './sdm-verifier.mjs';
import {createOfflineReviewHandler} from '../nfc-offline/review-http.mjs';
import {createOwnedCardRecovery} from './owned-card-recovery.mjs';
import {createSharedStationaryStore,SHARED_NFC_MODE,SHARED_NFC_SQL} from './shared-timecards-bridge.mjs';

// A failed boot probe (e.g. during a deploy) must not permanently disable
// recording and card setup. Reuse an in-flight probe and apply a cooldown.
export function recoverSharedStationary(load,{now=Date.now,cooldownMs=12000}={}){
 let ready=null,pending,nextAttempt=0;
 function get(){
  if(ready)return Promise.resolve(ready);
  if(pending)return pending;
  if(now()<nextAttempt)return Promise.resolve(null);
  pending=Promise.resolve().then(load).then(value=>{ready=value??null;return ready},()=>null)
   .finally(()=>{nextAttempt=now()+cooldownMs;pending=undefined});
  return pending;
 }
 void get();
 return get;
}

export async function assembleSharedStationary({origin,issuer,resolveManagedSession,mode,lane,vaultConfig,recoveryConfig,factoryOwnEnabled=false,offlineTicketKey,now=Date.now}){
 if(origin!=='https://timeax.pl'||mode!==SHARED_NFC_MODE||!issuer||typeof resolveManagedSession!=='function'||
   typeof lane?.preflight!=='function'||typeof lane?.query!=='function'||typeof vaultConfig!=='string'||vaultConfig.length>600)return null;
 try{
  const c=JSON.parse(vaultConfig);
  if(!Array.isArray(c?.keys)||c.keys.some(k=>typeof k?.key!=='string'||!/^[a-f0-9]{64}$/.test(k.key)))return null;
  const vault=createCardKeyVault({currentKeyId:c.currentKeyId,keys:c.keys.map(k=>({id:k.id,key:Buffer.from(k.key,'hex')}))});
  if(await lane.preflight()!==true)return null;
  const store=createSharedStationaryStore({query:(sql,args)=>{
   if(sql!==SHARED_NFC_SQL)throw Error('NFC transport statement denied');
   return lane.query(sql,args);
  }});
  const resolveSession=async request=>{
    const s=await resolveManagedSession(request);
    if(s?.state!=='verified'||!/^[a-f0-9]{64}$/.test(s.pushSessionKey??''))return s?.state==='unavailable'?s:null;
    return {...s,role:'worker',dbSessionDigest:s.pushSessionKey};
  };
  const verifyTap=createSdmCalendarVerifier({loadCard:createScopedCardLoader({store:store.registry,vault})});
  // No production activation until complete review and fingerprinted SQL
  // integration. Leaving the key unset preserves the exact normal path.
  const offlineReviewHandler=typeof offlineTicketKey==='string'&&/^[a-f0-9]{64}$/.test(offlineTicketKey)&&!/^0+$/.test(offlineTicketKey)
   ?createOfflineReviewHandler({origin,issuer,ticketKey:Buffer.from(offlineTicketKey,'hex'),resolveSession,verifyTap,store:store.offline,now}):undefined;
  const calendar=await createStationaryWeb({origin,issuer,policy:'direct-calendar',enabled:true,now,resolveSession,verifyTap,store:store.calendar,offlineReviewHandler});
  const recovery=createOwnedCardRecovery({configuration:recoveryConfig,store:store.registry,vault,now});
  const agency=createStationaryAgencyHandler({origin,issuer,resolveManagedSession,store:store.registry,vault,now,recovery});
  const factory=factoryOwnEnabled?createStationaryAgencyHandler({origin,issuer,resolveManagedSession,store:store.registry,vault,now,factoryOwn:true}):null;
  const missingEnd=createMissingEndHandler({origin,resolveManagedSession,run:store.missingEnd,now});
  return Object.freeze({calendar:request=>new URL(request.url).pathname===CLOCK_MISSING_END?missingEnd(request):calendar(request),agency,factory,matchesAgency:matchesStationaryAgencyPath,matchesFactory:matchesStationaryFactoryPath});
 }catch{return null}
}