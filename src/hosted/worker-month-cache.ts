// Display-only, short-lived, per-device snapshot. Never a source of authority,
// never an API response cache, never used to open/edit/approve a shift.
export const workerCacheEpochKey='timeax-own-month-cache-epoch-v1';
export const workerCacheResetEvent='timeax-own-month-cache-reset';
const dbName='timeax-own-month-display-v1',storeName='months',ttl=24*60*60*1000,maxRows=6;
const uuid=(s:string)=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
export type CachedDay={work:number;planned:boolean;absence:boolean;times:{start:string;end:string}[]};
export type MonthPreview={recorded:number;shifts:number;pending:number;disputes:number;days:Record<string,CachedDay>};
export type MonthSnapshot=MonthPreview&{key:string;epoch:string;savedAt:number;month:string};
const integer=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
const time=(s:unknown)=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
export function cacheEpoch():string|undefined{
 try{let value=localStorage.getItem(workerCacheEpochKey);if(!value||!uuid(value)){value=crypto.randomUUID();localStorage.setItem(workerCacheEpochKey,value)}return value}catch{return undefined}
}
export function monthCacheKey(epoch:string|undefined,org:string,member:string,month:string,mask:string){
 return epoch&&uuid(epoch)&&uuid(org)&&uuid(member)&&/^20\d\d-(0[1-9]|1[0-2])$/.test(month)&&/^[01]{3}$/.test(mask)?[epoch,org,member,month,mask].join('/'):undefined;
}
export function validMonthSnapshot(v:unknown,key:string,epoch:string,month:string,now=Date.now()):v is MonthSnapshot{
 if(!v||typeof v!=='object')return false;
 const a=v as MonthSnapshot;
 if(a.key!==key||a.epoch!==epoch||a.month!==month||!integer(a.savedAt,now)||now-a.savedAt>ttl||
  !integer(a.recorded,31*24*60*32)||!integer(a.shifts,1000)||!integer(a.pending,1000)||!integer(a.disputes,1000)||
  !a.days||typeof a.days!=='object'||Array.isArray(a.days)||Object.keys(a.days).length>31)return false;
 return Object.entries(a.days).every(([day,d])=>day.startsWith(month+'-')&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day&&
  d&&integer(d.work,32)&&typeof d.planned==='boolean'&&typeof d.absence==='boolean'&&Array.isArray(d.times)&&d.times.length===d.work&&d.times.every(t=>t&&time(t.start)&&time(t.end)));
}
function open():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  try{const req=indexedDB.open(dbName,1);req.onupgradeneeded=()=>{req.result.createObjectStore(storeName,{keyPath:'key'})};req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>db.close();resolve(db)};req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('blocked'))}catch(error){reject(error)}
 });
}
async function withStore<T>(mode:IDBTransactionMode,run:(s:IDBObjectStore,done:(value:T)=>void)=>void):Promise<T|undefined>{
 let db:IDBDatabase|undefined;
 try{db=await open();return await new Promise<T>((resolve,reject)=>{const tx=db!.transaction(storeName,mode);let value:T;tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);run(tx.objectStore(storeName),v=>{value=v})})}catch{return undefined}finally{db?.close()}
}
export async function readMonthSnapshot(key:string,epoch:string,month:string){
 if(cacheEpoch()!==epoch)return;
 const value=await withStore<unknown>('readonly',(s,done)=>{const req=s.get(key);req.onsuccess=()=>done(req.result)});
 return cacheEpoch()===epoch&&validMonthSnapshot(value,key,epoch,month)?value:undefined;
}
export async function writeMonthSnapshot(snapshot:MonthSnapshot){
 if(cacheEpoch()!==snapshot.epoch||!validMonthSnapshot(snapshot,snapshot.key,snapshot.epoch,snapshot.month))return;
 await withStore<void>('readwrite',(s,done)=>{
  if(cacheEpoch()!==snapshot.epoch)return done();
  const req=s.getAll();
  req.onsuccess=()=>{
   if(cacheEpoch()!==snapshot.epoch)return done();
   const old=(req.result as MonthSnapshot[]).filter(row=>row.key!==snapshot.key);
   const live=old.filter(row=>row.epoch===snapshot.epoch&&validMonthSnapshot(row,row.key,row.epoch,row.month)).sort((a,b)=>b.savedAt-a.savedAt);
   const keep=new Set(live.slice(0,maxRows-1).map(row=>row.key));
   for(const row of old)if(!keep.has(row.key))s.delete(row.key);
   s.put(snapshot);done();
  };
 });
}
export async function clearWorkerMonthCache(){
 // Rotate the fence BEFORE clearing so an in-flight writer from another tab
 // cannot put an old account's snapshot back after sign-out.
 try{localStorage.setItem(workerCacheEpochKey,crypto.randomUUID());window.dispatchEvent(new Event(workerCacheResetEvent))}catch{}
 await withStore<void>('readwrite',(s,done)=>{s.clear();done()});
}
export const monthCacheCopy=(language:string)=>({
 ru:{refresh:'Обновляем данные…',old:'Данные сохранены ранее, обновление не завершено',asOf:'Часы загружены',readonly:'Сохранённые смены · только просмотр',wait:'Детали будут доступны после обновления часов с сервера'},
 uk:{refresh:'Оновлюємо дані…',old:'Дані збережені раніше, оновлення не завершено',asOf:'Години завантажено',readonly:'Збережені зміни · лише перегляд',wait:'Деталі будуть доступні після оновлення годин із сервера'},
 pl:{refresh:'Aktualizujemy dane…',old:'Zapisane wcześniej dane, aktualizacja nieukończona',asOf:'Wczytano godziny',readonly:'Zapisane zmiany · tylko podgląd',wait:'Szczegóły będą dostępne po odświeżeniu godzin z serwera'},
 en:{refresh:'Updating data…',old:'Previously saved data; update incomplete',asOf:'Hours loaded',readonly:'Saved shifts · read only',wait:'Details will be available after hours are refreshed from the server'}
}[language.split('-')[0]]??{refresh:'Updating data…',old:'Previously saved data; update incomplete',asOf:'Hours loaded',readonly:'Saved shifts · read only',wait:'Details will be available after hours are refreshed from the server'});
