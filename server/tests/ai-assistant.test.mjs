import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantHandler,calculatePay,detectIntent,parseRate,parseBasis,parseMonth,stripMarkdown,ASSISTANT_PATH,ASSISTANT_REPORT_PATH} from '../lib/ai-assistant.server.mjs';

const origin='https://timeax.pl';
const org='11111111-1111-4111-8111-111111111111';
const member='22222222-2222-4222-8222-222222222222';
const session={state:'verified',subject:'user-1',isActive:async()=>true};
const request=(path,body)=>new Request(origin+path,{method:'POST',
 headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
const jsonResponse=value=>new Response(JSON.stringify(value),{status:200,headers:{'content-type':'application/json'}});

function make(options={}){
 return createAssistantHandler({origin,resolveSession:async()=>session,env:{},
  callInternal:async(_request,path)=>{
   if(path==='/api/worker-enrollment/context')return jsonResponse({state:'verified',applications:[],
    memberships:[{organizationId:org,membershipId:member,name:'Agency',kind:'agency',role:'worker'}]});
   if(path.startsWith('/api/timecards/'))return jsonResponse({membershipId:member,monthTotals:{recorded:9600},
    shifts:[{membershipId:member,data:{paidMinutes:9600}}]});
   if(path.startsWith('/api/payslips/'))return jsonResponse({sources:[{},{}],drafts:[{calculation:{}},{calculation:null}],published:[{}],settings:{enabled:true}});
   if(path.startsWith('/api/workspace-access/'))return jsonResponse({organization:{id:org,kind:'agency'},membership:{id:member,role:'worker'}});
   return new Response('{}',{status:404});
  },...options});
}

test('calculator is deterministic and never guesses net from gross',()=>{
 assert.deepEqual(calculatePay({minutes:9600,rateCents:3000,basis:'net'}),
  {minutes:9600,rateCents:3000,basis:'net',netCents:480000,grossCents:null,deductionCents:0});
 assert.equal(calculatePay({minutes:9600,rateCents:3000,basis:'gross'}).netCents,null);
 assert.equal(calculatePay({minutes:9600,rateCents:3000,basis:'gross',deductionCents:80000}).netCents,400000);
 assert.equal(calculatePay({minutes:-1,rateCents:3000,basis:'net'}),null);
 assert.equal(calculatePay({minutes:60,rateCents:3000,basis:'unknown'}),null);
});

test('intent, rate, basis and month parsing tolerate voice slips',()=>{
 assert.equal(detectIntent('хочу отправить расветные листки'),'payslips');
 assert.equal(detectIntent('сколько у меня часов в месяце'),'hours');
 assert.equal(detectIntent('почему мой кабинет не открылся'),'cabinet');
 assert.equal(detectIntent('у меня не загрузились часы работников и часть данных не загрузилась'),'loading');
 assert.equal(detectIntent('godziny się nie wczytały, kreski zamiast godzin'),'loading');
 assert.equal(detectIntent('отправь сообщение агенции что я сегодня не выйду'),'absence');
 assert.equal(parseRate('рассчитай мою зарплату, я зарабатываю 30 в час'),3000);
 assert.equal(parseRate('stawka 32,50 zł'),3250);
 assert.equal(parseBasis('30 netto'), 'net');
 assert.equal(parseBasis('брутто'),'gross');
 assert.equal(parseMonth('за декабрь',new Date('2027-01-01T00:00:00Z')),'2026-12');
});

test('without a key the assistant still answers salary from tool hours',async()=>{
 const handler=make();
 const response=await handler(request(ASSISTANT_PATH,
  {message:'рассчитай мою зарплату, я зарабатываю 30 в час netto',language:'ru',organizationId:org,section:'home'}));
 assert.equal(response.status,200);
 const body=await response.json();
 assert.equal(body.aiUsed,false);
 assert.match(body.notice,/встроенным сценариям/);
 assert.doesNotMatch(body.notice,/ключ/);
 assert.match(body.text,/160 h 00 min/);
 assert.match(body.text,/4800,00 zł/);
});

test('salary asks netto or brutto when basis is missing',async()=>{
 const handler=make();
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'посчитай зарплату, ставка 30 в час',language:'ru',organizationId:org}))).json();
 assert.match(body.text,/netto/);
 assert.deepEqual(body.quickReplies,['netto','brutto']);
});

