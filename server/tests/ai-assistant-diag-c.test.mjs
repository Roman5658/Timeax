import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createAssistantHandler,factsForModel,capabilityMap,tourPlan,
 ASSISTANT_PATH,ASSISTANT_REPORT_PATH} from '../lib/ai-assistant.server.mjs';

const origin='https://timeax.pl';
const org='11111111-1111-4111-8111-111111111111';
const member='22222222-2222-4222-8222-222222222222';
const roman='a1111111-1111-4111-8111-111111111111';
const anna='a2222222-2222-4222-8222-222222222222';
const piotr='a3333333-3333-4333-8333-333333333333';
const site='b1111111-1111-4111-8111-111111111111';
const shift1='c1111111-1111-4111-8111-111111111111';
const shift2='c2222222-2222-4222-8222-222222222222';
const session={state:'verified',subject:'user-1',isActive:async()=>true};
const request=(path,body)=>new Request(origin+path,{method:'POST',
 headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,
 headers:{'content-type':'application/json'}});
const ask=async(handler,message,extra={})=>{
 const response=await handler(request(ASSISTANT_PATH,
  {message,language:'ru',organizationId:org,...extra}));
 assert.equal(response.status,200);
 return response.json();
};
// routes: (path,body)=>Response|undefined; default 404.
function make({role='agency_admin',kind='agency',routes,provider,env={},now,supportRequests}={}){
 return createAssistantHandler({origin,resolveSession:async()=>session,env,provider,
  now:now??(()=>Date.parse('2027-01-02T10:00:00Z')),supportRequests,
  callInternal:async(_request,path,body)=>{
   if(path.startsWith('/api/workspace-access/'))
    return json({organization:{id:org,kind},membership:{id:member,role}});
   return routes?.(path,body)??new Response('{}',{status:404});
  }});
}
const router=tool=>({complete:async({system})=>system.includes('understanding layer')
 ?JSON.stringify({tool,params:{}}):'phrased'});
const teamBase=(role,extra={})=>({organizationId:org,membershipId:member,role,unread:0,
 sites:[{id:site,name:'Carrier',canPlan:true}],recipients:[],templates:[],
 invitations:[],entries:[],agencySchedule:[],...extra});

test('factsForModel drops names, sums, rates, deductions, absence reasons',()=>{
 const clean=factsForModel({
  context:{role:'worker',kind:'agency',section:'home',currentMonth:'2026-12'},
  hours:{month:'2026-12',minutes:9600,shifts:19,person:'Jan Kowalski',site:'Carrier',
   otherWorkerCabinet:{kind:'factory',name:'Zaklad X'}},
  calculation:{minutes:9600,rateCents:3000,netCents:480000,deductionCents:1000,basis:'net'},
  peopleScan:{scan:'ranking',ranked:[{name:'Jan',total:3,warned:1,unwarned:2}],
   people:['Jan','Anna'],matches:['Jan']},
  absence:{reason:'sick child',comment:'hospital'},
  productions:{sites:2}});
 assert.deepEqual(clean.context,{role:'worker',kind:'agency',section:'home',currentMonth:'2026-12'});
 assert.equal(clean.hours.minutes,9600);
 assert.equal(clean.hours.person,undefined);
 assert.equal(clean.hours.site,undefined);
 assert.deepEqual(clean.hours.otherWorkerCabinet,{kind:'factory'});
 assert.deepEqual(clean.calculation,{minutes:9600,basis:'net'});
 assert.deepEqual(clean.peopleScan.ranked,[{total:3,warned:1,unwarned:2}]);
 assert.equal(clean.peopleScan.peopleCount,2);
 assert.deepEqual(clean.peopleScan.matches,{count:1});
 assert.deepEqual(clean.absence,{});
 assert.equal(clean.productions.sites,2);
 assert.doesNotMatch(JSON.stringify(clean),/Jan|Carrier|480000|3000|sick/);
});

test('privacy policy names Google/Gemini and Cloudflare in all languages',()=>{
 for(const lang of ['pl','ru','uk','en']){
  const locale=JSON.parse(readFileSync(
   new URL('../../src/i18n/locales/'+lang+'.json',import.meta.url),'utf8'));
  assert.match(locale.hostedPrivacy.recipientsBody,/Cloudflare/,lang);
  assert.match(locale.hostedPrivacy.recipientsBody,/Google/,lang);
  assert.match(locale.hostedPrivacy.recipientsBody,/Gemini/,lang);
 }
 const detail=JSON.parse(readFileSync(
  new URL('../../src/shared/legal/hosted-privacy-detail.json',import.meta.url),'utf8'));
 for(const lang of ['pl','ru','uk','en']){
  const entry=detail[lang].find(row=>row[0]==='assistant');
  assert.ok(entry,lang+' assistant section');
  assert.match(entry[2],/Gemini/,lang);
 }
});

