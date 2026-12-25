import {createHmac,randomBytes,randomUUID} from 'node:crypto';

// Controls memory and personal-data lifetime. This is diagnostic, not an audit log.
export const OPEN_INCIDENT_TTL_MS=30*24*60*60*1000;
export const RESOLVED_INCIDENT_TTL_MS=30*24*60*60*1000;
export const INCIDENT_TTL_MS=OPEN_INCIDENT_TTL_MS;
export const INCIDENT_LIMIT=500;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const fixed=new Map([
 ['/v1/session/timeax-email','auth.session'],
 ['/api/agency-registration','registration.agency'],
 ['/api/timeax/agency/setup','registration.setup'],['/api/timeax/factory/setup','registration.factory-setup'],
 ['/hooks/before-user-created','auth.signup-hook'],
 ['/api/web-push','notifications.push'],
 ['/api/timeax/account-admin','admin.request'],
 ...['start','verify','password','logout','worker-session','worker-password','password-reset/start','password-reset/verify','password-reset/complete','password-reset/cancel']
  .map(a=>['/api/timeax/auth/public/'+a,'auth.'+a.replace('/','.')]),
]);
const actions=(words)=>new Set(words.split(' '));
const scoped=new Map([
 ['timecards',actions('context create archive backdated-list backdated-read earlier-list earlier-approve earlier-reject earlier-edit earlier-accept earlier-dispute read history')],
 ['factory-timecards',actions('context create correct worker-cancel staff-cancel worker-request-review review-request-confirm review-request-correct review-request-reject presence-create presence-observe presence-select-nfc presence-select-foreman set-mode propose-placement approve-placement revoke-placement review confirm dispute send history read')],
 ['payslips',actions('context settings group group-member rate create assign save issue read')],
 ['member-names',actions('context set')],
 ['team',actions('context badge home worker-absence-page read message absence set-absence-routing schedule update-plan cancel save-template delete-template invite-accountant revoke-accountant')],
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
const definitions=new Set([...fixed.values(),'workspace.open','agency-profile.worksite.context','agency-profile.worksite.settings',
 ...[...scoped,...direct].flatMap(([area,verbs])=>[...verbs].map(v=>area+'.'+v))]);
const reads=new Set(['timecards.context','timecards.read','timecards.history','factory-timecards.context','factory-timecards.read',
 'payslips.context','payslips.read','team.context','team.badge','team.home','team.worker-absence-page','inbox.context','pay-estimates.context','pay-notices.context','pay-notices.read',
 'agency-profile.context','agency-profile.worksite.context','workspace.open']);
const methods=new Set(['GET','POST','HEAD']);
const reasons=new Set(['exception','unavailable','timeout','server-error']);
const states=new Set(['open','resolved']);
const resolutions=new Set(['owner','confirmed-read']);
const posInt=(x,max=Number.MAX_SAFE_INTEGER)=>Number.isInteger(x)&&x>0&&x<=max;
const timestamp=x=>Number.isSafeInteger(x)&&x>=0&&x<=8.64e15;
const validStatus=x=>Number.isInteger(x)&&x>=500&&x<=599;
const iso=t=>new Date(t).toISOString();
const validScope=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function parseEntry(e){
 if(!e||!UUID.test(e.id??'')||!definitions.has(e.operation)||!methods.has(e.method)||!validStatus(e.status)||!reasons.has(e.reason)||
    !(e.accountId===null||UUID.test(e.accountId??''))||!validScope(e.scope)||!timestamp(e.firstAt)||!timestamp(e.lastAt)||e.lastAt<e.firstAt||
    !posInt(e.count,999_999)||!posInt(e.revision)||!states.has(e.state)||
    !(e.resolvedAt===null&&e.resolution===null||timestamp(e.resolvedAt)&&resolutions.has(e.resolution))||
    e.state==='resolved'&&(!timestamp(e.resolvedAt)||e.resolvedAt<e.lastAt)||!(e.reopenedAt===null||timestamp(e.reopenedAt)))return null;
 const {id,operation,method,status,reason,accountId,scope,firstAt,lastAt,count,revision,state,resolvedAt,resolution,reopenedAt}=e;
 return {id,operation,method,status,reason,accountId,scope,firstAt,lastAt,count,revision,state,resolvedAt,resolution,reopenedAt,failureOrder:0};
}
export function normalizeJournalSnapshot(raw){
 if(!raw||raw.version!==2||!Array.isArray(raw.entries)||raw.entries.length>INCIDENT_LIMIT||
    !Number.isSafeInteger(raw.discarded)||raw.discarded<0)return null;
 const entries=raw.entries.map(parseEntry);
 if(entries.includes(null)||new Set(entries.map(e=>e.id)).size!==entries.length)return null;
 return {version:2,discarded:raw.discarded,entries};
}
export function createOperationalErrorJournal({now=Date.now,scopeKey=randomBytes(32),storage=null}={}){
 const previous=normalizeJournalSnapshot(storage?.initial);
 const entries=previous?.entries??[];
 let discarded=previous?.discarded??0, order=0;
 const actors=new WeakMap(),started=new WeakMap(),skip=new WeakSet();
 function serialise(){
  return {version:2,discarded,entries:entries.map(({failureOrder,...row})=>row)};
 }
 function dirty(){storage?.change(serialise);}
 function prune(at) {
  let changed=false;
  for(let i=entries.length-1;i>=0;i--){
   const r=entries[i];
   const expired=r.state==='open'?Math.max(r.lastAt,r.reopenedAt??0)<=at-OPEN_INCIDENT_TTL_MS:r.resolvedAt<=at-RESOLVED_INCIDENT_TTL_MS;
   if(expired){entries.splice(i,1);changed=true;}
  }
  if(changed)dirty();
 }
 function classify(request){
  if(request.signal.aborted||skip.has(request)||!methods.has(request.method))return null;
  const url=new URL(request.url);
  if(url.search||url.hash)return null;
  const operation=operationFor(url.pathname);
  return operation?{operation,exactPath:url.pathname}:null;
 }
 function scopeOf(request,exactPath,accountId){
  // Bind sensitive route components without storing or returning the path itself.
  return createHmac('sha256',scopeKey).update(JSON.stringify(['timeax-incidents:scope:v2',request.method,exactPath,accountId])).digest('hex');
 }
 function shedOne(){
  // Preserve open incidents over resolved ones. If all are open, evict the stalest.
  const resolved=entries.filter(row=>row.state==='resolved');
  const pool=resolved.length?resolved:entries;
  const activity=r=>r.state==='resolved'?r.resolvedAt:Math.max(r.lastAt,r.reopenedAt??0);
  const oldest=pool.reduce((a,b)=>activity(a)<=activity(b)?a:b);
  entries.splice(entries.indexOf(oldest),1);
  discarded=Math.min(discarded+1,Number.MAX_SAFE_INTEGER);
 }
 return Object.freeze({
  begin(request){if(request.method==='GET')started.set(request,++order);},
  actor(request,verifiedAccountId){if(typeof verifiedAccountId==='string'&&UUID.test(verifiedAccountId))actors.set(request,verifiedAccountId);},
  suppress(request){skip.add(request);},
  capture(request,status,exception=false){
   if(!validStatus(status))return null;
   const route=classify(request);
   if(!route)return null;
   const accountId=actors.get(request)??null;
   const scope=scopeOf(request,route.exactPath,accountId);
   const at=now();
   prune(at);
   const reason=exception?'exception':status===503?'unavailable':status===504?'timeout':'server-error';
   const existing=entries.find(e=>e.scope===scope&&e.status===status&&e.reason===reason);
   if(existing){
    existing.count=Math.min(existing.count+1,999_999);
    existing.revision++;
    existing.lastAt=Math.max(at,existing.lastAt,existing.resolvedAt??0);
    existing.failureOrder=++order;
    // Keep the most recent prior resolution visible if this incident recurs.
    if(existing.state==='resolved')existing.reopenedAt=at;
    existing.state='open';
    dirty();
    return existing.id;
   }
   if(entries.length>=INCIDENT_LIMIT) shedOne();
   const id=randomUUID();
   entries.push({id,scope,operation:route.operation,method:request.method,status,reason,accountId,firstAt:at,lastAt:at,count:1,revision:1,
    state:'open',resolvedAt:null,resolution:null,reopenedAt:null,failureOrder:++order});
   dirty();
   return id;
  },
  observeSuccess(request,response){
   const begun=started.get(request);
   if(!begun||response.status!==200||!/^application\/json(?:;|$)/i.test(response.headers.get('content-type')??''))return;
   const accountId=actors.get(request);
   if(!accountId)return;
   const route=classify(request);
   if(!route||!reads.has(route.operation))return;
   const at=now();
   prune(at);
   const scope=scopeOf(request,route.exactPath,accountId);
   let changed=false;
   for(const e of entries){
    if(e.state!=='open'||e.scope!==scope||e.accountId!==accountId||e.failureOrder>=begun)continue;
    e.state='resolved';e.resolution='confirmed-read';e.resolvedAt=Math.max(at,e.lastAt);e.revision++;changed=true;
   }
   if(changed)dirty();
  },
  changeState(id,revision,state){
   if(!UUID.test(id??'')||!posInt(revision)||!states.has(state))return 'invalid';
   const at=now();
   prune(at);
   const row=entries.find(e=>e.id===id);
   if(!row)return 'missing';
   if(row.revision!==revision||row.state===state)return 'changed';
   row.state=state;
   row.revision++;
   if(state==='resolved'){
    row.resolution='owner';row.resolvedAt=Math.max(at,row.lastAt);
   }else{
    // Do not immediately close an explicit reopen using a request already in flight.
    row.reopenedAt=at;row.failureOrder=++order;
   }
   dirty();
   return 'ok';
  },
  list(){
   prune(now());
   const newest=e=>e.state==='resolved'?e.resolvedAt:Math.max(e.lastAt,e.reopenedAt??0);
   const open=entries.filter(r=>r.state==='open').length;
   return {storage:storage?.label()??'process',openRetentionDays:30,resolvedRetentionDays:30,maxRows:INCIDENT_LIMIT,
    discarded,open,resolved:entries.length-open,
    incidents:[...entries].reverse().sort((a,b)=>newest(b)-newest(a)||b.failureOrder-a.failureOrder).map(({scope,failureOrder,...e})=>({...e,
     firstAt:iso(e.firstAt),lastAt:iso(e.lastAt),resolvedAt:e.resolvedAt===null?null:iso(e.resolvedAt),reopenedAt:e.reopenedAt===null?null:iso(e.reopenedAt)}))};
  },
  maintenance(){prune(now());},
  flush:()=>storage?.flush()??Promise.resolve(),
 });
}
