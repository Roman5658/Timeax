// The known, separate capacity-test project. This is routing metadata, not
// a credential. Never fall back to the customer Auth/DB project for Sandbox.
export const ISOLATED_CHECKOUT_PROJECT='ywqllaewszrtdvqptpgg';
export const ISOLATED_CHECKOUT_ISSUER=`https://${ISOLATED_CHECKOUT_PROJECT}.supabase.co/auth/v1`;

const stagingOrigin=/^https:\/\/timeax-[a-z0-9][a-z0-9-]{0,62}\.onrender\.com$/;
const pooler=/^aws-[0-9]{1,4}-eu-central-1\.pooler\.supabase\.com$/;
export function checkoutIsolation(config){
 const declared=config?.checkoutIsolation;
 if(declared?.projectRef!==ISOLATED_CHECKOUT_PROJECT||
    declared.authIssuer!==ISOLATED_CHECKOUT_ISSUER||
    !stagingOrigin.test(config.origin??'')||declared.origin!==config.origin||
    !pooler.test(config.host??'')||declared.poolerHost!==config.host)return null;
 return Object.freeze({projectRef:ISOLATED_CHECKOUT_PROJECT,issuer:ISOLATED_CHECKOUT_ISSUER});
}
