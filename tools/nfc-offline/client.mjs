// Candidate integration for the real stationary NFC panel. Enabled only by
// the server's explicit offline capability, never by client configuration.
import {createOfflineQueue,validTap} from './offline-queue.mjs';
export const OFFLINE_LEASE_KEY='timeax-nfc-offline-lease-v1', OFFLINE_GENERATION_KEY='timeax-nfc-offline-generation-v1', OFFLINE_QUEUE_FLAG='timeax-nfc-offline-has-queue-v1';
const BASE='/nfc/stationary-clock', API='/api/nfc/stationary-clock/offline';
const validLease=x=>x&&typeof x==='object'&&Object.keys(x).length===3&&/^[a-f0-9]{64}$/.test(x.owner??'')&&typeof x.ticket==='string'&&x.ticket.length<=600&&/^[-_A-Za-z0-9]+\.[a-f0-9]{64}$/.test(x.ticket)&&Number.isSafeInteger(x.expiresAt);
export function clearOfflineLease(storage){try{storage?.removeItem(OFFLINE_LEASE_KEY);storage?.setItem(OFFLINE_GENERATION_KEY,crypto.randomUUID())}catch{}}
function generation(storage){try{return storage?.getItem(OFFLINE_GENERATION_KEY)??''}catch{return null}}
function readLease(storage){try{const x=JSON.parse(storage?.getItem(OFFLINE_LEASE_KEY)??'null');return validLease(x)?x:null}catch{return null}}
export function createOfflineNfcClient({storage,indexedDB,navigator,fetch,now=Date.now,onSynced=()=>{},queueFactory=createOfflineQueue,activate}={}){
 let queuePromise,preparing,verified,stopped=false;
 const getQueue=()=>queuePromise??=(queueFactory({indexedDB,now}).catch(e=>{queuePromise=null;throw e}));
 const activeLease=()=>{const l=readLease(storage);return l&&l.expiresAt>=now()?l:null};
 async function post(path,body){const r=await fetch(API+path,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(6000)});let value;try{value=await r.json()}catch{}return {status:r.status,value}}
 async function install(){
  if(activate)return activate();
  const sw=navigator?.serviceWorker;if(!sw||typeof sw.register!=='function')return false;
  const r=await sw.register(BASE+'/offline-sw.js',{scope:BASE});
  // Registration may exist but still lack a fully cached active shell.
  const stop=Date.now()+7000;
  while(r.active?.state!=='activated'&&Date.now()<stop){await new Promise(resolve=>setTimeout(resolve,80))}
  return !!r.active&&r.active.state==='activated';
 }
 async function synchronize(){
  if(stopped||navigator?.onLine===false)return null;if(preparing)return preparing;
  let finishVerify;verified=new Promise(resolve=>{finishVerify=resolve});
  preparing=(async()=>{
   const epoch=generation(storage);if(epoch===null)return null;
   const unchanged=()=>!stopped&&generation(storage)===epoch;
   // A valid prepared phone with no queued or unresolved marks does not add
   // a DB request to each ordinary online scan. Any write still refreshes
   // the authenticated owner first. Renew daily in a seven-day lease.
   const cached=activeLease();if(cached&&cached.expiresAt-now()>6*86400000){try{const q=await getQueue();if(unchanged()&&!(await q.hasAny())){finishVerify(true);return {delivered:0,remaining:0,skipped:true}}}catch{}}
   let r;try{r=await post('/prepare',{})}catch{return null}
   if(!unchanged())return null;
   if([401,403,404].includes(r.status)){clearOfflineLease(storage);return null}
   if(r.status!==200||!validLease(r.value)||r.value.expiresAt<now())return null;
   const lease=r.value;
   // Authentication and exact owner come fresh from the server. Never submit
   // another owner's stored proof after account switching.
   const old=readLease(storage);if(old&&old.owner!==lease.owner){try{storage?.removeItem(OFFLINE_LEASE_KEY)}catch{return null}}
   let q;try{q=await getQueue()}catch{return null}
   // A previous lease means this browser was already prepared. Authenticate
   // before presenting a new offline action, but don't wait for the full queue.
   try{if(old?.owner===lease.owner&&unchanged()){const latest=readLease(storage);if(!latest||latest.expiresAt<lease.expiresAt)storage?.setItem(OFFLINE_LEASE_KEY,JSON.stringify(lease));finishVerify(true)}else if(await install()&&unchanged()){storage?.setItem(OFFLINE_LEASE_KEY,JSON.stringify(lease));finishVerify(true)}else finishVerify(false)}catch{finishVerify(false)}
   const current=await q.flush(lease.owner,async mark=>{
    if(!unchanged())throw Error('closed');
    const result=await post('/submit',mark);if(result.status===409&&result.value?.error==='review-required')return {id:mark.id,state:'manual_review'};if(result.status!==200)throw Error('not-accepted');return result.value;
   });
   if(unchanged()){
    let resolved=0;const list=(await q.receipts(lease.owner)).filter(x=>x.state==='pending_review');for(let i=0;i<list.length&&i<48&&unchanged();i+=12){const ids=list.slice(i,i+12).map(x=>x.id);try{const s=await post('/status',{ids});if(s.status!==200||!Array.isArray(s.value?.items)||!unchanged())break;for(const item of s.value.items)if(ids.includes(item.id)&&['approved','rejected'].includes(item.state)){await q.resolveReceipt(lease.owner,item.id);resolved++}}catch{break}}
    try{if(await install()&&unchanged()){const latest=readLease(storage);if(latest?.owner!==lease.owner||latest.expiresAt<lease.expiresAt)storage?.setItem(OFFLINE_LEASE_KEY,JSON.stringify(lease));}if(!(await q.hasAny())&&unchanged())storage?.removeItem(OFFLINE_QUEUE_FLAG)}catch{/* No offline capability if setup fails. */}onSynced({...current,resolved})
   }
   return current;
  })().catch(()=>null).finally(()=>{finishVerify(false);preparing=null});return preparing;
 }
 async function unresolved(proof){const lease=activeLease();if(!lease||!validTap(proof))return [];try{return await (await getQueue()).unresolved(lease.owner,proof.toLowerCase().split('.')[0])}catch{return []}}
 async function verifyPendingOwner(){void synchronize();return verified?await verified:false}
 async function pending(){const lease=readLease(storage);if(!lease)return false;try{const q=await getQueue();return (await q.list(lease.owner)).length>0||(await q.receipts(lease.owner)).some(x=>x.state==='pending_review')}catch{return false}}
 async function nextAction(proof){const lease=activeLease();if(!lease||!validTap(proof))return null;try{return await (await getQueue()).nextAction(lease.owner,proof)}catch{return null}}
 async function noteOnline(proof,action,observedAt,fresh){const epoch=generation(storage);if(epoch===null||stopped)return false;let lease=activeLease();const old=readLease(storage);if(validLease(fresh)&&fresh.expiresAt>now()&&old?.owner===fresh.owner){try{storage?.setItem(OFFLINE_LEASE_KEY,JSON.stringify(fresh));lease=fresh}catch{}}if(!lease){await synchronize();lease=activeLease()}if(!lease||generation(storage)!==epoch||stopped||validLease(fresh)&&fresh.owner!==lease.owner)return false;try{return await (await getQueue()).noteOnline({owner:lease.owner,proof,action,observedAt})}catch{return false}}
 async function save(proof,action,observedAt,strict=false){const lease=activeLease();if(stopped||!lease||!validTap(proof))return {state:'unavailable'};try{const result=await (await getQueue()).enqueue({owner:lease.owner,ticket:lease.ticket,proof,action,observedAt,strict});if(['pending','already-pending','already-sent'].includes(result.state)){try{storage?.setItem(OFFLINE_QUEUE_FLAG,'1')}catch{}}return result}catch{return {state:'unavailable'}}}
 return Object.freeze({isReady:()=>!stopped&&!!activeLease(),save,unresolved,synchronize,pending,verifyPendingOwner,nextAction,noteOnline,stop:()=>{stopped=true;void queuePromise?.then(q=>q.close()).catch(()=>{})}});
}
