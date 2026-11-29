import {createHash} from 'node:crypto';
import {ISSUER} from './provider-adapters.mjs';

export const SESSION_ROLE='timeax_web_session_login';
export const SESSION_RPC='timeax_api.web_session(text,text,uuid)';
export const SESSION_SQL='SELECT timeax_api.web_session($1::text,$2::text,$3::uuid) AS session';
export const SESSION_TTL_SECONDS=12*60*60;
export const PERSISTENT_SESSION_TTL_SECONDS=90*24*60*60;
export const SESSION_RENEWAL_WINDOW_MS=30*24*60*60*1000;
export const PERSISTENT_SESSION_ROLE='timeax_device_session_login';
export const PERSISTENT_SESSION_RPC='timeax_api.device_session(text,text,uuid)';
export const PERSISTENT_SESSION_SQL='SELECT timeax_api.device_session($1::text,$2::text,$3::uuid) AS session';
const digest=id=>createHash('sha256').update(id).digest('hex');
function validToken(id){return typeof id==='string'&&/^[A-Za-z0-9_-]{43}$/.test(id)}
export function managedWebSessions(env){
 const password=env.TIMEAX_WEB_SESSION_DB, sha=env.TIMEAX_WEB_SESSION_RPC_SHA256;
 const persistentPassword=env.TIMEAX_DEVICE_SESSION_DB,persistentSha=env.TIMEAX_DEVICE_SESSION_RPC_SHA256;
 if(persistentPassword!==undefined||persistentSha!==undefined){
  if(!/^[-_A-Za-z0-9_]{43,128}$/.test(persistentPassword??'')||!/^[a-f0-9]{64}$/.test(persistentSha??'')||persistentPassword===password)throw Error('Persistent web session configuration incomplete');
  return {password:persistentPassword,sha:persistentSha,persistent:true};
 }
 if(password===undefined&&sha===undefined)return null;
 if(!/^[-_A-Za-z0-9]{43,128}$/.test(password??'')||! /^[a-f0-9]{64}$/.test(sha??''))throw Error('Managed web session configuration incomplete');
 return {password,sha};
}
export function createWebSessionStore(lane,{persistent=false}={}){
 const sql=persistent?PERSISTENT_SESSION_SQL:SESSION_SQL;
 async function query(action,id,subject=null){
  const result=await lane.query(sql,[action,id===null?null:digest(id),subject]);
  if(result.rows?.length!==1||!Object.hasOwn(result.rows[0],'session'))throw Error('Web session result invalid');
  return result.rows[0].session;
 }
 const load=async(action,id)=>{if(!validToken(id))return null;
   const s=await query(action,id);
   if(s===null)return null;
   const expiresAt=Date.parse(s.expiresAt);
   if(!Number.isFinite(expiresAt)||typeof s.email!=='string'||typeof s.subject!=='string')throw Error('Web session response invalid');
   return {issuer:ISSUER,subject:s.subject,email:s.email,expiresAt,emailConfirmed:true,isAnonymous:false,flow:'login'};
 };
 return {
  get:id=>load('read',id),
  ...(persistent?{maxAge:PERSISTENT_SESSION_TTL_SECONDS,renew:id=>load('renew',id),
   async revokeSubject(subject){if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(subject??'')||await query('revoke-subject',null,subject)!==true)throw Error('Web sessions not revoked')},
  }:{}),
  async put(id,identity){if(!validToken(id)||identity.issuer!==ISSUER||await query('issue',id,identity.subject)!==true)throw Error('Web session was not issued')},
  async delete(id){if(validToken(id))await query('revoke',id)},
 };
}
