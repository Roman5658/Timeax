import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assembleAgencyOperations,managedAgencyOperations} from '../lib/agency-operations.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
const organization='12345678-1234-4123-8123-123456789012',membership='22345678-1234-4123-8123-123456789012',foreign='32345678-1234-4123-8123-123456789012';
const origin='https://timeax.pl';
const signatures={profile:'agency_profile(text,text,uuid,text)',timecards:'timecards(text,text,text,jsonb)',team:'team_workflow(text,text,text,jsonb,jsonb)',account:'account_lifecycle(text,text,text,jsonb)'};
const credentials=Object.fromEntries(Object.entries(signatures).map(([key,name],i)=>[key,{password:String(i).repeat(43),hashes:{['timeax_api.'+name]:'a'.repeat(64)},...(key==='team'?{inviteKey:'b'.repeat(43)}:{})}]));
function fixture({role='agency_admin',active=true,failed='',transient=''}={}){
 const writes=[];
 const config={origin,selfService:true,workspaceReadPassword:'x'.repeat(43),agencyOperations:credentials};
 const lane=({role:dbRole})=>{
  return {async preflight(){if(dbRole===failed)throw Error('Unavailable');if(dbRole===transient)throw Object.assign(Error('Database slots briefly full'),{code:'53300'})},async query(_sql,args){
   if(dbRole==='timeax_workspace_read_login')return {rows:args[2]===organization?[{membership_id:membership,organization_id:organization,organization_kind:'agency',role,worksites:[]}]:[]};
   writes.push({dbRole,args});
   if(dbRole==='timeax_agency_profile_login'){
    const command=JSON.parse(args[3]);
    return {rows:[{value:command?.worksiteId?{organizationId:organization,worksiteId:command.worksiteId,connected:true,
     name:command.name??'',address:command.address??'',description:command.description??'',plannedTimeMode:command.plannedTimeMode??null}:
     {organizationId:organization,name:command?.name??'Fixture Agency',nip:null,nipVerified:false,address:command?.address??'',contactEmail:command?.contactEmail??''}}]};
   }
   return {rows:[{value:{organizationId:organization}}]};
  }};
 };
 const session={state:'verified',issuer:ISSUER,subject:'fixture',email:'fixture@example.test',emailConfirmed:true,isAnonymous:false,expiresAt:5,isActive:async()=>active};
 return {writes,module:assembleAgencyOperations(config,lane,{now:()=>1}).then(bind=>bind(async r=>r.headers.has('cookie')?session:{state:'anonymous'}))};
}
function request(path,body,authenticated=true){
 return new Request(origin+path,{method:body?'POST':'GET',headers:{origin,...(authenticated?{cookie:'identity=fixture'}:{}),...(body?{'content-type':'application/json'}:{})},body:body&&JSON.stringify(body)});
}
test('only the enabled agency-owned contexts and settings are mounted',async()=>{
 const {writes,module}=fixture(),ops=await module;
 assert.deepEqual(new Set(ops.enabled),new Set(['timecards','account','team','profile']));
 const own='/api/agency-profile/'+organization+'/settings',other='/api/agency-profile/'+foreign+'/settings';
 assert.equal((await ops.find('/api/timecards/'+organization+'/create')(request('/api/timecards/'+organization+'/create',{},false))).status,401);
 assert.equal(ops.find('/api/team/accept-accountant'),undefined);
 assert.equal(ops.find('/api/personal-account/delete'),undefined);
 assert.equal((await ops.find(own)(request(own,{name:'Renamed Agency'},false))).status,401);
 assert.equal((await ops.find(other)(request(other,{name:'Renamed Agency'}))).status,401);
 assert.equal((await ops.find(own)(request(own,{name:'x'}))).status,400);
 assert.equal(writes.length,0);
 const r=await ops.find(own)(request(own,{name:'Renamed Agency'}));
 assert.equal(r.status,200);
 assert.equal((await r.json()).name,'Renamed Agency');
 assert.equal(writes.length,1);
 assert.equal(writes[0].args[2],organization);
});
test('a temporary profile-lane startup failure keeps company settings mounted',async()=>{
 const {module}=fixture({transient:'timeax_agency_profile_login'}),ops=await module;
 assert.equal(ops.enabled.includes('profile'),true);
 const own='/api/agency-profile/'+organization+'/settings';
 const r=await ops.find(own)(request(own,{name:'Recovered Agency'}));
 assert.equal(r.status,200);
 assert.equal((await r.json()).name,'Recovered Agency');
});
test('unknown role and runtime lane failure cannot enable a section',async()=>{
 const {writes,module}=fixture({role:'worker',failed:'timeax_timecards_login'}),ops=await module;
 assert.equal(ops.enabled.includes('timecards'),false);
 const own='/api/agency-profile/'+organization+'/settings';
 assert.equal((await ops.find(own)(request(own,{name:'Renamed Agency'}))).status,401);
 assert.deepEqual(writes,[]);
});
test('agency scheduling uses the scoped Team lane; worker-only writes stay denied',async()=>{
 const {writes,module}=fixture(),ops=await module;
 const root='/api/team/'+organization+'/';
 const draft={localDate:'2030-12-04',startTime:'22:00',endTime:'06:00'};
 const action={operationId:membership,siteId:foreign,recipients:[membership],payload:draft};
 const respond=(verb,body,org=organization)=>{const p='/api/team/'+org+'/'+verb;return ops.find(p)(request(p,body))};
 assert.equal((await respond('schedule',{},organization)).status,400);
 assert.equal((await respond('schedule',action,foreign)).status,401);
 assert.equal((await respond('schedule',action)).status,200);
 assert.equal((await respond('update-plan',{operationId:membership,id:foreign,revision:1,payload:draft})).status,200);
 assert.equal((await respond('cancel',{operationId:membership,id:foreign,revision:2})).status,200);
 assert.deepEqual(JSON.parse(writes[0].args[3]).payload,{...JSON.parse(writes[0].args[3]).payload,...draft,timeZone:'Europe/Warsaw'});
 for(const action of ['absence','save-template','delete-template'])
  assert.equal((await ops.find(root+action)(request(root+action,{}))).status,401);
 assert.equal((await ops.find(root+'context')(request(root+'context'))).status,200);
 assert.deepEqual(writes.map(({dbRole,args})=>[dbRole,args[2]]),['schedule','update-plan','cancel','context'].map(action=>['timeax_team_login',action]));
 for(const action of ['read','message','invite-accountant','revoke-accountant'])assert.equal(typeof ops.find(root+action),'function');
});
test('managed Team pin can be refreshed independently without touching other credentials',()=>{
 const env={TIMEAX_AGENCY_OPERATIONS:JSON.stringify(credentials)};
 const signature='timeax_api.team_workflow(text,text,text,jsonb,jsonb)';
 assert.deepEqual(managedAgencyOperations({...env,TIMEAX_AGENCY_TEAM_RPC_SHA256:'bad'}),credentials);
 const updated=managedAgencyOperations({...env,TIMEAX_AGENCY_TEAM_RPC_SHA256:'c'.repeat(64)});
 assert.equal(updated.team.hashes[signature],'c'.repeat(64));
 assert.deepEqual(updated.timecards,credentials.timecards);
 assert.equal(updated.team.password,credentials.team.password);
 assert.equal(updated.team.inviteKey,credentials.team.inviteKey);
 assert.equal(managedAgencyOperations({TIMEAX_AGENCY_TEAM_RPC_SHA256:'c'.repeat(64)}),null);
});

