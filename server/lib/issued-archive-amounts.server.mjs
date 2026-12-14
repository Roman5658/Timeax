export const ISSUED_ARCHIVE_ROLE='timeax_issued_archive_login';
export const ISSUED_ARCHIVE_OWNER='timeax_issued_archive_owner';
export const ISSUED_ARCHIVE_RPC='timeax_api.issued_internal_archive_amounts(text,text,uuid,uuid)';
export const ISSUED_ARCHIVE_SQL='SELECT timeax_api.issued_internal_archive_amounts($1::text,$2::text,$3::uuid,$4::uuid) AS value';
export const ISSUED_ARCHIVE_SHA='7ed902c225396be7bff620fa7dc2a5c8f3d778a99ab3a6779d9c37aa6b88d7ac';
export function createIssuedArchiveAmountsStore(lane){
 if(typeof lane?.query!=='function')throw Error('Issued archive lane required');
 return Object.freeze({async read(actor,organizationId,sourceId){
  const r=await lane.query(ISSUED_ARCHIVE_SQL,[actor.issuer,actor.subject,organizationId,sourceId]);
  if(r.rows?.length!==1||!r.rows[0].value)throw Error('Invalid issued archive read');return r.rows[0].value;
 }});
}
