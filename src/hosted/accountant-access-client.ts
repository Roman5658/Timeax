import {useEffect,useState} from 'react';
export type Card={id:string;memberId:string;name:string;revoked:boolean};
export const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
export class AccountantAccessDenied extends Error{}
export class AccountantLinkExpired extends AccountantAccessDenied{}
export async function accountantRequest<T>(base:string,action:string,body?:object,signal?:AbortSignal):Promise<T>{
 const r=await fetch(base+'/'+action,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
 signal:signal??AbortSignal.timeout(12000),headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 if(r.status===401||r.status===403){
  const body=await r.json().catch(()=>null) as {error?:string}|null;
  throw body?.error==='link-expired'?new AccountantLinkExpired():new AccountantAccessDenied();
 }
 if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');
 return r.json();
}
export const agencyRoot=(org:string)=>'/api/company-accountants/'+org, accountRoot='/api/accountant-link';
export function useAccountants(org:string,enabled=true){
 const [state,S]=useState<{org:string;rows:Card[]}>();
 const [failed,F]=useState(false),[version,V]=useState(0);
 useEffect(()=>{
  if(!enabled)return;
  const abort=new AbortController();F(false);
  void accountantRequest<{organizationId:string;links:Card[]}>(agencyRoot(org),'list',undefined,AbortSignal.any([abort.signal,AbortSignal.timeout(12000)]))
   .then(v=>{if(v.organizationId!==org||!Array.isArray(v.links)||v.links.some(l=>!id(l.id)||!id(l.memberId)||typeof l.name!=='string'||typeof l.revoked!=='boolean'))throw Error();
    if(!abort.signal.aborted)S({org,rows:v.links})})
   .catch(()=>{if(!abort.signal.aborted)F(true)});
  return()=>abort.abort();
 },[org,enabled,version]);
 return {rows:enabled&&state?.org===org?state.rows:undefined,failed,refresh:()=>V(n=>n+1)};
}