test('agency settings keep sign-in email distinct and only expose bounded worksite preferences',async()=>{
 const {writes,module}=fixture(),ops=await module;
 const root='/api/agency-profile/'+organization;
 const profile=root+'/settings',worksite=root+'/worksite/'+foreign+'/settings';
 const details={name:'  Team entrance  ',address:'Warehouse A',description:'Shift meeting point'};
 const orgDetails={name:'Agency',address:'Main office',contactEmail:'contact@example.test'};
 assert.equal((await ops.find(profile)(request(profile,{...orgDetails,email:'login-change@example.test'}))).status,400);
 assert.equal((await ops.find(profile)(request(profile,{...orgDetails,address:''}))).status,400);
 assert.equal((await ops.find(profile)(request(profile,{...orgDetails,address:'   '}))).status,400);
 assert.equal((await ops.find(profile)(request(profile,{...orgDetails,contactEmail:'not-email'}))).status,400);
 assert.equal((await ops.find(worksite)(request(worksite,{...details,description:'A'.repeat(1501)}))).status,400);
 assert.equal(writes.length,0);
 const saved=await (await ops.find(profile)(request(profile,orgDetails))).json();
 assert.equal(saved.email,'fixture@example.test');
 assert.equal(saved.contactEmail,'contact@example.test');
 assert.equal((await ops.find(profile)(request(profile,{name:'Agency'}))).status,200);
 assert.equal((await ops.find(worksite)(request(worksite,details))).status,200);
 assert.deepEqual(JSON.parse(writes.at(-1).args[3]),{action:'save-site',worksiteId:foreign,...details,name:'Team entrance'});
 assert.equal(writes.at(-1).args[2],organization);
});

