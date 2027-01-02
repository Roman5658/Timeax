import {createHmac,randomBytes} from 'node:crypto';
import {BlockList,isIP,SocketAddress} from 'node:net';

// Connection metadata may only be set by our HTTP adapter. It is not a request
// header, login credential, organization identifier, or authority to access data.
const requestSources=new WeakMap(),sourceSecret=randomBytes(32);
export function attachPublicRequestSource(request,source){
 if(typeof source==='string'&&source.length>0&&source.length<=100)
  requestSources.set(request,createHmac('sha256',sourceSecret).update(source).digest('hex'));
}
export const publicRequestSource=request=>requestSources.get(request)??null;
export const publicAbusePath=path=>path==='/api/timeax/public/nip'||path==='/api/accountant-link/exchange'||/^\/api\/timeax\/auth\/public\/(?:password|start|verify|password-reset\/(?:start|verify))$/.test(path);

function canonicalIP(value){
 if(typeof value!=='string'||value.includes('%')||!isIP(value))return null;
 const address=new SocketAddress({address:value,family:isIP(value)===4?'ipv4':'ipv6'}).address;
 return address.startsWith('::ffff:')&&isIP(address.slice(7))===4?address.slice(7):address;
}
// IPv6 privacy addresses rotate within a prefix; group by /64. IPv4 addresses
// remain individual. Treat this as a conservative abuse signal, not identity.
function networkKey(ip){
 if(!ip)return null;
 if(isIP(ip)===4)return 'v4:'+ip;
 const parts=ip.split('::'),front=parts[0]?.split(':').filter(Boolean)??[],back=parts[1]?.split(':').filter(Boolean)??[];
 const expanded=parts.length===2?[...front,...Array(8-front.length-back.length).fill('0'),...back]:front;
 if(expanded.length!==8)return null;
 return 'v6:'+expanded.slice(0,4).map(n=>Number.parseInt(n,16).toString(16)).join(':')+'/64';
}
export const directPublicSource=req=>networkKey(canonicalIP(req.socket?.remoteAddress));

// The edge visitor header and the XFF chain must agree; true-client-ip is
// only set by some edge plans, so it is required to match when present but
// not required to exist. Never select arbitrary XFF entries as asserted by
// the browser. Callers decide when these headers may be trusted at all.
function edgeVisitorSource(req){
 const a=canonicalIP(req.headers['cf-connecting-ip']),b=canonicalIP(req.headers['true-client-ip']);
 const forwarded=req.headers['x-forwarded-for'];
 if(!a||req.headers['true-client-ip']!==undefined&&a!==b
  ||typeof forwarded!=='string'||forwarded.length>1024)return null;
 const chain=forwarded.split(',').map(value=>canonicalIP(value.trim()));
 if(chain.length>16||chain.some(ip=>!ip)||chain[0]!==a&&chain.at(-1)!==a)return null;
 return networkKey(a);
}

// Deliberately opt-in after staging proves the ingress behavior. Socket peers
// must match a narrowly pinned ingress range, not generic private networks.
export function createRenderPublicSource(cidrs){
 if(typeof cidrs!=='string'||!cidrs.trim())throw Error('Verified ingress prefixes required');
 const trusted=new BlockList(),entries=cidrs.split(',').map(s=>s.trim());
 if(entries.length>64)throw Error('Too many verified ingress prefixes');
 for(const entry of entries){
  const [addr,prefix,...extra]=entry.split('/'),ip=canonicalIP(addr),version=isIP(ip??'');
  const bits=version===4?32:128,n=prefix===undefined?bits:Number(prefix);
  if(!version||extra.length||prefix!==undefined&&!/^\d+$/.test(prefix)||!Number.isInteger(n)||n>(bits)||n<(version===4?24:64))
   throw Error('Invalid verified ingress prefix');
  trusted.addSubnet(ip,n,version===4?'ipv4':'ipv6');
 }
 return req=>{
  const peer=canonicalIP(req.socket?.remoteAddress);
  if(!peer)return null;
  // An unrecognized hosted peer may be a newly rotated shared proxy.
  // Fall back to the existing global/account gates, not a shared-IP lockout.
  if(!trusted.check(peer,isIP(peer)===4?'ipv4':'ipv6'))return null;
  return edgeVisitorSource(req);
 };
}

