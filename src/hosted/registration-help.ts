// Pure helpers for registration/login flows: pasted codes, pending
// invitations and form drafts. Drafts never hold passwords or email codes.
export type KeyValueStorage={getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void};

export const WORKER_INVITE_KEY='timeax-pending-worker-invite-v1';
export const ACCOUNTANT_INVITE_KEY='timeax-pending-accountant-invite-v1';
export const RESEND_COOLDOWN_SECONDS=60;

const inviteCode=/^[a-f0-9]{64}$/i;
const invitePaths=new Set(['/register/worker','/worker/join','/worker/register']);

/** A code pasted as "123 456" or "123-456" is the same code. */
export function normalizeEmailCode(raw:string):string{
 return raw.replace(/[\s-]/g,'');
}

/** Accepts a bare 64-hex invitation code or a full Timeax invitation link. */
export function parseWorkerInvitation(raw:string):string{
 const source=raw.replace(/\s+/g,'');
 if(inviteCode.test(source))return source.toLowerCase();
 try{
  const url=new URL(source);
  if(!['https://timeax.pl','https://www.timeax.pl'].includes(url.origin)||url.username||url.password||!invitePaths.has(url.pathname))return '';
  const code=new URLSearchParams(url.hash.slice(1)).get('invite')??url.searchParams.get('invite')??url.searchParams.get('invitation');
  return code&&inviteCode.test(code)?code.toLowerCase():'';
 }catch{return ''}
}

export function normalizeInviteCode(raw:string):string{
 const code=raw.replace(/\s+/g,'');
 return inviteCode.test(code)?code.toLowerCase():'';
}

export function savePendingInvite(storage:KeyValueStorage|undefined,key:string,code:string):void{
 if(!storage||!inviteCode.test(code))return;
 try{storage.setItem(key,code.toLowerCase())}catch{/* storage may be disabled */}
}
export function readPendingInvite(storage:KeyValueStorage|undefined,key:string):string{
 if(!storage)return '';
 try{
  const code=storage.getItem(key)??'';
  if(inviteCode.test(code))return code.toLowerCase();
  if(code)storage.removeItem(key);
 }catch{/* storage may be disabled */}
 return '';
}
export function clearPendingInvite(storage:KeyValueStorage|undefined,key:string):void{
 try{storage?.removeItem(key)}catch{/* storage may be disabled */}
}

const secretField=/password|code|token|secret|invite/i;
/** Saves only the named plain fields; secret-looking fields are always dropped. */
export function saveRegistrationDraft(storage:KeyValueStorage|undefined,key:string,fields:Record<string,string>):void{
 if(!storage)return;
 const clean:Record<string,string>={};
 for(const [name,value] of Object.entries(fields)){
  if(secretField.test(name)||typeof value!=='string')continue;
  if(value)clean[name]=value.slice(0,254);
 }
 try{
  if(Object.keys(clean).length)storage.setItem(key,JSON.stringify(clean));
  else storage.removeItem(key);
 }catch{/* storage may be disabled */}
}
export function readRegistrationDraft(storage:KeyValueStorage|undefined,key:string):Record<string,string>{
 if(!storage)return {};
 try{
  const parsed:unknown=JSON.parse(storage.getItem(key)??'{}');
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return {};
  const clean:Record<string,string>={};
  for(const [name,value] of Object.entries(parsed as Record<string,unknown>)){
   if(!secretField.test(name)&&typeof value==='string')clean[name]=value.slice(0,254);
  }
  return clean;
 }catch{return {}}
}
export function clearRegistrationDraft(storage:KeyValueStorage|undefined,key:string):void{
 try{storage?.removeItem(key)}catch{/* storage may be disabled */}
}

export function browserStorage(kind:'local'|'session'):KeyValueStorage|undefined{
 try{return kind==='local'?window.localStorage:window.sessionStorage}catch{return undefined}
}
