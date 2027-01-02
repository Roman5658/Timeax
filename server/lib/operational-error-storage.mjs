import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat,realpath,open,rename,unlink} from 'node:fs/promises';
import {normalizeJournalSnapshot} from './operational-error-journal.mjs';
const FILE='timeax-error-journal.json';
const MAX_BYTES=450_000;
const empty=()=>({version:2,discarded:0,entries:[]});
const normalizePath=x=>process.platform==='win32'?path.normalize(x).toLowerCase():path.normalize(x);
const noFollow=constants.O_NOFOLLOW??0;

export async function openIncidentFile(directory,{delayMs=450,fileName=FILE,normalize=normalizeJournalSnapshot,emptySnapshot=empty,maxBytes=MAX_BYTES}={}){
 if(!directory)return null;
 let dir, file, initial;
 const fallback=()=>({initial:null,label:()=> 'file-unavailable',change(){},flush:async()=>{}});
 try{
  if(typeof directory!=='string'||directory.length>400||!path.isAbsolute(directory))return fallback();
  dir=path.resolve(directory);
  if(dir===path.parse(dir).root||dir.split(/[\\/]/).some(s=>['public','dist','dist-hosted','static','node_modules'].includes(s.toLowerCase())))return fallback();
  const actual=await realpath(dir);
  if(normalizePath(actual)!==normalizePath(dir))return fallback();
  const folder=await lstat(dir);
  if(!folder.isDirectory()||folder.isSymbolicLink()||(process.platform!=='win32'&&(folder.mode&0o022)!==0))return fallback();
  file=path.join(dir,fileName);
  try{
   const info=await lstat(file);
   if(!info.isFile()||info.isSymbolicLink()||info.size>maxBytes||
      (process.platform!=='win32'&&(info.mode&0o077)!==0))return fallback();
   const handle=await open(file,constants.O_RDONLY|noFollow);
   try{
    const buffer=Buffer.alloc(maxBytes+1);
    let used=0;
    while(used<buffer.length){
     const result=await handle.read(buffer,used,buffer.length-used,used);
     if(!result.bytesRead)break;
     used+=result.bytesRead;
    }
    if(used>maxBytes)return fallback();
    initial=normalize(JSON.parse(buffer.subarray(0,used).toString('utf8')));
    if(!initial)return fallback();
   }finally{await handle.close()}
  }catch(error){if(error?.code!=='ENOENT')throw error;initial=emptySnapshot()}
 }catch{return fallback()}

 let next, pending, timer, enabled=true;
 async function atomicWrite(value){
  const payload=JSON.stringify(value);
  if(Buffer.byteLength(payload)>maxBytes)throw Error('Incident storage limit');
  const staged=path.join(dir,'.'+fileName.replace(/\.json$/,'')+'-'+randomBytes(12).toString('hex')+'.tmp');
  let fileHandle;
  try{
   fileHandle=await open(staged,'wx',0o600);
   await fileHandle.writeFile(payload,'utf8');
   await fileHandle.sync();
   await fileHandle.close();fileHandle=null;
   await rename(staged,file);
   // File data is synced before replacement. Directory sync is best-effort where supported.
   if(process.platform!=='win32'){
    const parent=await open(dir,'r').catch(()=>null);
    if(parent){try{await parent.sync()}catch{}finally{await parent.close().catch(()=>{})}}
   }
  }finally{
   if(fileHandle)await fileHandle.close().catch(()=>{});
   await unlink(staged).catch(()=>{});
  }
 }
 async function drain(){
  while(next){
   const snapshot=next;next=null;
   try{await atomicWrite(snapshot());enabled=true}
   catch{enabled=false;next??=snapshot;break}
  }
 }
 function flush(){
  if(timer){clearTimeout(timer);timer=null}
  pending??=drain().finally(()=>{pending=null});
  return pending;
 }
 // Confirm this path really accepts the exact atomic update before advertising disk storage.
 try{await atomicWrite(initial)}catch{return fallback()}
 return {
  initial,
  label:()=>enabled?'file':'file-unavailable',
  change(snapshot){
   next=snapshot;
   if(!timer&&!pending){
    timer=setTimeout(()=>{timer=null;void flush()},delayMs);
    timer.unref?.();
   }
  },
  flush,
 };
}
