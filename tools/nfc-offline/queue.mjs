// Detached first stage: no live route calls this until the authenticated review
// endpoint and device enrollment are ready. IndexedDB stores only pending taps.
const DB='timeax-nfc-offline-v1', TABLE='marks', RECEIPTS='receipts', PHASE='phase';
const ownerPattern=/^[a-f0-9]{64}$/;
const proofPattern=/^[a-f0-9]{32}\.[a-f0-9]{32}\.[a-f0-9]{16}$/i;
const uuidPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const positiveTime=x=>Number.isSafeInteger(x)&&x>0;
const proofDigest=async proof=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof)))).map(x=>x.toString(16).padStart(2,'0')).join('');
export const validTap=x=>typeof x==='string'&&proofPattern.test(x)&&!/^0+$/.test(x.replaceAll('.',''))&&x.split('.').every(p=>!/^0+$/.test(p));
function open(indexedDB){return new Promise((resolve,reject)=>{
 const req=indexedDB.open(DB,4);
 req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(TABLE)){const table=req.result.createObjectStore(TABLE,{keyPath:'id'});table.createIndex('proof','proof',{unique:true});table.createIndex('owner','owner')}const r=req.result.objectStoreNames.contains(RECEIPTS)?req.transaction.objectStore(RECEIPTS):req.result.createObjectStore(RECEIPTS,{keyPath:'id'});if(!r.indexNames.contains('owner'))r.createIndex('owner','owner');if(!r.indexNames.contains('proofDigest'))r.createIndex('proofDigest','proofDigest',{unique:true});if(!req.result.objectStoreNames.contains(PHASE))req.result.createObjectStore(PHASE,{keyPath:'key'})};
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('storage-blocked'));
})}
function transaction(db,mode,fn,tables=[TABLE]){return new Promise((resolve,reject)=>{
 const tx=db.transaction(tables,mode),table=tx.objectStore(tables[0]);let result;
 tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error??Error('storage-failed'));tx.onabort=()=>reject(tx.error??Error('storage-aborted'));
 try{fn(table,v=>{result=v},tx)}catch(e){try{tx.abort()}catch{}reject(e)}
})}
export async function createOfflineQueue({indexedDB,randomId=()=>crypto.randomUUID(),now=Date.now,maxPending=32}={}){
 if(!indexedDB||typeof randomId!=='function'||typeof now!=='function')throw Error('storage-unavailable');
 const db=await open(indexedDB);db.onversionchange=()=>db.close();let running=false;
 function list(owner){if(!ownerPattern.test(owner??''))throw Error('invalid-owner');return transaction(db,'readonly',(table,set)=>{const r=table.index('owner').getAll(owner);r.onsuccess=()=>set(r.result.sort((a,b)=>a.observedAt-b.observedAt||a.id.localeCompare(b.id)))})}
 const bindingOf=proof=>proof.toLowerCase().split('.')[0];
 const phaseKey=(owner,binding)=>owner+':'+binding;
 const phaseOf=(tx,owner,binding,callback)=>{
  const a=tx.objectStore(TABLE).index('owner').getAll(owner),b=tx.objectStore(RECEIPTS).index('owner').getAll(owner),p=tx.objectStore(PHASE).get(phaseKey(owner,binding));let ready=0;
  function done(){if(++ready!==3)return;const candidates=[...a.result.filter(r=>bindingOf(r.proof)===binding),...b.result.filter(r=>r.binding===binding),...(p.result?[p.result]:[])].filter(r=>r.action==='start'||r.action==='end').sort((x,y)=>y.observedAt-x.observedAt);callback(candidates[0]??null)}
  a.onsuccess=done;b.onsuccess=done;p.onsuccess=done;
 };
 async function nextAction(owner,proof){if(!ownerPattern.test(owner??'')||!validTap(proof))return null;const normalized=proof.toLowerCase(),digest=await proofDigest(normalized),binding=bindingOf(normalized);return transaction(db,'readonly',(table,set,tx)=>{
  const prior=tx.objectStore(RECEIPTS).index('proofDigest').get(digest);prior.onsuccess=()=>{if(prior.result){set(null);return}const existing=table.index('proof').get(normalized);existing.onsuccess=()=>{if(existing.result){set(null);return}phaseOf(tx,owner,binding,last=>set(last?.action==='start'?'end':'start'))}};
 },[TABLE,RECEIPTS,PHASE])}
 function enqueue({owner,proof,action,observedAt,ticket,strict=false}){
  const id=randomId();if(!ownerPattern.test(owner??'')||!validTap(proof)||!['start','end'].includes(action)||!positiveTime(observedAt)||observedAt>now()+1000||!uuidPattern.test(id)||typeof ticket!=='string'||ticket.length>600||!/^[-_A-Za-z0-9]+\.[a-f0-9]{64}$/.test(ticket))throw Error('invalid-mark');
  const row={id,owner,proof:proof.toLowerCase(),action,observedAt,ticket};
  return proofDigest(row.proof).then(digest=>transaction(db,'readwrite',(table,set,tx)=>{
   const prior=tx.objectStore(RECEIPTS).index('proofDigest').get(digest);
   prior.onsuccess=()=>{if(prior.result){const old=prior.result;set(old.owner===owner&&old.action===action?{state:'already-sent',id:old.id}:{state:'conflict'});return;}
   const existing=table.index('proof').get(row.proof);
   existing.onsuccess=()=>{
    const old=existing.result;
    if(old){set(old.owner===owner&&old.action===action?{state:'already-pending',id:old.id}:{state:'conflict'});return}
    const count=table.count();count.onsuccess=()=>{
     if(count.result>=maxPending){set({state:'queue-full'});return}
     phaseOf(tx,owner,bindingOf(row.proof),last=>{
      if(strict&&((last?.action==='start'?'end':'start')!==action||last&&observedAt<=last.observedAt)){set({state:'action-changed'});return}
      const r=table.add({...row,proofDigest:digest});r.onsuccess=()=>{if(!last||observedAt>=last.observedAt)tx.objectStore(PHASE).put({key:phaseKey(owner,bindingOf(row.proof)),owner,binding:bindingOf(row.proof),action,observedAt});set({state:'pending',id})};
     });
    }
   }}
  },[TABLE,RECEIPTS,PHASE]));
 }
 async function noteOnline({owner,proof,action,observedAt}){
  if(!ownerPattern.test(owner??'')||!validTap(proof)||!['start','end'].includes(action)||!positiveTime(observedAt))return false;const normalized=proof.toLowerCase(),binding=bindingOf(normalized),digest=await proofDigest(normalized);
  return transaction(db,'readwrite',(table,set,tx)=>{const prior=tx.objectStore(RECEIPTS).index('proofDigest').get(digest);prior.onsuccess=()=>{if(prior.result){set(prior.result.owner===owner&&prior.result.action===action);return}const local=table.index('proof').get(normalized);local.onsuccess=()=>{if(local.result){set(false);return}phaseOf(tx,owner,binding,last=>{tx.objectStore(RECEIPTS).put({id:randomId(),owner,binding,action,observedAt,state:'already_recorded',proofDigest:digest});if(!last||observedAt>=last.observedAt)tx.objectStore(PHASE).put({key:phaseKey(owner,binding),owner,binding,action,observedAt});set(true)})}}},[TABLE,RECEIPTS,PHASE]);
 }
 // An HTTP 200 alone is insufficient. Remove only a matching durable receipt
 // after the same authenticated identity has submitted. Retry identical ID.
 async function flush(owner,submit){
  if(running)return {busy:true};if(typeof submit!=='function')throw Error('submit-unavailable');
  running=true;let delivered=0,alreadyRecorded=0,manualReview=0;
  try{for(const row of await list(owner)){
   let result;try{const {proofDigest:_,manualReview:__,...body}=row;result=await submit(body)}catch{break}
   if(result?.id!==row.id)break;
   if(result.state==='manual_review'){
    // Explicit server review-required rejection is not a durable receipt.
    // Retain original evidence, flag it, but do not prevent later marks.
    await transaction(db,'readwrite',(table,set)=>{const r=table.get(row.id);r.onsuccess=()=>{if(r.result?.owner===owner&&r.result?.proof===row.proof)table.put({...r.result,manualReview:true});set(true)}});manualReview++;continue;
   }
   if(!['pending_review','already_recorded'].includes(result.state))break;
   await transaction(db,'readwrite',(table,set,tx)=>{const r=table.get(row.id);r.onsuccess=()=>{if(r.result?.owner===owner&&r.result?.proof===row.proof){tx.objectStore(RECEIPTS).put({id:row.id,owner,binding:row.proof.split('.')[0],action:row.action,observedAt:row.observedAt,state:result.state,proofDigest:row.proofDigest});table.delete(row.id)}set(true)}},[TABLE,RECEIPTS]);delivered++;if(result.state==='already_recorded')alreadyRecorded++;
  }return {delivered,remaining:(await list(owner)).length,...(manualReview?{manualReview}:{}),...(alreadyRecorded?{alreadyRecorded}:{})};}finally{running=false}
 }
 function receipts(owner){if(!ownerPattern.test(owner??''))throw Error('invalid-owner');return transaction(db,'readonly',(table,set)=>{const r=table.index('owner').getAll(owner);r.onsuccess=()=>set(r.result)},[RECEIPTS])}
 async function unresolved(owner,binding){const marks=(await list(owner)).filter(r=>r.proof.split('.')[0]===binding).map(r=>({id:r.id,action:r.action,observedAt:r.observedAt,state:r.manualReview?'manual_review':'local'}));return [...marks,...(await receipts(owner)).filter(r=>r.binding===binding&&r.state==='pending_review')].sort((a,b)=>a.observedAt-b.observedAt||a.id.localeCompare(b.id))}
 async function resolveReceipt(owner,id){if(!ownerPattern.test(owner??'')||!uuidPattern.test(id))throw Error('invalid-receipt');return transaction(db,'readwrite',(table,set)=>{const r=table.get(id);r.onsuccess=()=>{if(r.result?.owner===owner){table.put({...r.result,state:'resolved'});set(true)}else set(false)}},[RECEIPTS])}
 async function hasAny(){const count=async tableName=>transaction(db,'readonly',(table,set)=>{const r=table.count();r.onsuccess=()=>set(r.result)},[tableName]);return (await count(TABLE))>0||await transaction(db,'readonly',(table,set)=>{const r=table.getAll();r.onsuccess=()=>set(r.result.some(x=>x.state==='pending_review'))},[RECEIPTS])}
 return Object.freeze({enqueue,list,flush,receipts,unresolved,resolveReceipt,hasAny,nextAction,noteOnline,close:()=>db.close()});
}