test('global model budget falls back to built-in scenarios with notice',async()=>{
 let calls=0;
 const provider={complete:async({system})=>{calls++;
  if(system.includes('understanding layer'))
   return JSON.stringify({tool:'hours_read',params:{}});
  return 'phrased';}};
 const handler=make({role:'worker',provider,
  env:{TIMEAX_ASSISTANT_GLOBAL_MODEL_LIMIT:'1'},
  routes:path=>{
   if(path.startsWith('/api/worker-enrollment/context'))
    return json({memberships:[{organizationId:org,membershipId:member,name:'Agency',kind:'agency',role:'worker'}]});
   if(path.startsWith('/api/timecards/'))
    return json({membershipId:member,monthTotals:{recorded:480},
     shifts:[{membershipId:member,data:{localDate:'2027-01-02',paidMinutes:480}}]});
   if(path.startsWith('/api/factory-timecards/'))
    return json({membershipId:member,role:'worker',monthTotals:{recorded:0},shifts:[]});
  }});
 const first=await ask(handler,'сколько у меня часов');
 assert.match(first.text,/8 h 00 min/);
 assert.equal(calls,1);
 const second=await ask(handler,'сколько у меня часов');
 assert.match(second.text,/8 h 00 min/); // deterministic answer still works
 assert.match(second.notice,/встроенным сценариям/);
 assert.equal(calls,1); // budget exhausted: no second model call
});

test('agency cabinet hours without person/site include factory shifts once',async()=>{
 const handler=make({routes:path=>{
  if(path.startsWith('/api/worker-enrollment/context'))return json({memberships:[]});
  if(path.startsWith('/api/team/'))return json(teamBase('agency_admin'));
  if(path.startsWith('/api/member-names/'))return json({workers:[]});
  if(path.startsWith('/api/timecards/'))return json({membershipId:member,
   role:'agency_admin',worksites:[{id:site,name:'Carrier',manualEntry:true}],
   shifts:[{membershipId:roman,worksiteId:site,
    data:{localDate:'2027-01-02',startTime:'06:00',endTime:'14:00',paidMinutes:480}}]});
  if(path.startsWith('/api/factory-timecards/'))return json({
   organizationId:org,membershipId:member,role:'agency_admin',
   sites:[{id:site,name:'Carrier',mode:'self'}],assignments:[],workers:[],
   shifts:[],liveAgencyShifts:[
    {id:shift1,membership_id:anna,worksite_id:site,agency_id:org,sent:false,
     state:'ready',source:'self',
     data:{localDate:'2027-01-02',startTime:'06:00',endTime:'14:00',paidMinutes:480}},
    // Already filed in the archive below: must not count twice.
    {id:shift2,membership_id:piotr,worksite_id:site,agency_id:org,sent:false,
     state:'ready',source:'self',
     data:{localDate:'2027-01-02',startTime:'06:00',endTime:'10:00',paidMinutes:240}}],
   archive:[{id:'d1111111-1111-4111-8111-111111111111',worksiteId:site,agencyId:org,
    dateFrom:'2027-01-01',dateTo:'2027-01-31',agencyApproval:'approved',
    snapshot:{organizationId:org,worksiteId:site,dateFrom:'2027-01-01',dateTo:'2027-01-31',
     rows:[{id:shift2,membershipId:piotr,revision:2,
      data:{localDate:'2027-01-02',startTime:'06:00',endTime:'10:00',paidMinutes:240}}]}}]});
 }});
 const body=await ask(handler,'сколько часов за январь по кабинету');
 // 480 internal + 480 live factory + 240 archived factory = 1200 min.
 assert.match(body.text,/20 h 00 min/);
 assert.match(body.text,/3 смен/);
});

