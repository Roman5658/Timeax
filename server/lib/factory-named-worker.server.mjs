const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const text=(v,max=120)=>typeof v==='string'&&v.trim().length>0&&[...v].length<=max&&!/[\p{Cc}\p{Cf}]/u.test(v);
const person=(v,max)=>text(v,max)&&!v.includes('@');
const email=v=>typeof v==='string'&&v.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
const cursor=v=>exact(v,['createdAt','id'])&&uuid(v.id)&&stamp(v.createdAt);
export const namedFactoryActions=['invite-named-worker','list-named-worker-invites','self-named-worker-invites','claim-named-worker','revoke-named-worker-invite'];
export const namedFactoryAction=a=>namedFactoryActions.includes(a);
export function namedFactoryInput(action,v){
 if(action==='self-named-worker-invites')return exact(v,[])?{}:undefined;
 if(action==='claim-named-worker')return exact(v,['invitationId','confirmed'])&&uuid(v.invitationId)&&v.confirmed===true?v:undefined;
 if(!uuid(v?.organizationId))return;
 if(action==='revoke-named-worker-invite')return exact(v,['organizationId','invitationId'])&&uuid(v.invitationId)?v:undefined;
 if(action==='list-named-worker-invites')return exact(v,['organizationId'])||exact(v,['organizationId','before'])&&cursor(v.before)?v:undefined;
 if(action!=='invite-named-worker'||!exact(v,['organizationId','worksiteId','startsAt','firstName','lastName','email'])||
  !uuid(v.worksiteId)||!stamp(v.startsAt)||typeof v.firstName!=='string'||typeof v.lastName!=='string'||typeof v.email!=='string')return;
 const firstName=v.firstName.trim(),lastName=v.lastName.trim(),recipient=v.email.trim().toLowerCase();
 if(!person(firstName,59)||!person(lastName,60)||!email(recipient))return;
 return {...v,firstName,lastName,email:recipient};
}
const row=r=>uuid(r?.id)&&uuid(r.organizationId)&&uuid(r.worksiteId)&&text(r.worksiteName,250)&&person(r.firstName,59)&&person(r.lastName,60)&&stamp(r.startsAt)&&stamp(r.expiresAt);
export function namedFactoryResult(action,v,inValue){
 if(action==='claim-named-worker')return exact(v,['organizationId','membershipId','worksiteId'])&&uuid(v.organizationId)&&uuid(v.membershipId)&&uuid(v.worksiteId);
 if(action==='self-named-worker-invites')return exact(v,['items'])&&Array.isArray(v.items)&&v.items.length<=30&&v.items.every(x=>
  exact(x,['id','organizationId','organizationName','worksiteId','worksiteName','startsAt','expiresAt','firstName','lastName'])&&row(x)&&text(x.organizationName,250))&&
  new Set(v.items.map(x=>x.id)).size===v.items.length;
 if(v?.organizationId!==inValue.organizationId)return false;
 if(action==='invite-named-worker')return exact(v,['id','organizationId','worksiteId','expiresAt','state'])&&uuid(v.id)&&v.worksiteId===inValue.worksiteId&&stamp(v.expiresAt)&&v.state==='pending';
 if(action==='revoke-named-worker-invite')return exact(v,['organizationId','id','state'])&&v.id===inValue.invitationId&&v.state==='revoked';
 return exact(v,['organizationId','items','next'])&&Array.isArray(v.items)&&v.items.length<=10&&v.items.every(x=>
  exact(x,['id','organizationId','worksiteId','worksiteName','firstName','lastName','emailMasked','startsAt','createdAt','expiresAt','state'])&&row(x)&&
  x.organizationId===inValue.organizationId&&stamp(x.createdAt)&&/^[^@\s]\*{3}@[a-z0-9.-]+$/.test(x.emailMasked)&&x.state==='pending')&&
  new Set(v.items.map(x=>x.id)).size===v.items.length&&
  (v.next===null||v.items.length===10&&cursor(v.next)&&v.next.id===v.items.at(-1).id&&v.next.createdAt===v.items.at(-1).createdAt);
}