test('profile fingerprint can be repinned without replacing existing credentials',()=>{
 const env={TIMEAX_AGENCY_OPERATIONS:JSON.stringify(credentials),TIMEAX_AGENCY_PROFILE_RPC_SHA256:'d'.repeat(64)};
 const result=managedAgencyOperations(env);
 assert.equal(result.profile.password,credentials.profile.password);
 assert.equal(result.profile.hashes['timeax_api.agency_profile(text,text,uuid,text)'],'d'.repeat(64));
 assert.deepEqual(result.team,credentials.team);
});

test('time entry settings only accept the four planned modes and do not accept active policy writes',async()=>{
 const {writes,module}=fixture(),ops=await module;
 const path='/api/agency-profile/'+organization+'/worksite/'+foreign+'/settings';
 for(const mode of ['nfc_terminal','nfc_stationary','leader','manual',null]){
  const r=await ops.find(path)(request(path,{plannedTimeMode:mode}));
  assert.equal(r.status,200);
  assert.equal((await r.json()).plannedTimeMode,mode);
  assert.deepEqual(JSON.parse(writes.at(-1).args[3]),{action:'save-site-time-plan',worksiteId:foreign,plannedTimeMode:mode});
 }
 assert.equal((await ops.find(path)(request(path,{plannedTimeMode:'invalid'}))).status,400);
 assert.equal((await ops.find(path)(request(path,{plannedTimeMode:'manual',activeTimeMode:'manual'}))).status,400);
 assert.equal((await ops.find(path)(request(path,{plannedTimeMode:'manual'},false))).status,401);
 assert.equal(writes.length,5);
});

test('a transient names-lane preflight timeout is retried and only a verified lane is enabled',async()=>{
 const namesSignature='timeax_api.member_names(text,text,text,jsonb)',role='timeax_member_names_login';
 const config={origin,selfService:true,workspaceReadPassword:'x'.repeat(43),agencyOperations:{
   names:{password:'n'.repeat(43),hashes:{[namesSignature]:'a'.repeat(64)}}}};
 let attempts=0;
 const binder=await assembleAgencyOperations(config,({role:lane})=>({async preflight(){
  assert.equal(lane,role);
  if(++attempts===1)throw Error('Query read timeout');
 },async query(){throw Error('A bootstrap cannot read worker data')}}));
 assert.equal(attempts,2);
 assert.deepEqual(binder(()=>{}).enabled,['names']);
 const rejected=await assembleAgencyOperations(config,()=>({async preflight(){throw Error('RPC fingerprint preflight denied')},async query(){}}));
 assert.equal(rejected,null);
});

test('Team remains guarded after both startup connections ran out of slots',async()=>{
 const {writes,module}=fixture({transient:'timeax_team_login'}),ops=await module;
 assert.ok(ops.enabled.includes('team'));
 const path='/api/team/'+organization+'/context';
 const handle=ops.find(path);
 assert.equal((await handle(request(path,undefined,false))).status,401);
 assert.equal(writes.length,0);
 assert.equal((await handle(request(path))).status,200);
 assert.equal(writes[0].dbRole,'timeax_team_login');
});
test('Team still stays disabled after a nontransient startup denial',async()=>{
 const {module}=fixture({failed:'timeax_team_login'}),ops=await module;
 assert.ok(!ops.enabled.includes('team'));
 assert.equal(ops.find('/api/team/'+organization+'/context'),undefined);
});
