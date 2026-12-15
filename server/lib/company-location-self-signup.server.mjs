export const BRANCH_SIGNUP_ROLE='timeax_location_self_signup_login';
export const BRANCH_SIGNUP_RPC='timeax_api.company_location_self_signup(text,text,jsonb)';
export const BRANCH_SIGNUP_SQL='SELECT timeax_api.company_location_self_signup($1::text,$2::text,$3::jsonb) AS result';
export function createBranchSignupStore(lane){
 return async(identity,input)=>{
  const reply=await lane.query(BRANCH_SIGNUP_SQL,[identity.issuer,identity.subject,input]);
  if(reply?.rows?.length!==1)throw Error('Missing branch signup result');
  return reply.rows[0].result?.organizationId;
 };
}
