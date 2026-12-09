// Detached hosted handlers for the shared timecards transport. The production
// caller must provide only the fingerprint-pinned, allowlisted timecards lane.
import {createStationaryWeb} from './server.mjs';
import {createCardKeyVault,createScopedCardLoader} from './card-key-vault.mjs';
import {createStationaryAgencyHandler,matchesStationaryAgencyPath} from './registry-http.mjs';
import {createSdmCalendarVerifier} from './sdm-verifier.mjs';
import {createOwnedCardRecovery} from './owned-card-recovery.mjs';
import {createSharedStationaryStore,SHARED_NFC_MODE,SHARED_NFC_SQL} from './shared-timecards-bridge.mjs';

export async function assembleSharedStationary({origin,issuer,resolveManagedSession,mode,lane,vaultConfig,recoveryConfig,now=Date.now}){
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
  const calendar=await createStationaryWeb({origin,issuer,policy:'direct-calendar',enabled:true,now,
   resolveSession:async request=>{
    const s=await resolveManagedSession(request);
    if(s?.state!=='verified'||!/^[a-f0-9]{64}$/.test(s.pushSessionKey??''))return s?.state==='unavailable'?s:null;
    return {...s,role:'worker',dbSessionDigest:s.pushSessionKey};
   },
   verifyTap:createSdmCalendarVerifier({loadCard:createScopedCardLoader({store:store.registry,vault})}),store:store.calendar});
  const recovery=createOwnedCardRecovery({configuration:recoveryConfig,store:store.registry,vault,now});
  const agency=createStationaryAgencyHandler({origin,issuer,resolveManagedSession,store:store.registry,vault,now,recovery});
  return Object.freeze({calendar,agency,matchesAgency:matchesStationaryAgencyPath});
 }catch{return null}
}