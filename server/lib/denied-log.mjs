// One diagnostic line for every 403 these scoped routes can produce, so a
// denial is never silent in Render Logs. Only fixed vocabularies are logged:
// lane, action, actor role, organization kind, error code and a slug reason.
// Never workspace or membership ids, emails, subjects or request data.
// Identical denials are throttled so a polling client or a scanner cannot
// flood the log; the first occurrence always logs.
const roles=new Set(['worker','agency_admin','factory_admin','team_leader','accountant']);
const kinds=new Set(['agency','factory']);
const slug=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(v)?v:'unknown';
const code=v=>typeof v==='string'&&/^[A-Za-z0-9]{1,12}$/.test(v)?v:undefined;
const seen=new Map();
export function logDenied({lane,action,role,kind,reason,code:errorCode,message}={},now=Date.now()){
 const entry={lane:slug(lane),action:slug(action),role:roles.has(role)?role:'unknown',
  ...(kinds.has(kind)?{kind}:{}),reason:slug(reason),
  ...(code(errorCode)?{code:code(errorCode)}:{}),
  ...(typeof message==='string'&&message?{message:message.slice(0,80)}:{})};
 const key=JSON.stringify(entry),last=seen.get(key);
 if(last!==undefined&&now-last<15_000)return false;
 if(seen.size>256)seen.clear();
 seen.set(key,now);
 console.warn('[timeax-denied]',JSON.stringify(entry));
 return true;
}
export function resetDeniedLogThrottle(){seen.clear()}
