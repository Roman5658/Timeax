export const BRANCH_SIGNUP_ROLE='timeax_location_self_signup_login';
export const BRANCH_SIGNUP_RPC='timeax_api.company_location_self_signup(text,text,jsonb)';
export const BRANCH_SIGNUP_SQL='SELECT timeax_api.company_location_self_signup($1::text,$2::text,$3::jsonb) AS result';
export const BRANCH_SIGNUP_WITH_CONTACT_SQL="WITH contact AS MATERIALIZED (SELECT set_config('timeax.registration_company_email',$4::text,true) AS email) SELECT timeax_api.company_location_self_signup($1::text,$2::text,$3::jsonb) AS result FROM contact WHERE contact.email=$4::text";
export function createBranchSignupStore(lane){
 return async(identity,input)=>{
  const {companyEmail,...draft}=input;
  const args=[identity.issuer,identity.subject,draft];
  const reply=await (companyEmail?lane.query(BRANCH_SIGNUP_WITH_CONTACT_SQL,[...args,companyEmail]):lane.query(BRANCH_SIGNUP_SQL,args));
  if(reply?.rows?.length!==1)throw Error('Missing branch signup result');
  return reply.rows[0].result?.organizationId;
 };
}
