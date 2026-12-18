import {createHmac,randomBytes} from 'node:crypto';

const emailPattern=/^[^@\s\p{Cc}\p{Cf}]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/iu;
const normalizeEmail=v=>typeof v==='string'&&v.length<=254&&emailPattern.test(v.trim())?v.trim().toLowerCase():null;
const codePattern=/^txp_[A-Za-z0-9_-]{22}$/;
const uuidPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const validId=v=>typeof v==='string'&&v!=='00000000-0000-0000-0000-000000000000'&&uuidPattern.test(v);
const ttlMs=30*24*60*60*1000;
const context=s=>s?.emailVerified===true&&validId(s.companyId)&&validId(s.workspaceId)&&validId(s.subject)&&normalizeEmail(s.email);
const eligible=s=>context(s)&&s.firstCanonicalRegistration===true&&s.primary===true&&s.testAccount===false&&s.approved===true&&
 (s.kind==='agency'||s.kind==='factory')&&s.role===s.kind+'_admin';

/** Rehearsal adapter only. No router, provider or outbound mail. Inputs must be trusted server records. */
export function createPrivateCompanyOffers({db,secret,now=Date.now}){
 if(typeof db?.query!=='function'||!Buffer.isBuffer(secret)||secret.length<32)throw TypeError('Private offers need a store and signing key');
 const key=Buffer.from(secret);
 const tag=(namespace,value)=>createHmac('sha256',key).update('timeax-private-company-promo-v1\0'+namespace+'\0'+value).digest('hex');
 const scope=(s,email)=>[s.companyId,s.workspaceId,s.subject,tag('email',email)];
 const time=()=>new Date(now()).toISOString();
 const check=async (statement,s,code)=>{
   const email=context(s);
   if(!email||typeof code!=='string'||!codePattern.test(code)||!(s.kind==='agency'||s.kind==='factory')||s.role!==s.kind+'_admin')
    return {state:'invalid'};
   const args=[...scope(s,email),tag('code',code),time()];
   return (await db.query(statement,args)).rows[0].value;
 };
 return {
  async issue(s){
   if(!eligible(s))return {state:'ineligible'};
   const code='txp_'+randomBytes(16).toString('base64url');
   const nowISO=time(),expiry=new Date(Date.parse(nowISO)+ttlMs).toISOString();
   const args=[...scope(s,normalizeEmail(s.email)),tag('code',code),true,nowISO,expiry];
   const r=(await db.query('SELECT timeax_promo_rehearsal.issue($1,$2,$3,$4,$5,$6,$7,$8) AS value',args)).rows[0].value;
   return r.state==='issued'?{...r,code}:r;
  },
  inspect:(s,code)=>check('SELECT timeax_promo_rehearsal.inspect($1,$2,$3,$4,$5,$6) AS value',s,code),
  redeem:(s,code)=>check('SELECT timeax_promo_rehearsal.redeem($1,$2,$3,$4,$5,$6) AS value',s,code)
 };
}
