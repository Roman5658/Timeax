import {ISSUER} from './provider-adapters.mjs';
import {normalizePublicEmail} from './public-email-provider.mjs';

export const COMPANY_CONTACT_ROLE='timeax_company_contact_login';
export const COMPANY_CONTACT_RPC='timeax_api.company_contact_email(text,text,uuid,text)';
export const COMPANY_CONTACT_SQL='SELECT timeax_api.company_contact_email($1::text,$2::text,$3::uuid,$4::text) AS value';
const syntax='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const route=new RegExp('^/api/company-contact/('+syntax+')$');
export const companyContactPath=path=>route.test(path);
const respond=(status,value)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'}});

export function createCompanyContactHandler({origin,lane,resolveSession,now=Date.now}){
 return async request=>{
  try{
   const url=new URL(request.url),match=route.exec(url.pathname),write=request.method==='POST';
   if(url.origin!==origin||url.search||url.hash||!match)return respond(404,{error:'unavailable'});
   if(!write&&request.method!=='GET')return respond(405,{error:'unavailable'});
   const from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
   if((write?from!==origin:from!==null&&from!==origin)||(site!==null&&site!=='same-origin')
     ||[...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return respond(403,{error:'denied'});
   const s=await resolveSession(request);
   const active=async()=>!request.signal.aborted&&s?.issuer===ISSUER&&s.state==='verified'&&s.emailConfirmed===true&&s.isAnonymous===false&&s.expiresAt>now()&&await s.isActive();
   if(!await active())return respond(401,{error:'login'});
   let email=null;
   if(write){
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||request.headers.has('content-encoding'))return respond(400,{error:'invalid'});
    const reader=request.body?.getReader();
    if(!reader)return respond(400,{error:'invalid'});
    let body,timer;
    try{
     const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2500)});
     let size=0;const parts=[];
     for(;;){const part=await Promise.race([reader.read(),timeout]);if(part.done)break;if((size+=part.value.byteLength)>1024)return respond(400,{error:'invalid'});parts.push(part.value);}
     body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts,size)));
    }catch{return respond(400,{error:'invalid'})}finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
    email=body&&Object.keys(body).length===1?normalizePublicEmail(body.companyEmail):null;
    if(!email)return respond(400,{error:'invalid'});
   }
   if(!await active())return respond(401,{error:'login'});
   const r=await lane.query(COMPANY_CONTACT_SQL,[s.issuer,s.subject,match[1],email]);
   const v=r.rows?.length===1?r.rows[0].value:null;
   if(!v||v.organizationId!==match[1]||(v.companyEmail!==null&&!normalizePublicEmail(v.companyEmail)))return respond(503,{error:'unavailable'});
   return await active()?respond(200,{organizationId:match[1],companyEmail:v.companyEmail}):respond(401,{error:'login'});
  }catch(e){return respond(e?.code==='42501'?403:e?.code==='22023'?400:503,{error:'unavailable'})}
 };
}
