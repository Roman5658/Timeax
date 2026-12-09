import {ISSUER} from './provider-adapters.mjs';

export const FACTORY_PROFILE_ROLE='timeax_factory_profile_login';
export const FACTORY_PROFILE_OWNER='timeax_factory_setup_owner';
export const FACTORY_PROFILE_RPC='timeax_api.factory_profile(text,text,text,jsonb)';
export const FACTORY_PROFILE_SQL='SELECT timeax_api.factory_profile($1::text,$2::text,$3::text,$4::jsonb) AS value';
const id='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const route=new RegExp('^/api/factory-profile/('+id+')$');
export const factoryProfilePath=path=>route.test(path);
const unsafe=/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069@]/u;
const reply=(status,body)=>Response.json(body,{status,headers:{
 'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'
}});

async function readProfileInput(request){
 if(request.headers.has('content-encoding')||
  !/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||!request.body)return null;
 const reader=request.body.getReader();
 let timer;
 try{
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2500)});
  let size=0;const chunks=[];
  for(;;){
   const {done,value}=await Promise.race([reader.read(),timeout]);if(done)break;
   size+=value.length;if(size>4096)return null;chunks.push(value);
  }
  const input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)));
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='businessAddress,directoryVisible'
   ||typeof input.businessAddress!=='string'||input.businessAddress.length>200||unsafe.test(input.businessAddress)
   ||typeof input.directoryVisible!=='boolean'||input.directoryVisible&&!input.businessAddress.trim())return null;
  return {businessAddress:input.businessAddress.trim(),directoryVisible:input.directoryVisible};
 }catch{return null}finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
}

export function createFactoryProfileHandler({origin,lane,resolveSession,now=Date.now}){
 if(new URL(origin).origin!==origin||!origin.startsWith('https://')||typeof lane?.query!=='function'||typeof resolveSession!=='function')
  throw Error('Factory profile requires a scoped HTTPS service');
 return async request=>{
  try{
   const url=new URL(request.url),match=route.exec(url.pathname);
   if(url.origin!==origin||url.search||url.hash||!match)return reply(404,{error:'not-found'});
   const write=request.method==='POST';
   if(!write&&request.method!=='GET')return reply(405,{error:'not-allowed'});
   const from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
   if((write?from!==origin:from!==null&&from!==origin)||(site!==null&&site!=='same-origin')
    ||[...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))
    return reply(403,{error:'denied'});
   const session=await resolveSession(request);
   const active=async()=>!request.signal.aborted&&session?.state==='verified'&&session.issuer===ISSUER
    &&typeof session.subject==='string'&&new RegExp('^'+id+'$').test(session.subject)&&session.emailConfirmed===true
    &&session.isAnonymous===false&&session.expiresAt>now()&&typeof session.isActive==='function'&&await session.isActive()===true;
   if(!await active())return reply(session?.state==='unavailable'?503:401,{error:'login'});
   const input=write?await readProfileInput(request):{};
   if(!input)return reply(400,{error:'invalid'});
   if(write&&!await active())return reply(401,{error:'login'});
   const result=await lane.query(FACTORY_PROFILE_SQL,[session.issuer,session.subject,write?'save':'read',JSON.stringify({...input,organizationId:match[1]})]);
   const v=result.rows?.length===1?result.rows[0].value:null;
   if(!v||v.organizationId!==match[1]||typeof v.name!=='string'||!v.name
    ||v.nip!==null&&(typeof v.nip!=='string'||!/^\d{10}$/.test(v.nip))||typeof v.businessAddress!=='string'
    ||v.businessAddress.length>200||unsafe.test(v.businessAddress)||typeof v.directoryVisible!=='boolean'
    ||v.directoryVisible&&(!v.nip||!v.businessAddress))return reply(503,{error:'unavailable'});
   if(!await active())return reply(401,{error:'login'});
   return reply(200,{organizationId:v.organizationId,name:v.name,nip:v.nip,businessAddress:v.businessAddress,directoryVisible:v.directoryVisible});
  }catch(e){
   return e?.code==='42501'?reply(403,{error:'denied'}):
    ['22023','23514'].includes(e?.code)?reply(400,{error:'invalid'}):reply(503,{error:'unavailable'});
  }
 };
}
