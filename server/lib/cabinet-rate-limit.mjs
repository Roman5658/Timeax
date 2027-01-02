import {createHash} from 'node:crypto';
import {createAbuseGate} from './public-abuse-gate.mjs';

// Admission control for authenticated cabinet APIs, checked before any
// handler resolves a session or reads the database:
// - a cabinet request without a well-formed session (or accountant-link)
//   cookie is answered 401 immediately, with no DB read at all;
// - a session cookie is rate limited per session, so one client (or one
//   forged cookie being probed against the session store) cannot flood
//   the cabinet lanes. The cookie value itself is never stored: only its
//   SHA-256 goes to the gate, which HMAC-tags it again internally.
// Limits are sized for real cabinet use: entry fires 17+ requests at once
// and several pollers tick every 30-60s, so 240/minute sustained and 24
// concurrent per session leave ample headroom while still bounding abuse.
// The global ceiling only trips under a flood no single instance could
// serve anyway. Assistant, public auth/NIP and accountant exchange keep
// their own dedicated gates and are exempt here; the account-admin route
// authenticates by token, not cookie, and has its own failure limit.
const EXEMPT=[
 '/api/timeax/auth/public/',
 '/api/timeax/assistant',
 '/api/timeax/account-admin',
 '/api/accountant-link/exchange',
 // Stationary NFC terminals authenticate by device/card proof, not by a
 // cabinet session cookie, and have their own admission gates.
 '/api/nfc/',
];
const EXACT_EXEMPT=new Set(['/api/timeax/public/nip']);
export function isCabinetApiPath(path){
 return typeof path==='string'&&path.startsWith('/api/')
  &&!EXACT_EXEMPT.has(path)
  &&!EXEMPT.some(prefix=>path===prefix||path.startsWith(prefix+'/')||prefix.endsWith('/')&&path.startsWith(prefix));
}
const sessionCookieValue=/^[A-Za-z0-9_-]{43}$/;
const accountantCookieValue=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.\d{10}\.[0-9a-f]{64}$/;
function cookieValue(request,name){
 const header=request.headers.get('cookie')??'';
 if(header.length>8192)return null;
 const matching=header.split(';').map(part=>part.trim()).filter(part=>part.startsWith(name+'='));
 return matching.length===1?matching[0].slice(name.length+1):null;
}
export function createCabinetGate({sessionCookieName,now=Date.now,
 perSession=240,activePerSession=24,global=6000,activeGlobal=256,windowMs=60_000}={}){
 if(typeof sessionCookieName!=='string'||!sessionCookieName)throw Error('Cabinet gate session cookie required');
 const gate=createAbuseGate({global,source:perSession,activeGlobal,activeSource:activePerSession,windowMs,now});
 return {
  // Returns null when the request is not a cabinet API call, a ready
  // Response for fast 401/429, or {release} to call when handling ends.
  enter(request,path){
   if(!isCabinetApiPath(path))return null;
   // Accountant-link routes authenticate by their own cookie; every other
   // cabinet route by the session cookie. The wrong cookie is no cookie.
   const credential=path.startsWith('/api/accountant-link/')
    ?(value=>accountantCookieValue.test(value??'')?value:null)
      (cookieValue(request,'__Secure-timeax-accountant'))
    :(value=>sessionCookieValue.test(value??'')?value:null)
      (cookieValue(request,sessionCookieName));
   if(!credential){
    return {response:Response.json({error:'login'},{status:401,headers:{
     'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'}})};
   }
   const permit=gate.enter({source:createHash('sha256').update(credential).digest('hex')});
   if(!permit.ok){
    return {response:Response.json({error:'rate-limited'},{status:429,headers:{
     'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff',
     'Retry-After':String(permit.retryAfter)}})};
   }
   return {release:()=>permit.release()};
  },
 };
}