test('factory people-scan sees agency workers; factory_admin gets roster + partial note',async()=>{
 const routes=role=>path=>{
  if(path.startsWith('/api/team/'))return json(teamBase(role,{
   recipients:[{id:roman,role:'worker',displayName:'Roman Own',worksiteIds:[site]}]}));
  if(path.startsWith('/api/member-names/'))return json({workers:[
   {membershipId:roman,organizationId:org,name:'Roman Own'},
   {membershipId:anna,organizationId:org,name:'Anna Agency'}]});
  if(path.includes('/own-staff-context'))return json({
   workers:[{id:roman,name:'Roman Own',worksiteIds:[site]}],
   sites:[{id:site,name:'Carrier',nfc:false}],
   shifts:[{membershipId:roman,worksiteId:site,status:'approved',
    data:{localDate:'2027-01-02',startTime:'06:00',endTime:'14:00',paidMinutes:480}}]});
  if(path.startsWith('/api/factory-timecards/'))return json({
   organizationId:org,membershipId:member,role,
   sites:[{id:site,name:'Carrier',factoryId:org,mode:'self'}],
   agencies:[],workers:[{membershipId:anna,agencyId:'e1111111-1111-4111-8111-111111111111'}],
   assignments:[{membershipId:anna,agencyId:'e1111111-1111-4111-8111-111111111111',
    worksiteId:site,agencyName:'Agency'}],placements:[],
   shifts:role==='team_leader'?[{id:shift1,membership_id:anna,worksite_id:site,
    agency_id:'e1111111-1111-4111-8111-111111111111',sent:false,state:'ready',source:'self',
    data:{localDate:'2027-01-02',startTime:'07:00',endTime:'15:00',paidMinutes:480}}]:[],
   archive:[]});
 };
 const leader=make({role:'team_leader',kind:'factory',routes:routes('team_leader')});
 const present=await ask(leader,'кто сегодня был на работе');
 assert.match(present.text,/Roman Own/);
 assert.match(present.text,/Anna Agency/);
 const admin=make({role:'factory_admin',kind:'factory',provider:router('workers_read'),routes:routes('factory_admin')});
 const workers=await ask(admin,'сколько работников в кабинете');
 assert.match(workers.text,/Работников, видимых в этом кабинете: 2/);
 assert.match(workers.text,/свои работники: 1, работники агентств: 1/);
 const adminPresent=await ask(make({role:'factory_admin',kind:'factory',routes:routes('factory_admin')}),'кто сегодня был на работе');
 assert.match(adminPresent.text,/Roman Own/);
 // Agency shifts are stripped for factory_admin: partial, not silent.
 assert.match(adminPresent.text,/список может быть неполным/);
});

test('bell counts missing/offline NFC and connections like the interface',async()=>{
 const handler=make({provider:router('notifications_read'),routes:(path,body)=>{
  if(path.startsWith('/api/team/')&&path.endsWith('/context'))
   return json(teamBase('agency_admin'));
  if(path.startsWith('/api/team/'))return json({unread:1});
  if(path.startsWith('/api/inbox/'))
   return json({states:{},joins:[],backdated:[],requests:[],factoryReceipts:[]});
  if(path.startsWith('/api/worker-enrollment/agency/'))
   return json({applications:[]});
  if(path==='/api/nfc/stationary-clock/missing-end')
   return json({role:'agency_admin',items:[],pendingCount:2});
  if(path==='/api/nfc/stationary-clock/offline/review')
   return json({role:'agency_admin',items:[],pendingCount:3});
  if(path==='/api/factory-setup/company-connection-list')
   return json({offers:[{id:shift1,incoming:true,name:'Factory',siteName:null,
     createdAt:'2027-01-02T09:00:00Z'},
    {id:shift2,incoming:false,name:'Other',siteName:null,
     createdAt:'2027-01-02T09:00:00Z'}],placements:[]});
 }});
 const body=await ask(handler,'что на колокольчике');
 // 1 team + 2 missing + 3 offline + 1 incoming connection = 7.
 assert.match(body.text,/На колокольчике сейчас: 7/);
 assert.match(body.text,/нет отметки конца смены NFC — 2/);
 assert.match(body.text,/отметки NFC без интернета на проверку — 3/);
 assert.match(body.text,/заявки на подключение компаний — 1/);
});