test('payslip readiness comes from the payslips context tool',async()=>{
 const handler=make();
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'хочу отправить расчётные листки',language:'ru',organizationId:org}))).json();
 assert.match(body.text,/черновиков 2/);
 assert.match(body.text,/Не хватает расчёта у 1/);
 assert.ok(body.actions.some(a=>a.type==='navigate'&&a.section==='payslips'));
});

test('mock provider phrases the answer and receives tool facts',async()=>{
 let seen;
 const provider={complete:async({system,messages})=>{seen={system,messages};return 'Готово: 160 часов.'}};
 const handler=make({provider});
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'сколько у меня часов в месяце',language:'ru',organizationId:org}))).json();
 assert.equal(body.aiUsed,true);
 assert.equal(body.text,'Готово: 160 часов.');
 assert.match(seen.system,/TOOL_RESULT/);
 assert.match(seen.system,/"minutes":9600/);
 assert.match(seen.system,/Never invent data/);
});

test('provider rate limit falls back to deterministic answer',async()=>{
 const provider={complete:async()=>{throw Object.assign(Error('x'),{code:'rate-limited'})}};
 const handler=make({provider});
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'сколько у меня часов',language:'ru',organizationId:org}))).json();
 assert.equal(body.aiUsed,false);
 assert.match(body.notice,/встроенным сценариям/);
 assert.match(body.text,/160 h/);
});

test('validation, auth and per-user rate limit',async()=>{
 const anonymous=make({resolveSession:async()=>({state:'anonymous'})});
 assert.equal((await anonymous(request(ASSISTANT_PATH,{message:'привет'}))).status,401);
 const handler=make();
 assert.equal((await handler(request(ASSISTANT_PATH,{message:''}))).status,400);
 let last;
 for(let i=0;i<21;i++)last=await handler(request(ASSISTANT_PATH,{message:'привет',language:'ru',organizationId:org}));
 assert.equal(last.status,429);
});

test('developer report goes to the sink with sanitized diagnostics',async()=>{
 const entries=[];
 const handler=make({reportSink:entry=>entries.push(entry)});
 const response=await handler(request(ASSISTANT_REPORT_PATH,
  {note:'завис кабинет',organizationId:org,section:'home',
   diagnostics:[{kind:'slow',label:'read.slow <script>',ms:9000,at:'2027-01-01T00:00:00Z'}]}));
 assert.equal(response.status,200);
 assert.equal(entries.length,1);
 assert.equal(entries[0].note,'завис кабинет');
 assert.equal(entries[0].diagnostics[0].label,'read.slow script');
 assert.equal(entries[0].diagnostics[0].ms,9000);
});
test('loading complaint answers from diagnostics with reload and report actions',async()=>{
 const handler=make();
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'у меня не загрузились часы работников на главном экране и есть сообщение что часть данных не загрузилась',
   language:'ru',organizationId:org,section:'home',
   diagnostics:[{kind:'error',label:'read.failed.timeout',ms:27000,at:'2027-01-01T09:10:00Z'},
    {kind:'slow',label:'read.slow',ms:6000,at:'2027-01-01T09:10:05Z'}]}))).json();
 assert.match(body.text,/не догрузилась/);
 assert.match(body.text,/ошибок 1/);
 assert.deepEqual(body.actions.map(a=>a.type),['reload','report']);
 assert.doesNotMatch(body.text,/Могу: показать/);
});

test('hours request with slips calls the month tool and anchors to that month',async()=>{
 const paths=[];
 const handler=make({now:()=>Date.parse('2027-01-15T10:00:00Z'),
  callInternal:async(_request,path)=>{
   paths.push(path);
   if(path==='/api/worker-enrollment/context')return jsonResponse({state:'verified',applications:[],
    memberships:[{organizationId:org,membershipId:member,name:'Agency',kind:'agency',role:'worker'}]});
   if(path.startsWith('/api/workspace-access/'))return jsonResponse({organization:{id:org,kind:'agency'},membership:{id:member,role:'worker'}});
   if(path.startsWith('/api/timecards/'))return jsonResponse({membershipId:member,role:'worker',scopeMonth:'2026-12',
    monthTotals:{recorded:9600},shifts:[{membershipId:member,data:{paidMinutes:9600,localDate:'2026-12-01'}}]});
   return new Response('{}',{status:404});
  }});
 assert.equal(detectIntent('не мои у найти часы за прошлый месяц'),'hours');
 assert.equal(detectIntent('я работник, проверь мой кабинет'),'cabinet');
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'не мои у найти часы за прошлый месяц',language:'ru',organizationId:org,section:'home'}))).json();
 assert.ok(paths.includes('/api/timecards/'+org+'/context-live?month=2026-12'),paths.join(','));
 assert.match(body.text,/2026-12/);assert.match(body.text,/160 h 00 min/);
 const anchor=body.actions.find(a=>a.type==='navigate');
 assert.deepEqual({section:anchor.section,month:anchor.month},{section:'home',month:'2026-12'});
 assert.match(anchor.label,/2026-12/);
});

