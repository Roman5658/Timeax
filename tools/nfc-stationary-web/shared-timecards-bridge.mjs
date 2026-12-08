// Candidate transport for the existing Timeax timecards connection. This
// module never reads credentials, opens a connection or grants permissions.
export const SHARED_NFC_MODE='verified-card-shared-timecards-v1';
export const SHARED_NFC_ROLE='timeax_timecards_login';
export const SHARED_NFC_OWNER='timeax_nfc_bridge_owner';
export const SHARED_NFC_SIGNATURE='timeax_api.stationary_bridge(text,text,uuid,text,uuid,uuid,text,jsonb)';
export const SHARED_NFC_SQL='SELECT timeax_api.stationary_bridge($1::text,$2::text,$3::uuid,$4::text,$5::uuid,$6::uuid,$7::text,$8::jsonb) AS result';
const id=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const allowed=Object.freeze({
 calendar:new Set(['reserve','record']),
 settings:new Set(['status','activate','disable']),
 pair:new Set(['prepare','pending','evidence']),
});
export function createSharedStationaryStore(lane){
 if(typeof lane?.query!=='function')throw Error('Missing reviewed NFC bridge');
 async function send(kind,actor,scope,cmd,body){
  if(kind==='lookup'){
   if(!/^[a-f0-9]{32}$/.test(body?.binding??''))return null;
  }else if(!Object.hasOwn(allowed,kind)||!allowed[kind].has(cmd)||!id(actor?.subject)||
   typeof actor.issuer!=='string'||!actor.issuer.length||actor.issuer.length>150||
   !/^[a-f0-9]{64}$/.test(actor.sessionDigest??actor.dbSessionDigest??'')||
   kind!=='calendar'&&(!id(scope?.organizationId)||!id(scope?.worksiteId)))return null;
  const r=await lane.query(SHARED_NFC_SQL,[kind,actor?.issuer??null,actor?.subject??null,
   actor?.sessionDigest??actor?.dbSessionDigest??null,scope?.organizationId??null,scope?.worksiteId??null,cmd,JSON.stringify(body)]);
  if(r?.rows?.length!==1||!Object.hasOwn(r.rows[0],'result'))throw Error('Invalid NFC bridge response');
  return r.rows[0].result;
 }
 return Object.freeze({
  calendar:Object.freeze({policy:'direct-calendar',
   reserve:({actor,cardId,counter,offerDigest})=>send('calendar',actor,null,'reserve',{cardId,counter,offerDigest}),
   record:({actor,action,offerDigest})=>send('calendar',actor,null,'record',{action,offerDigest})}),
  registry:Object.freeze({
   settings:(actor,scope,action,body)=>send('settings',actor,scope,action,body),
   begin:(actor,scope,body)=>send('pair',actor,scope,'prepare',body),
   readPending:(actor,scope,tokenDigest)=>send('pair',actor,scope,'pending',{tokenDigest}),
   canRecoverWriteKeys:scope=>scope?.worksiteId==='8e36f44c-3509-4542-bb71-8da503472f4e'&&Date.now()<Date.parse('2026-12-09T20:55:02.234Z'),
   recoverWriteKeys:(actor,scope,tokenDigest)=>send('pair',actor,scope,'pending',{tokenDigest,recover:true}),
   resume:(actor,scope,tokenDigest)=>send('pair',actor,scope,'pending',{tokenDigest,resume:true}),
   verifyCounter:(actor,scope,tokenDigest,counter)=>send('pair',actor,scope,'evidence',{tokenDigest,counter}),
   loadActiveBinding:binding=>send('lookup',null,null,'binding',{binding})}),
 });
}
