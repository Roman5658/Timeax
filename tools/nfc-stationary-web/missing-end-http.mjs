import {CLOCK_MISSING_END} from './server.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const response=(status,v)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
export function createMissingEndHandler({origin,resolveManagedSession,run,now=Date.now}){
 return async request=>{
  const u=new URL(request.url);
  if(u.origin!==origin||u.pathname!==CLOCK_MISSING_END||u.search||u.hash)return response(404,{error:'unavailable'});
  if(request.method!=='POST')return response(405,{error:'unavailable'});
  if(request.headers.get('origin')!==origin||request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin')
   return response(403,{error:'denied'});
  try{
   if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||!request.body||request.headers.has('content-encoding'))
    return response(400,{error:'invalid'});
   let size=0;const chunks=[];const reader=request.body.getReader();
   let timer;
   try{
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2500)});
    for(;;){const part=await Promise.race([reader.read(),timeout]);if(part.done)break;if((size+=part.value.length)>2048)return response(400,{error:'invalid'});chunks.push(part.value)}
   }finally{clearTimeout(timer);void reader.cancel().catch(()=>{})}
   let b;
   try{b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))}catch{return response(400,{error:'invalid'})}
   if(!exact(b,['organizationId','action','input'])||!uuid(b.organizationId))return response(400,{error:'invalid'});
   const {action,input}=b,fields={list:[],report:['id','endLocal','comment'],approve:['id','endLocal'],reject:['id'],seen:['id']};
   if(!Object.hasOwn(fields,action)||!exact(input,fields[action])||action!=='list'&&!uuid(input.id)
    ||Object.hasOwn(input,'endLocal')&&(typeof input.endLocal!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.endLocal))
    ||Object.hasOwn(input,'comment')&&(typeof input.comment!=='string'||input.comment.length>500||/[\p{Cc}\p{Cs}]/u.test(input.comment)))
    return response(400,{error:'invalid'});
   const s=await resolveManagedSession(request);
   if(s?.state==='unavailable')return response(503,{error:'unavailable'});
   if(s?.state!=='verified'||s.emailConfirmed!==true||s.isAnonymous!==false||s.expiresAt<=now()||
      !/^[a-f0-9]{64}$/.test(s.pushSessionKey??'')||!await s.isActive())return response(401,{error:'login'});
   const v=await run({...s,dbSessionDigest:s.pushSessionKey},b.organizationId,action,input);
   if(!v)return response(action==='list'?403:409,{error:action==='list'?'denied':'changed'});
   return response(200,v);
  }catch{return response(503,{error:'unavailable'})}
 };
}
