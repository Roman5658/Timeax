import {createStationaryWeb,offlineCalendarPaths} from './server.mjs';
import {createSdmCalendarVerifier} from './sdm-verifier.mjs';
import {createDirectCalendarPgStore,NFC_CALENDAR_PG_ROLE,NFC_CALENDAR_PG_SIGNATURE,NFC_CALENDAR_PG_SQL} from './postgres-store.mjs';

export const calendarPaths=new Set([
 '/nfc/stationary-clock','/nfc/stationary-clock/panel.mjs','/nfc/stationary-clock/panel.css',
 '/api/nfc/stationary-clock/claim','/api/nfc/stationary-clock/record','/api/nfc/stationary-clock/missing-end',...offlineCalendarPaths,
]);

// Single-card deployment envelope. Secrets remain server-only; no UID or keys
// are written to the app bundle, enrollment link, or operating logs.
export function readSingleCalendarCard(raw){
 if(typeof raw!=='string'||raw.length>640)return null;
 try{
  const r=JSON.parse(raw),keys=['binding','cardId','worksiteId','uid','metaKey','readKey'];
  const id=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)&&!/^[0-]+$/.test(v);
  const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
  if(!r||Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k))||!id(r.cardId)||!id(r.worksiteId)||
   !hex(r.binding,32)||!hex(r.uid,14)||!hex(r.metaKey,32)||!hex(r.readKey,32)||r.metaKey===r.readKey||[r.binding,r.uid,r.metaKey,r.readKey].some(v=>/^0+$/.test(v)))return null;
  const card=Object.freeze({active:true,profile:'ntag424-aes-sdm-uid-cnt-empty-mac-v1',cardId:r.cardId,worksiteId:r.worksiteId,
   uid:Buffer.from(r.uid,'hex'),metaKey:Buffer.from(r.metaKey,'hex'),readKey:Buffer.from(r.readKey,'hex')});
  return async binding=>binding===r.binding?card:null;
 }catch{return null;}
}

// Assembly for the existing hosted email runtime, which holds the only
// trusted resolver for its HttpOnly cookie. No login or frontend replacement.
// Keep detached until operator setup and physical acceptance are complete.
export async function assembleDirectCalendar({
 origin,issuer,resolveManagedSession,loadCard,createLane,config,usedPasswords=[],now=Date.now,
}){
 const off=()=>createStationaryWeb({origin,enabled:false});
 if(config?.optIn!=='verified-card-direct-calendar-v1')return off();
 if(typeof loadCard!=='function'||typeof resolveManagedSession!=='function'||typeof createLane!=='function'
  ||typeof issuer!=='string'||!issuer||!/^[-_A-Za-z0-9]{43,128}$/.test(config.password??'')
  ||usedPasswords.includes(config.password)||!/^[a-f0-9]{64}$/.test(config.sha??'')
  ||typeof config.host!=='string'||!config.host||typeof config.ca!=='string'||!config.ca) return off();
 try{
  const lane=createLane({host:config.host,ca:config.ca,role:NFC_CALENDAR_PG_ROLE,password:config.password,namespace:'timeax_api',
   functions:[{signature:NFC_CALENDAR_PG_SIGNATURE,owner:'timeax_nfc_calendar_owner',sha256:config.sha}],statements:[NFC_CALENDAR_PG_SQL]});
  await lane.preflight();
  const handle=await createStationaryWeb({origin,issuer,enabled:true,policy:'direct-calendar',now,
   resolveSession:async request=>{
    const s=await resolveManagedSession(request);
    if(s?.state!=='verified'||!/^[0-9a-f]{64}$/.test(s.pushSessionKey??''))return s?.state==='unavailable'?s:null;
    // The NFC SQL resolves worker membership, verifies terms and rechecks the
    // durable session. Assigning this adapter lane does not grant worker role.
    return {...s,role:'worker',dbSessionDigest:s.pushSessionKey};
   },
   verifyTap:createSdmCalendarVerifier({loadCard}),
   store:createDirectCalendarPgStore(lane),
  });
  return Object.assign(handle,{nfcRecordingReady:true});
 }catch{return off()}
}