test('bell counts foreman review shifts',async()=>{
 const handler=make({role:'team_leader',kind:'factory',routes:path=>{
  if(path.startsWith('/api/team/')&&path.endsWith('/context'))
   return json(teamBase('team_leader'));
  if(path.startsWith('/api/team/'))return json({unread:0});
  if(path.startsWith('/api/inbox/'))
   return json({states:{},joins:[],backdated:[],requests:[],factoryReceipts:[]});
  if(path.includes('foremanNotices=1'))return json({
   organizationId:org,membershipId:member,role:'team_leader',noticeOnly:true,
   sites:[{id:site,factoryId:org,name:'Carrier'}],
   shifts:[{id:shift1,membership_id:anna,worksite_id:site,
    agency_id:'e1111111-1111-4111-8111-111111111111',sent:false,state:'needs-review',
    source:'self',created_at:'2027-01-02T09:00:00Z',
    data:{localDate:'2027-01-02',startTime:'06:00',endTime:'14:00',paidMinutes:480}}]});
 }});
 const body=await ask(handler,'что в уведомлениях');
 assert.match(body.text,/На колокольчике сейчас: 1/);
 assert.match(body.text,/смены на проверку руководителю — 1/);
});

test('schedule_read does not count the same plan twice',async()=>{
 const plan={id:'p1',siteId:site,localDate:'2027-01-05',startTime:'06:00',
  endTime:'14:00',recipients:[member]};
 const handler=make({role:'worker',provider:router('schedule_read'),routes:path=>{
  if(path.startsWith('/api/team/'))return json(teamBase('worker',{
   agencySchedule:[plan],
   entries:[{id:'e1',kind:'schedule',state:'active',siteId:site,recipients:[member],
    payload:{localDate:'2027-01-05',startTime:'06:00',endTime:'14:00'}}]}));
 }});
 const body=await ask(handler,'когда у меня смена по графику');
 assert.match(body.text,/запланировано смен: 1/);
});

test('workers_read uses the real roster and settings_read shows cabinet state',async()=>{
 const handler=make({provider:{complete:async({system,messages})=>{
   if(!system.includes('understanding layer'))return 'phrased';
   return JSON.stringify({tool:messages.at(-1).text.includes('настройки')
    ?'settings_read':'workers_read',params:{}});}},routes:path=>{
  if(path.startsWith('/api/team/'))return json(teamBase('agency_admin',{
   absenceComments:true,
   recipients:[{id:roman,role:'worker',displayName:'Roman Pysanyi',worksiteIds:[site]}]}));
  if(path.startsWith('/api/member-names/'))return json({workers:[
   {membershipId:roman,organizationId:org,name:'Roman Pysanyi'},
   {membershipId:anna,organizationId:org,name:'Anna Nowak'}]});
  if(path.startsWith('/api/timecards/'))return json({membershipId:member,
   worksites:[{id:site,name:'Carrier',manualEntry:true}],shifts:[]});
  if(path.startsWith('/api/factory-timecards/'))
   return json({sites:[],assignments:[],workers:[],shifts:[],archive:[]});
  if(path.startsWith('/api/payslips/'))return json({
   settings:{enabled:true,auto_draft:true},accountants:[{id:piotr}]});
 }});
 const workers=await ask(handler,'сколько работников в кабинете');
 assert.match(workers.text,/Работников, видимых в этом кабинете: 2/);
 const settings=await ask(handler,'какие настройки кабинета');
 assert.match(settings.text,/Расчётные листки включены/);
 assert.match(settings.text,/Авточерновики расчётных листков: включены/);
 assert.match(settings.text,/бухгалтеров с доступом: 1/);
 assert.match(settings.text,/площадок: 1 \(с графиком: 1\)/);
 assert.match(settings.text,/комментарии к отсутствиям: разрешены/);
});

test('template for a factory worker stops before confirmation',async()=>{
 const handler=make({role:'worker',kind:'factory',routes:path=>{
  if(path.startsWith('/api/team/'))return json(teamBase('worker'));
 }});
 const body=await ask(handler,'создай шаблон с 7 до 15');
 assert.match(body.text,/раздела шаблонов смен нет/);
 assert.equal(body.actions.some(a=>a.type==='confirm'),false);
 assert.equal(body.actions.some(a=>a.section==='templates'),false);
 assert.ok(body.actions.some(a=>a.section==='own-workers'));
});

