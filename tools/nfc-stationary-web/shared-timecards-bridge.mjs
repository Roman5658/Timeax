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
 offline:new Set(['prepare','submit','status']),
 'offline-review':new Set(['list','approve','reject']),
 'missing-end':new Set(['list','report','approve','reject','seen']),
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
   kind!=='calendar'&&kind!=='offline'&&(!id(scope?.organizationId)||kind!=='missing-end'&&kind!=='offline-review'&&!id(scope?.worksiteId)))return null;
  const r=await lane.query(SHARED_NFC_SQL,[kind,actor?.issuer??null,actor?.subject??null,
   actor?.sessionDigest??actor?.dbSessionDigest??null,scope?.organizationId??null,scope?.worksiteId??null,cmd,JSON.stringify(scope?.factoryOwn===true?{...body,factoryOwn:true}:body)]);
  if(r?.rows?.length!==1||!Object.hasOwn(r.rows[0],'result'))throw Error('Invalid NFC bridge response');
  return r.rows[0].result;
 }
 return Object.freeze({
  offline:Object.freeze({eligible:async actor=>(await send('offline',actor,null,'prepare',{}))?.eligible===true,
   submit:({actor,id,cardId,counter,tapDigest,action,observedAt,issuedAt})=>send('offline',actor,null,'submit',{id,cardId,counter,tapDigest,action,observedAt,issuedAt}),
   status:(actor,ids)=>send('offline',actor,null,'status',{ids}),review:(actor,org,action,input)=>send('offline-review',actor,{organizationId:org},action,input)}),
  missingEnd:(actor,organizationId,action,input)=>send('missing-end',actor,{organizationId},action,input),
  calendar:Object.freeze({policy:'direct-calendar',
   reserve:({actor,cardId,counter,offerDigest})=>send('calendar',actor,null,'reserve',{cardId,counter,offerDigest}),
   record:({actor,action,offerDigest})=>send('calendar',actor,null,'record',{action,offerDigest})}),
  registry:Object.freeze({
   settings:(actor,scope,action,body)=>send('settings',actor,scope,action,body),
   begin:(actor,scope,body)=>send('pair',actor,scope,'prepare',body),
   readPending:(actor,scope,tokenDigest)=>send('pair',actor,scope,'pending',{tokenDigest}),
   resume:(actor,scope,tokenDigest)=>send('pair',actor,scope,'pending',{tokenDigest,resume:true}),
   verifyCounter:(actor,scope,tokenDigest,counter)=>send('pair',actor,scope,'evidence',{tokenDigest,counter}),
   consumeOwnedRecovery:(actor,scope,input)=>send('pair',actor,scope,'evidence',input),
   loadActiveBinding:binding=>send('lookup',null,null,'binding',{binding})}),
 });
}
