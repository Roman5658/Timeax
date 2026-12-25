import {useEffect,useRef,useState} from 'react';
import {cacheEpoch,monthCacheKey,readMonthSnapshot,writeMonthSnapshot,clearWorkerMonthCache,workerCacheEpochKey,workerCacheResetEvent,type MonthPreview,type MonthSnapshot} from './worker-month-cache';
export function useWorkerMonthCache(org:string,member:string,month:string,mask:string,verified:MonthPreview|undefined,verifiedAt:number|undefined,blocked:boolean){
 // WorkerCalendar mounts only beneath the verified exact workspace/terms gate.
 const epoch=useRef(cacheEpoch()),[snapshot,setSnapshot]=useState<MonthSnapshot>(),[disabled,setDisabled]=useState(false);
 const key=monthCacheKey(epoch.current,org,member,month,mask);
 const lastStored=useRef('');
 const live=useRef(verified);live.current=verified;
 useEffect(()=>{
  const reset=()=>{setDisabled(true);setSnapshot(undefined)};
  const onStorage=(e:StorageEvent)=>{if(e.key===workerCacheEpochKey||e.key===null)reset()};
  window.addEventListener(workerCacheResetEvent,reset);window.addEventListener('storage',onStorage);
  return()=>{window.removeEventListener(workerCacheResetEvent,reset);window.removeEventListener('storage',onStorage)};
 },[]);
 useEffect(()=>{
  if(blocked){setSnapshot(undefined);void clearWorkerMonthCache();}
 },[blocked]);
 useEffect(()=>{
  if(!key||!epoch.current||disabled||blocked)return;
  let active=true;const e=epoch.current;
  void readMonthSnapshot(key,e,month).then(value=>{if(active&&!live.current&&cacheEpoch()===e)setSnapshot(value)});
  return()=>{active=false};
 },[key,month,blocked,disabled]);
 useEffect(()=>{
  if(!key||!epoch.current||disabled||blocked||!verified||verifiedAt===undefined||cacheEpoch()!==epoch.current)return;
  const next={...verified,key,epoch:epoch.current,month,savedAt:verifiedAt};
  const serialized=JSON.stringify(next);if(lastStored.current===serialized)return;lastStored.current=serialized;
  setSnapshot(next);void writeMonthSnapshot(next);
 },[key,month,verified,verifiedAt,blocked,disabled]);
 return !disabled&&!blocked&&snapshot&&snapshot.key===key&&snapshot.epoch===epoch.current&&cacheEpoch()===epoch.current?snapshot:undefined;
}