test('template break comes from the user words and is saved',async()=>{
 const calls=[];
 const handler=make({role:'worker',routes:(path,body)=>{
  calls.push([path,body]);
  if(path.startsWith('/api/team/')&&path.endsWith('/context'))
   return json(teamBase('worker'));
  if(path.startsWith('/api/member-names/'))return json({workers:[]});
  if(path.startsWith('/api/timecards/'))return json({membershipId:member,
   worksites:[{id:site,name:'Carrier',manualEntry:true}],shifts:[]});
  if(path.startsWith('/api/factory-timecards/'))
   return json({sites:[],assignments:[],workers:[],shifts:[],archive:[]});
  if(path.endsWith('/save-template'))return json({id:shift1,revision:1});
 }});
 const summary=await ask(handler,'создай шаблон с 7 до 15, перерыв 30 минут');
 assert.match(summary.text,/перерыв 30 мин/);
 const confirm=summary.actions.find(a=>a.payload?.kind==='template-create');
 assert.equal(confirm.payload.breakMinutes,30);
 const done=await ask(handler,confirm.confirmText,{action:confirm.payload});
 assert.match(done.text,/Готово: создал шаблон/);
 const save=calls.find(([path])=>path.endsWith('/save-template'));
 assert.equal(save[1].data.breakMinutes,30);
});

test('support report cannot be signed with a forged role or cabinet',async()=>{
 const stored=[];
 const supportRequests={add:entry=>{stored.push(entry);return {id:shift1};}};
 const handler=make({role:'worker',kind:'agency',supportRequests,
  routes:path=>{
   if(path.startsWith('/api/workspace-access/'))return undefined; // handled in make
  }});
 // Forged body role/kind for the real org: session role wins.
 let response=await handler(request(ASSISTANT_REPORT_PATH,
  {note:'завис',organizationId:org,section:'home',language:'ru',
   role:'factory_admin',kind:'factory'}));
 assert.equal(response.status,200);
 assert.equal(stored[0].role,'worker');
 assert.equal(stored[0].kind,'agency');
 assert.equal(stored[0].organizationId,org);
 // An organization the session cannot access signs nothing.
 const denied=make({role:'worker',kind:'agency',supportRequests,
  routes:()=>undefined});
 // Override workspace access by claiming another org: make() answers
 // for any org, so use a handler whose access check fails.
 const failing=createAssistantHandler({origin,resolveSession:async()=>session,env:{},
  supportRequests,
  callInternal:async()=>new Response('{}',{status:403})});
 response=await failing(request(ASSISTANT_REPORT_PATH,
  {note:'чужой кабинет',organizationId:piotr,section:'home',language:'ru',
   role:'agency_admin',kind:'agency'}));
 assert.equal(response.status,200);
 assert.equal(stored[1].role,null);
 assert.equal(stored[1].kind,null);
 assert.equal(stored[1].organizationId,null);
 void denied;
});

test('capability map and tour plan match the real menus',()=>{
 const map=capabilityMap('ru');
 assert.match(map,/factory_admin:.*Внутренние работники/);
 assert.match(map,/factory_admin:.*Сообщения.*не.*меню|factory_admin:[^\n]*reachable/);
 assert.match(map,/worker in factory cabinet:[^\n]*Смены/);
 assert.match(map,/worker in factory cabinet:[^\n]*There is no «Мои шаблоны смен» section/);
 const factoryMenu=['home','own-workers','schedule','messages','notifications']
  .map(section=>({section,label:'Label '+section}));
 const plan=tourPlan({language:'ru',role:'worker',kind:'factory',menu:factoryMenu});
 assert.equal(plan.steps.some(step=>step.id==='templates'),false);
 assert.equal(plan.steps.some(step=>step.id==='personal-rate'),false);
 const agencyPlan=tourPlan({language:'ru',role:'worker',kind:'agency',
  menu:['home','timecards','schedule','messages','notifications','payslips']
   .map(section=>({section,label:'Label '+section}))});
 assert.equal(agencyPlan.steps.some(step=>step.id==='templates'),true);
});

test('navigate never leads a factory worker to templates/settings',async()=>{
 const provider={complete:async({system})=>system.includes('understanding layer')
  ?JSON.stringify({tool:'navigate',params:{section:'templates'}}):'phrased'};
 const handler=make({role:'worker',kind:'factory',provider,routes:path=>{
  if(path.startsWith('/api/team/'))return json(teamBase('worker'));
 }});
 const body=await ask(handler,'открой мои шаблоны смен');
 assert.equal(body.actions.some(a=>a.section==='templates'),false);
 assert.ok(body.actions.some(a=>a.section==='home'));
});
