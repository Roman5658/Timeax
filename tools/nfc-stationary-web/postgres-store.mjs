// Only instantiate with a fingerprint-pinned, single-statement pg lane
// for TIMEAX_NFC_CALENDAR_LOGIN. Never use general DB credentials.
export const NFC_CALENDAR_PG_ROLE='timeax_nfc_calendar_login';
export const NFC_CALENDAR_PG_SIGNATURE='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)';
export const NFC_CALENDAR_PG_SQL='SELECT timeax_api.nfc_calendar($1::text,$2::uuid,$3::text,$4::text,$5::jsonb) AS result';
export function createDirectCalendarPgStore(lane) {
 if(typeof lane?.query!=='function')throw Error('Missing NFC calendar database lane');
 async function send(actor,cmd,input){
  const r=await lane.query(NFC_CALENDAR_PG_SQL,[actor.issuer,actor.subject,actor.dbSessionDigest,cmd,JSON.stringify(input)]);
  if(r.rows?.length!==1||!Object.hasOwn(r.rows[0],'result'))throw Error('NFC calendar result unavailable');
  return r.rows[0].result;
 }
 return Object.freeze({policy:'direct-calendar',
  reserve({actor,cardId,counter,offerDigest}){return send(actor,'reserve',{cardId,counter,offerDigest})},
  record({actor,action,offerDigest}){return send(actor,'record',{action,offerDigest})},
 });
}
