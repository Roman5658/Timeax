import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createAssistantHandler,detectIntent,deterministicPlan,resolveFollowUp,
 sanitizeDialogueContext,validateModelChoice,createGeminiProvider,ASSISTANT_PATH}
 from '../lib/ai-assistant.server.mjs';
import {EVAL_PHRASES,EVAL_FOLLOWUPS,EVAL_COMPOUND} from './assistant-eval-phrases.mjs';

const origin='https://timeax.pl';
const org='11111111-1111-4111-8111-111111111111';
const member='22222222-2222-4222-8222-222222222222';
const session={state:'verified',subject:'user-1',isActive:async()=>true};
const request=body=>new Request(origin+ASSISTANT_PATH,{method:'POST',
 headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
const jsonResponse=value=>new Response(JSON.stringify(value),
 {status:200,headers:{'content-type':'application/json'}});
const NOW=()=>Date.parse('2027-01-02T10:00:00Z');

function make(options={}){
 const paths=[];
 const handler=createAssistantHandler({origin,resolveSession:async()=>session,
  env:{},now:NOW,
  callInternal:async(_request,path)=>{
   paths.push(path);
   if(path==='/api/worker-enrollment/context')return jsonResponse({state:'verified',
    applications:[],memberships:[{organizationId:org,membershipId:member,
     name:'Agency',kind:'agency',role:'worker'}]});
   if(path.startsWith('/api/workspace-access/'))
    return jsonResponse({organization:{id:org,kind:'agency'},
     membership:{id:member,role:options.role??'worker'}});
   if(path.startsWith('/api/timecards/'))return jsonResponse({membershipId:member,
    monthTotals:{recorded:9600},
    shifts:[{membershipId:member,data:{paidMinutes:9600,localDate:'2026-12-02'}}]});
   if(path.startsWith('/api/factory-timecards/'))return jsonResponse({membershipId:member,
    role:'worker',scopeMonth:'2027-01',monthTotals:{recorded:0},shifts:[]});
   if(path.endsWith('/team/'+org+'/context'))return jsonResponse({
    organizationId:org,membershipId:member,role:options.role??'worker',
    messageThreads:true,sites:[],entries:[],agencySchedule:[],
    recipients:[{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',role:'agency_admin',
     organizationName:'Agency',organizationId:org,displayName:null,worksiteIds:[]}],
    absenceRecipients:{agency:[{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
     role:'agency_admin',organizationName:'Agency'}]}});
   return new Response('{}',{status:404});
  },...options.handlerOptions});
 return {handler,paths};
}
const ask=async(handler,body)=>(await handler(request(
 {language:'ru',organizationId:org,section:'home',...body}))).json();

test('eval set: deterministic layer understands messy RU/UK/PL phrases',()=>{
 const missed=EVAL_PHRASES.filter(([text,intent])=>detectIntent(text)!==intent);
 assert.deepEqual(missed,[]);
 assert.ok(EVAL_PHRASES.length>=150);
});

test('eval set: follow-ups inherit intent and changed parameter',()=>{
 for(const item of EVAL_FOLLOWUPS){
  const resolved=resolveFollowUp(item.text,item.ctx,
   {today:'2027-01-02',currentMonth:'2027-01'});
  assert.ok(resolved,item.text);
  assert.equal(resolved.intent,item.intent,item.text);
  if(item.month)assert.equal(resolved.params.month,item.month,item.text);
  if(item.date)assert.equal(resolved.params.date,item.date,item.text);
  if(item.person)assert.equal(resolved.params.person,item.person,item.text);
 }
 // A new topic is not swallowed by the previous context.
 assert.equal(resolveFollowUp('а покажи расчетный листок',
  {intent:'hours',month:'2027-01'},{today:'2027-01-02',currentMonth:'2027-01'}),null);
 assert.equal(resolveFollowUp('а за прошлый месяц?',null,
  {today:'2027-01-02',currentMonth:'2027-01'}),null);
});

test('eval set: compound phrases split into ordered deterministic plans',()=>{
 for(const item of EVAL_COMPOUND){
  const plan=deterministicPlan(item.text);
  assert.deepEqual(plan?.map(step=>step.intent),item.intents,item.text);
 }
 assert.equal(deterministicPlan('покажи часы'),null);
 assert.equal(deterministicPlan('привет и пока'),null);
});

test('model choice validation: plan, clarify options, special outcomes',()=>{
 const plan=validateModelChoice(JSON.stringify({plan:[
  {tool:'hours_read',params:{month:'2026-12'}},
  {tool:'salary_calc',params:{rateCents:3000,basis:'net'}},
  {tool:'hours_read',params:{month:'2026-12'}}]}),{role:'worker'});
 assert.equal(plan.plan.length,2);
 assert.equal(plan.plan[1].tool.intent,'salary');
 assert.equal(validateModelChoice({plan:[
  {tool:'hours_read'},{tool:'salary_calc'},{tool:'payslips'},{tool:'schedule_read'}]},
  {role:'worker'}).invalid,'bad-plan');
 assert.equal(validateModelChoice({plan:[{tool:'support_contact'}]},
  {role:'worker'}).invalid,'special-in-plan');
 const clarify=validateModelChoice({clarify:'Что именно показать?',options:[
  {label:'Мои часы',tool:'hours_read',params:{person:'Jan Kowalski',rateCents:3000}},
  {label:'Листок',tool:'payslips',params:{month:'2026-12'}}]},{role:'worker'});
 assert.equal(clarify.options.length,2);
 // Button payloads never carry personal parameters.
 assert.deepEqual(clarify.options[0].params,{});
 assert.deepEqual(clarify.options[1].params,{month:'2026-12'});
 assert.equal(validateModelChoice({tool:'support_contact'},{role:'worker'}).special,
  'support-contact');
 assert.equal(validateModelChoice({tool:'unsupported'},{role:'worker'}).special,
  'unsupported');
 assert.equal(validateModelChoice({plan:[{tool:'workers_read'}]},
  {role:'worker'}).denied,'workers_read');
});

test('dialogue context sanitizer keeps only safe parameters',()=>{
 assert.deepEqual(sanitizeDialogueContext({intent:'people-scan',tool:'people_scan',
  month:'2027-01',scan:'absences',person:'Jan Kowalski',rateCents:3000,
  reason:'болею',sum:480000,evil:'x'}),
  {intent:'people-scan',tool:'people_scan',month:'2027-01',scan:'absences',
   person:'Jan Kowalski',rateCents:3000});
 assert.equal(sanitizeDialogueContext({intent:'absence',reason:'болею'}),null);
 assert.equal(sanitizeDialogueContext('forged'),null);
});

test('compound plan from the model executes both steps in one answer',async()=>{
 const calls=[];
 const provider={complete:async(options)=>{
  calls.push(options);
  return JSON.stringify({plan:[{tool:'hours_read',params:{}},
   {tool:'salary_calc',params:{rateCents:3000,basis:'net'}}]});
 }};
 const {handler}=make({handlerOptions:{provider}});
 const body=await ask(handler,
  {message:'покажи часы и посчитай зарплату, ставка 30 нетто'});
 assert.match(body.text,/160 h 00 min/);
 assert.match(body.text,/4 800,00 zł/);
 assert.equal(body.aiUsed,true);
 assert.ok(body.dialogue);
 // Router call is strict: temperature 0, JSON schema, few-shot examples.
 assert.equal(calls.length,1);
 assert.equal(calls[0].temperature,0);
 assert.equal(calls[0].purpose,'router');
 assert.equal(calls[0].jsonSchema.type,'OBJECT');
 assert.match(calls[0].system,/рассветный лист скинь/);
 assert.match(calls[0].system,/support_contact/);
});

test('compound request also works deterministically without a model',async()=>{
 const {handler}=make();
 const body=await ask(handler,
  {message:'покажи часы и посчитай зарплату, ставка 30 нетто'});
 assert.match(body.text,/160 h 00 min/);
 assert.match(body.text,/4 800,00 zł/);
});

test('plan stops before a confirmation step and sends nothing itself',async()=>{
 const provider={complete:async()=>JSON.stringify({plan:[
  {tool:'hours_read',params:{}},
  {tool:'absence_report',params:{date:'2027-01-03',reason:'болею'}},
  {tool:'schedule_read',params:{date:'2027-01-03'}}]})};
 const {handler,paths}=make({handlerOptions:{provider}});
 const body=await ask(handler,
  {message:'покажи часы, сообщи что завтра болею и покажи график'});
 assert.match(body.text,/160 h 00 min/);
 assert.match(body.text,/Остальное из запроса сделаю после вашего подтверждения/);
 assert.ok(body.actions.some(a=>a.type==='confirm'));
 assert.equal(paths.some(path=>path.endsWith('/absence')||path.endsWith('/message')),
  false);
});

test('follow-up inherits the previous request through the signed dialogue token',async()=>{
 const {handler,paths}=make();
 const first=await ask(handler,{message:'сколько у меня часов'});
 assert.match(first.text,/160 h/);
 assert.equal(typeof first.dialogue,'string');
 const second=await ask(handler,
  {message:'а за прошлый месяц?',dialogue:first.dialogue});
 assert.match(second.text,/2026-12/);
 assert.ok(paths.some(path=>path.includes('month=2026-12')),paths.join(','));
 // A tampered token inherits nothing.
 const forged=first.dialogue.slice(0,-2)
  +(first.dialogue.endsWith('aa')?'bb':'aa');
 const third=await ask(handler,{message:'а за прошлый месяц?',dialogue:forged});
 assert.doesNotMatch(third.text,/160 h/);
});

test('person context stays code-side: the name never enters a model prompt',async()=>{
 const systems=[];
 const provider={complete:async({system})=>{
  systems.push(system);
  return JSON.stringify({tool:'people_scan',
   params:{scan:'absences',person:'Jan Kowalski',month:'2027-01'}});
 }};
 const {handler}=make({role:'agency_admin',handlerOptions:{provider}});
 const first=await ask(handler,{message:'посчитай пропуски Яна за январь'});
 assert.ok(first.dialogue);
 const callsAfterFirst=systems.length;
 const second=await ask(handler,{message:'а его?',dialogue:first.dialogue});
 assert.ok(second.text.length>0);
 // Follow-up resolved deterministically: no second model call, and no
 // prompt ever carried the worker name from the context.
 assert.equal(systems.length,callsAfterFirst);
 assert.doesNotMatch(systems.join('\n'),/Jan Kowalski/);
});

test('clarify doubt becomes interpretation buttons that really run',async()=>{
 const provider={complete:async()=>JSON.stringify({
  clarify:'Что именно показать?',
  options:[{label:'Мои часы',tool:'hours_read',params:{}},
   {label:'Расчётный листок',tool:'payslips',params:{}}]})};
 const {handler}=make({handlerOptions:{provider}});
 const body=await ask(handler,{message:'покажи это'});
 const picks=body.actions.filter(a=>a.payload?.kind==='clarify-pick');
 assert.deepEqual(picks.map(a=>a.label),['Мои часы','Расчётный листок']);
 assert.ok(body.actions.some(a=>a.type==='report'));
 const picked=await ask(handler,{message:picks[0].confirmText,
  action:picks[0].payload,dialogue:body.dialogue});
 assert.match(picked.text,/160 h/);
});

test('clarify without options still offers role buttons, never a dead end',async()=>{
 const provider={complete:async()=>JSON.stringify({clarify:'Что вы имели в виду?'})};
 const {handler}=make({handlerOptions:{provider}});
 const body=await ask(handler,{message:'ну это самое'});
 const picks=body.actions.filter(a=>a.payload?.kind==='clarify-pick');
 assert.ok(picks.length>=2);
});

test('unsupported guess no longer blocks the model; honest refusal is the fallback',async()=>{
 // The model finds a real tool behind a phrase the deterministic layer
 // called unsupported.
 const provider={complete:async()=>JSON.stringify(
  {tool:'settings_read',params:{}})};
 const {handler}=make({handlerOptions:{provider}});
 const body=await ask(handler,{message:'удали мою nfc карту из настроек'});
 assert.doesNotMatch(body.text,/сам я это сделать не могу/);
 // When the model agrees it cannot be done, the support flow starts.
 const provider2={complete:async()=>JSON.stringify({tool:'unsupported'})};
 const {handler:handler2}=make({handlerOptions:{provider:provider2}});
 const refused=await ask(handler2,{message:'удали мою nfc карту'});
 assert.match(refused.text,/сам я это сделать не могу/);
 assert.ok(refused.state);
});

test('explicit developer request is never downgraded to an in-app message',async()=>{
 const provider={complete:async()=>JSON.stringify(
  {tool:'message_send',params:{topic:'привет'}})};
 const {handler}=make({handlerOptions:{provider}});
 const body=await ask(handler,{message:'свяжи меня с разработчиком'});
 assert.match(body.text,/техподдержку|разработчику Роману/);
 assert.ok(body.state);
});

test('client round-trips the dialogue token and renders choice buttons',()=>{
 const tsx=readFileSync(new URL('../../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.match(tsx,/dialogueRef/);
 assert.match(tsx,/dialogue:dialogueRef\.current/);
 assert.match(tsx,/data\.dialogue/);
 // Existing confirm/quick-reply button rendering is the clarify UI.
 assert.match(tsx,/m\.quickReplies\.map/);
 assert.match(tsx,/action\.type==='confirm'/);
});

test('router model env is separate from phrasing model; schema rides per call',async()=>{
 const fetches=[];
 const fetchImpl=async(url,options)=>{
  fetches.push({url,body:JSON.parse(options.body)});
  return jsonResponse({candidates:[{content:{parts:[
   {text:JSON.stringify({tool:'hours_read',params:{}})}]}}]});
 };
 const {handler}=make({handlerOptions:{
  env:{TIMEAX_GEMINI_API_KEY:'test-key',
   TIMEAX_GEMINI_MODEL:'gemini-3.5-flash-lite',
   TIMEAX_GEMINI_ROUTER_MODEL:'gemini-stronger-router'},
  fetchImpl}});
 const body=await ask(handler,{message:'скока часов у меня'});
 assert.match(body.text,/160 h/);
 assert.equal(fetches.length,1);
 assert.match(fetches[0].url,/gemini-stronger-router:generateContent/);
 assert.equal(fetches[0].body.generationConfig.temperature,0);
 assert.equal(fetches[0].body.generationConfig.responseMimeType,'application/json');
 assert.equal(fetches[0].body.generationConfig.responseSchema.type,'OBJECT');
 // Phrasing provider defaults stay untouched without router options.
 const plain=[];
 const provider=createGeminiProvider({apiKey:'k',model:'m',
  fetchImpl:async(url,options)=>{plain.push(JSON.parse(options.body));
   return jsonResponse({candidates:[{content:{parts:[{text:'ok'}]}}]});}});
 assert.equal(await provider.complete({system:'s',messages:[{role:'user',text:'hi'}]}),'ok');
 assert.equal(plain[0].generationConfig.temperature,0.3);
 assert.equal(plain[0].generationConfig.responseMimeType,undefined);
});
