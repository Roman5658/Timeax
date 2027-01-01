// In-memory stale-while-revalidate cache for cabinet reads.
//
// Agency overview data names many workers, so unlike the worker's own
// display snapshot (worker-month-cache) this never touches localStorage or
// IndexedDB: it lives only for the tab session, is keyed by workspace and
// member, and is fenced by the same epoch that sign-out rotates. A stale
// entry is shown instantly while a fresh read runs in the background; the
// fresh result silently replaces it. Errors are never cached.
import {cacheEpoch,workerCacheResetEvent} from './worker-month-cache.ts';

export const readCacheFreshMs=30_000;
export const readCacheMaxAgeMs=15*60_000;
const maxEntries=24;

type Entry={data:unknown;epoch:string|undefined;savedAt:number};
const entries=new Map<string,Entry>();

export function readCacheKey(name:string,org:string,member:string,scope=''){
 return JSON.stringify([name,org,member,scope]);
}
export function getCachedRead<T>(key:string,now=Date.now()):{data:T;fresh:boolean}|undefined{
 const entry=entries.get(key);
 if(!entry)return undefined;
 if(entry.epoch!==cacheEpoch()||now-entry.savedAt>readCacheMaxAgeMs||entry.savedAt>now){
  entries.delete(key);return undefined;
 }
 return {data:entry.data as T,fresh:now-entry.savedAt<=readCacheFreshMs};
}
export function setCachedRead(key:string,data:unknown,now=Date.now()){
 entries.delete(key);
 entries.set(key,{data,epoch:cacheEpoch(),savedAt:now});
 while(entries.size>maxEntries){
  const oldest=entries.keys().next().value;
  if(oldest===undefined)break;
  entries.delete(oldest);
 }
}
export function dropCachedRead(key:string){entries.delete(key)}
export function clearReadCache(){entries.clear()}

// Sign-out and account switches rotate the worker-cache epoch and fire this
// event; drop every cabinet snapshot with it.
if(typeof window!=='undefined')window.addEventListener(workerCacheResetEvent,clearReadCache);