test('known role goes to the model and is never asked back; markdown is stripped',async()=>{
 let seen;
 const provider={complete:async({system})=>{seen=system;return '**За прошлый месяц: 160 часов.**'}};
 const handler=make({provider});
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'я работник, проверь мой кабинет',language:'ru',organizationId:org,section:'home'}))).json();
 assert.match(seen,/role=worker/);assert.match(seen,/cabinet=agency/);
 assert.match(seen,/never ask who the user is/);
 assert.match(seen,/no markdown/);
 assert.equal(body.text.includes('**'),false);
 assert.equal(stripMarkdown('**Часы:** `160` [открыть](https://x)'),'Часы: 160 открыть');
});

test('denied hours read is honest, invents no cause, still anchors',async()=>{
 const handler=make({callInternal:async(_request,path)=>{
  if(path==='/api/worker-enrollment/context')return jsonResponse({state:'verified',applications:[],
   memberships:[{organizationId:org,membershipId:member,name:'Agency',kind:'agency',role:'worker'}]});
  if(path.startsWith('/api/workspace-access/'))return jsonResponse({organization:{id:org,kind:'agency'},membership:{id:member,role:'worker'}});
  return new Response(JSON.stringify({error:'denied'}),{status:403,headers:{'content-type':'application/json'}});
 }});
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'сколько у меня часов за прошлый месяц',language:'ru',organizationId:org,section:'home'}))).json();
 assert.match(body.text,/403/);
 assert.doesNotMatch(body.text,/NFC|метк/i);
 assert.ok(body.actions.some(a=>a.type==='navigate'&&a.month));
});

test('from the company cabinet personal earnings point to the worker cabinet, never a summed zero',async()=>{
 const company='33333333-3333-4333-8333-333333333333';
 const handler=make({now:()=>Date.parse('2027-01-15T10:00:00Z'),
  callInternal:async(_request,path)=>{
   if(path==='/api/worker-enrollment/context')return jsonResponse({state:'verified',applications:[],memberships:[
    {organizationId:company,membershipId:'44444444-4444-4444-8444-444444444444',name:'My Company',kind:'agency',role:'agency_admin'},
    {organizationId:org,membershipId:member,name:'Agency',kind:'agency',role:'worker'}]});
   if(path.startsWith('/api/workspace-access/'))return jsonResponse({organization:{id:company,kind:'agency'},
    membership:{id:'44444444-4444-4444-8444-444444444444',role:'agency_admin'}});
   if(path.startsWith('/api/timecards/'))return jsonResponse({membershipId:'44444444-4444-4444-8444-444444444444',
    role:'agency_admin',scopeMonth:'2026-12',shifts:[]});
   return new Response('{}',{status:404});
  }});
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'Найди сколько я заработал в прошлом месяце, ставка 30 в час netto',language:'ru',
   organizationId:company,section:'home'}))).json();
 assert.match(body.text,/другом вашем кабинете «Agency»/);
 assert.doesNotMatch(body.text,/(^|\D)0 h 00 min/);
 assert.doesNotMatch(body.text,/4800/);
 const anchor=body.actions.find(a=>a.type==='navigate');
 assert.equal(anchor.organizationId,org);assert.equal(anchor.section,'home');assert.equal(anchor.month,'2026-12');
 // Hours in the company cabinet stay the company team total, labelled so.
 const hours=await (await handler(request(ASSISTANT_PATH,
  {message:'сколько часов за прошлый месяц',language:'ru',organizationId:company,section:'home'}))).json();
 assert.match(hours.text,/по кабинету записано/);
});

test('netto quick reply continues the salary question with real month hours',async()=>{
 const handler=make({now:()=>Date.parse('2027-01-15T10:00:00Z')});
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'netto',language:'ru',organizationId:org,section:'home',
   history:[{role:'user',text:'сколько я заработал в прошлом месяце, ставка 30 в час'},
    {role:'assistant',text:'netto или brutto?'}]}))).json();
 assert.match(body.text,/160 h 00 min/);
 assert.match(body.text,/4800,00 zł/);
});