// Production wiring. Preferred: TIMEAX_PUBLIC_INGRESS_CIDRS pins the socket
// peer to verified ingress ranges (createRenderPublicSource). Without pinned
// ranges we still cannot use the socket peer on Render: it is the shared
// ingress proxy, so per-source limits would lock out every visitor at once.
// On Render (RENDER=true is set by the platform, already used for the bind
// address) the process is reachable only through that ingress, which sets
// the edge visitor headers; a browser cannot reach the socket directly to
// assert them. So there we accept the visitor only when the edge header
// agrees with a consistent XFF chain, and otherwise return null so the
// global/account gates apply instead of a shared-proxy lockout. Spoofing
// would require the ingress to forward client-asserted cf-connecting-ip /
// true-client-ip unchanged; even then it only evades the per-source
// dimension, never the global or per-account limits. Pinning CIDRs removes
// that residual trust once staging proves the ingress ranges.
export function createHostedPublicSource(env=process.env){
 const cidrs=typeof env?.TIMEAX_PUBLIC_INGRESS_CIDRS==='string'
  ?env.TIMEAX_PUBLIC_INGRESS_CIDRS.trim():'';
 if(cidrs){
  try{return createRenderPublicSource(cidrs)}
  catch{
   // A typo must not brick the service or silently widen trust: source
   // limiting stays off (global/account gates remain) until fixed.
   console.error('[timeax] TIMEAX_PUBLIC_INGRESS_CIDRS invalid; per-source public limits disabled');
   return ()=>null;
  }
 }
 if(env?.RENDER!=='true')return null;
 return req=>canonicalIP(req.socket?.remoteAddress)?edgeVisitorSource(req):null;
}

// Single-instance, rolling-window admission plus bounded concurrency. Every
// dimension is checked before any charge; a rejected source cannot consume a
// global slot. Memory is limited by the global admissions in the window.
// The early source gate also works with no global budget via maxKeys.
export function createAbuseGate({global,source,target,windowMs=60_000,activeGlobal=Infinity,activeSource=Infinity,activeTarget=Infinity,maxKeys=4096,now=Date.now}={}){
 const hashKey=randomBytes(32),sources=new Map(),targets=new Map(),globalTimes=[];
 const activeSources=new Map(),activeTargets=new Map();let active=0,nextSweep=-Infinity;
 const tag=(namespace,value)=>typeof value==='string'&&value?createHmac('sha256',hashKey).update(namespace+'\0'+value).digest('hex'):null;
 const prune=(times,at)=>{while(times.length&&times[0]+windowMs<=at)times.shift();return times};
 const sweep=(map,at)=>{for(const [key,times] of map)if(!prune(times,at).length)map.delete(key)};
 const count=(map,key)=>key?map.get(key)??0:0;
 const increment=(map,key)=>{if(key)map.set(key,count(map,key)+1)};
 const decrement=(map,key)=>{if(key){const n=count(map,key)-1;if(n>0)map.set(key,n);else map.delete(key)}};
 const bounded=(map,key,at)=>{
  if(!key)return null;
  const current=map.get(key);if(current)return prune(current,at);
  if(map.size>=maxKeys)return undefined;
  return [];
 };
 const blocked=(seconds=2)=>({ok:false,retryAfter:Math.max(1,Math.ceil(seconds))});
 const retry=(times,at)=>(times[0]+windowMs-at)/1000;
 return {
  enter({source:rawSource,target:rawTarget}={}){
   const at=now();
   if(at>=nextSweep){sweep(sources,at);sweep(targets,at);nextSweep=at+Math.min(windowMs,10_000)}
   const s=tag('source',rawSource),t=tag('target',rawTarget);
   if(active>=activeGlobal||s&&count(activeSources,s)>=activeSource||t&&count(activeTargets,t)>=activeTarget)return blocked();
   const g=prune(globalTimes,at),st=source===undefined?null:bounded(sources,s,at),tt=target===undefined?null:bounded(targets,t,at);
   if(global!==undefined&&g.length>=global)return blocked(retry(g,at));
   if(st===undefined||tt===undefined)return blocked(windowMs/1000);
   if(st&&st.length>=source)return blocked(retry(st,at));
   if(tt&&tt.length>=target)return blocked(retry(tt,at));
   if(global!==undefined)g.push(at);
   if(st){st.push(at);sources.set(s,st)}
   if(tt){tt.push(at);targets.set(t,tt)}
   active++;increment(activeSources,s);increment(activeTargets,t);let released=false;
   return {ok:true,release({refundSource=false}={}){
    if(released)return;released=true;active--;decrement(activeSources,s);decrement(activeTargets,t);
    // Password success is normal shared-NAT use, not a failed credential
    // attempt. Only the source charge is refundable; hard ceilings remain.
    if(refundSource&&st&&sources.get(s)===st){const index=st.indexOf(at);if(index>=0)st.splice(index,1);if(!st.length)sources.delete(s)}
   }};
  }
 };
}
