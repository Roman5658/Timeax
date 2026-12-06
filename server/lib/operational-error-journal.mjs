import {randomUUID} from 'node:crypto';

// Controls memory and personal-data lifetime. This is diagnostic, not an audit log.
export const INCIDENT_TTL_MS=24*60*60*1000;
export const INCIDENT_LIMIT=200;
const WINDOW_MS=60_000;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const fixed=new Map([
 ['/v1/session/timeax-email','auth.session'],
 ['/api/agency-registration','registration.agency'],
 ['/api/timeax/agency/setup','registration.setup'],
 ['/hooks/before-user-created','auth.signup-hook'],
 ['/api/web-push','notifications.push'],
 ['/api/timeax/account-admin','admin.request'],
 ...['start','verify','password','logout','worker-session','worker-password','password-reset/start','password-reset/verify','password-reset/complete','password-reset/cancel']
  .map(a=>['/api/timeax/auth/public/'+a,'auth.'+a.replace('/','.')]),
]);
const actions=(words)=>new Set(words.split(' '));
const scoped=new Map([
 ['timecards',actions('context create archive backdated-list backdated-read earlier-list earlier-approve earlier-reject earlier-edit earlier-accept earlier-dispute read history')],
 ['factory-timecards',actions('context create correct set-mode propose-placement approve-placement revoke-placement review confirm dispute send history read')],
 ['payslips',actions('context settings group group-member rate create assign save issue read')],
 ['member-names',actions('context set')],
 ['team',actions('context read message absence schedule update-plan cancel save-template delete-template invite-accountant revoke-accountant')],
 ['pay-notices',actions('context read state')],
 ['pay-estimates',actions('context set')],
 ['inbox',actions('context set')],
 ['agency-profile',actions('context settings')],
]);
const direct=new Map([
 ['worker-enrollment',actions('agency context lookup request claim application-details email-invitations accept-email-invitation terms invite approve provision directory cards send-invitation joins')],
 ['personal-account',actions('context export agency-context end-membership')],
 ['factory-registration',actions('context submit review invite-worker claim-worker revoke-worker invite-factory claim-agency-invitation revoke-agency-invitation lookup-factory prepare-factory preview-factory-invitation submit-invited-factory')],
 ['factory-setup',actions('context create-site rename-site assign-internal transfer-internal revoke-assignment factory-roster factory-schedule factory-unit-save factory-unit-archive accept-invitation decline-invitation disconnect')],
 ['nfc',actions('prepare proof record')],
]);
function operationFor(path) {
 if(fixed.has(path))return fixed.get(path);
 const [,api,area,...parts]=path.split('/');
 if(api!=='api'||!area||!parts.length||parts.length>4)return null;
 if(area==='workspace-access'&&parts.length===1&&UUID.test(parts[0]))return 'workspace.open';
 if(area==='nfc'&&parts.length===2&&parts[0]==='shift'&&direct.get('nfc').has(parts[1]))return 'nfc.'+parts[1];
 if(direct.has(area)&&area!=='nfc'){
  if(area==='worker-enrollment'&&parts[0]==='agency'&&UUID.test(parts[1]??'')){
   if(parts.length===2)return 'worker-enrollment.agency';
   if(parts.length===3&&direct.get(area).has(parts[2]))return area+'.'+parts[2];
  }
  if(parts.length===1&&direct.get(area).has(parts[0]))return area+'.'+parts[0];
 }
 if(scoped.has(area)&&UUID.test(parts[0])){
  if(parts.length===2&&scoped.get(area).has(parts[1]))return area+'.'+parts[1];
  if(parts.length===3&&UUID.test(parts[2])&&['read','history'].includes(parts[1])&&scoped.get(area).has(parts[1]))return area+'.'+parts[1];
  if(area==='agency-profile'&&parts.length===4&&parts[1]==='worksite'&&UUID.test(parts[2])&&scoped.get(area).has(parts[3]))return area+'.worksite.'+parts[3];
 }
 return null;
}
export function createOperationalErrorJournal({now=Date.now}={}){
 const entries=[];
 // Request objects are implicit-scoped. We never re-read the session/store on an error path.
 const trustedActors=new WeakMap(),skip=new WeakSet();
 function prune(at) {
  while(entries.length&&entries[0].lastAt<=at-INCIDENT_TTL_MS)entries.shift();
 }
 return Object.freeze({
  actor(request,verifiedAccountId){ if(UUID.test(verifiedAccountId??'')) trustedActors.set(request,verifiedAccountId); },
  suppress(request){skip.add(request);},
  capture(request,status,exception=false){
   if(request.signal.aborted||skip.has(request)||!Number.isInteger(status)||status<500||status>599)return null;
   const url=new URL(request.url);
   if(url.search||url.hash)return null;
   const operation=operationFor(url.pathname);
   const method=request.method;
   if(!operation||!['GET','POST','HEAD'].includes(method))return null;
   const accountId=trustedActors.get(request)??null;
   const at=now();
   prune(at);
   // Collapse retry storms without blending unrelated accounts or operations.
   const reason=exception?'exception':status===503?'unavailable':status===504?'timeout':'server-error';
   const index=entries.findIndex(e=>e.lastAt>at-WINDOW_MS&&e.operation===operation&&e.method===method&&e.status===status&&e.reason===reason&&e.accountId===accountId);
   if(index!==-1){
    const row=entries.splice(index,1)[0];
    row.count=Math.min(row.count+1,999_999);row.lastAt=at;entries.push(row);
    return row.id;
   }
   const id=randomUUID();
   if(entries.length>=INCIDENT_LIMIT)entries.shift();
   entries.push({id,operation,method,status,reason,accountId,firstAt:at,lastAt:at,count:1});
   return id;
  },
  list(){
   prune(now());
   return {storage:'process',retentionHours:24,maxRows:INCIDENT_LIMIT,incidents:[...entries].reverse().map(e=>({...e,
    firstAt:new Date(e.firstAt).toISOString(),lastAt:new Date(e.lastAt).toISOString()}))};
  },
 });
}
