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


const worker2='55555555-5555-4555-8555-555555555555';
const source1='66666666-6666-4666-8666-666666666666';
const draft1='77777777-7777-4777-8777-777777777777';
function payslipContext(){
 return {organizationId:org,membershipId:member,role:'agency_admin',settings:{enabled:true,auto_draft:false,revision:1},
  workers:[{id:worker2}],accountants:[],groups:[],groupAssignments:[],
  rates:[{id:'88888888-8888-4888-8888-888888888888',group_id:null,member_id:worker2,effective_on:'2026-12-01',basis:'net',cents:2400}],
  sources:[{kind:'internal',sourceId:source1,agencyId:org,siteId:'99999999-9999-4999-8999-999999999999',
   dateFrom:'2026-12-01',dateTo:'2026-12-31',siteName:'Carrier',workerKey:worker2,workerName:'Jan Kowalski',
   paidMinutes:9600,rows:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',membershipId:worker2,revision:1,
    data:{localDate:'2026-12-02',startTime:'06:00',endTime:'14:00',paidMinutes:9600}}]}],
  drafts:[],published:[],issuedSources:[]};
}

function make(options={}){
 return createAssistantHandler({origin,resolveSession:async()=>session,env:{},
  callInternal:async(_request,path)=>{
   if(path==='/api/worker-enrollment/context')return jsonResponse({state:'verified',applications:[],
    memberships:[{organizationId:org,membershipId:member,name:'Agency',kind:'agency',role:'worker'}]});
   if(path.startsWith('/api/timecards/'))return jsonResponse({membershipId:member,monthTotals:{recorded:9600},
    shifts:[{membershipId:member,data:{paidMinutes:9600}}]});
   if(path.startsWith('/api/factory-timecards/'))return jsonResponse({membershipId:member,role:'worker',scopeMonth:'2026-12',monthTotals:{recorded:0},shifts:[]});
   if(path.startsWith('/api/payslips/'))return jsonResponse(payslipContext());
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
 assert.match(body.text,/Расчётные листки/);
 assert.doesNotMatch(body.text,/таймкарт/i);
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

test('worker hours combine internal and factory sources like the calendar (93:29, 19 shifts)',async()=>{
 const handler=make({now:()=>Date.parse('2027-01-15T10:00:00Z'),
  callInternal:async(_request,path)=>{
   if(path==='/api/worker-enrollment/context')return jsonResponse({state:'verified',applications:[],
    memberships:[{organizationId:org,membershipId:member,name:'BUD TECH',kind:'agency',role:'worker'}]});
   if(path.startsWith('/api/workspace-access/'))return jsonResponse({organization:{id:org,kind:'agency'},membership:{id:member,role:'worker'}});
   if(path.startsWith('/api/timecards/'))return jsonResponse({membershipId:member,role:'worker',scopeMonth:'2026-12',
    monthTotals:{recorded:0},shifts:[]});
   if(path.startsWith('/api/factory-timecards/')){
    // 19 factory shifts totalling 93:29 = 5609 minutes, as in the cabinet.
    const shifts=Array.from({length:19},(_,i)=>({membership_id:member,agency_id:org,sent:true,state:'ready',source:'attendance',
     data:{localDate:'2026-12-'+String(i+1).padStart(2,'0'),startTime:'06:00',endTime:'11:00',paidMinutes:i===0?309:294}}));
    // 309 + 18*294 = 5601; adjust first row to reach exactly 5609.
    shifts[0].data.paidMinutes=317;
    return jsonResponse({membershipId:member,role:'worker',scopeMonth:'2026-12',
     monthTotals:{recorded:5609},shifts});
   }
   return new Response('{}',{status:404});
  }});
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'Не могу найти часы за прошлый месяц',language:'ru',organizationId:org,section:'home'}))).json();
 assert.match(body.text,/93 h 29 min/);
 assert.match(body.text,/19 смен/);
 assert.doesNotMatch(body.text,/0 часов|0 смен/);
});

test('payslip scenario prepares drafts itself and issues only after explicit confirmation',async()=>{
 const calls=[];
 let draft=null,issued=false;
 const handler=make({now:()=>Date.parse('2027-01-15T10:00:00Z'),
  callInternal:async(_request,path,body)=>{
   calls.push(path.split('/').at(-1));
   if(path.startsWith('/api/workspace-access/'))return jsonResponse({organization:{id:org,kind:'agency'},membership:{id:member,role:'agency_admin'}});
   if(path.endsWith('/payslips/'+org+'/context')){
    const ctx=payslipContext();
    ctx.drafts=draft?[draft]:[];
    if(issued)ctx.issuedSources=[{kind:'internal',sourceId:source1,workerKey:worker2}];
    return jsonResponse(ctx);
   }
   if(path.endsWith('/create')){
    draft={id:draft1,agency_id:org,member_id:worker2,kind:'internal',source_id:source1,
     source:payslipContext().sources[0],source_sha256:'x',rate_snapshot:[],assignee_id:null,calculation:null,revision:1};
    return jsonResponse(draft);
   }
   if(path.endsWith('/save')){
    assert.equal(body.values.mode,'saved-rates');
    draft={...draft,revision:2,calculation:{mode:'saved-rates',amountCents:null,knownNetCents:null,
     deductions:[],note:body.values.note,paidMinutes:9600,grossCents:384000,netCents:384000,deductionCents:0}};
    return jsonResponse(draft);
   }
   if(path.endsWith('/issue')){
    assert.equal(body.confirmed,true);
    issued=true;
    return jsonResponse({id:draft1});
   }
   return new Response('{}',{status:404});
  }});
 const body=await (await handler(request(ASSISTANT_PATH,
  {message:'помоги отправить расчетные листки работникам',language:'ru',organizationId:org,section:'home'}))).json();
 // Prepared automatically, state shown with figures, real UI labels, anchors.
 assert.ok(calls.includes('create')&&calls.includes('save'),calls.join(','));
 assert.equal(calls.includes('issue'),false);
 assert.match(body.text,/Расчётные листки/);
 assert.match(body.text,/Jan Kowalski/);
 assert.match(body.text,/3840,00 zł/);
 assert.doesNotMatch(body.text,/таймкарт/i);
 assert.doesNotMatch(body.text,/сначала проверьте и сохраните/i);
 const confirm=body.actions.find(a=>a.type==='confirm');
 assert.ok(confirm&&/Выдать 1/.test(confirm.label));
 assert.ok(body.actions.some(a=>a.type==='navigate'&&a.section==='payslips'&&a.month==='2026-12'
  &&/Расчётные листки/.test(a.label)));
 assert.ok(body.actions.some(a=>a.type==='navigate'&&a.section==='timecards'&&/Учёт времени/.test(a.label)));
 // Explicit confirmation issues through the same handler.
 const done=await (await handler(request(ASSISTANT_PATH,
  {message:confirm.confirmText,language:'ru',organizationId:org,section:'payslips'}))).json();
 assert.equal(calls.filter(c=>c==='issue').length,1);
 assert.match(done.text,/выдал за 2026-12 листков: 1/);
});

test('absence tomorrow: recipient choice, confirmation gate, then existing team handler',async()=>{
 const leader='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 const agency='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const site='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const calls=[];
 const handler=make({now:()=>Date.parse('2027-01-01T10:00:00Z'),
  callInternal:async(_request,path,body)=>{
   calls.push([path,body]);
   if(path.startsWith('/api/workspace-access/'))return jsonResponse({organization:{id:org,kind:'agency'},membership:{id:member,role:'worker'}});
   if(path.endsWith('/context'))return jsonResponse({organizationId:org,membershipId:member,role:'worker',
    sites:[{id:site,name:'Carrier',canPlan:true}],absenceRecipientChoice:true,
    absenceRecipients:{[site]:[
     {id:leader,role:'team_leader',name:'Piotr',organizationName:'Carrier'},
     {id:agency,role:'agency_admin',name:null,organizationName:'BUD TECH'}]}});
   if(path.endsWith('/absence')){
    assert.equal(body.siteId,site);
    assert.deepEqual(body.recipients,[leader]);
    assert.deepEqual(body.payload,{dateFrom:'2027-01-02',dateTo:'2027-01-02'});
    return jsonResponse({id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',revision:1,state:'active'});
   }
   return new Response('{}',{status:404});
  }});
 const ask=await (await handler(request(ASSISTANT_PATH,
  {message:'Завтра выходной хочу взять, надо предупредить что меня не будет',language:'ru',organizationId:org,section:'home'}))).json();
 assert.match(ask.text,/2027-01-02/);
 assert.match(ask.text,/Кому отправить/);
 assert.doesNotMatch(ask.text,/зайдите|Отгул/i);
 assert.equal(calls.some(([p])=>p.endsWith('/absence')),false);
 const pick=ask.actions.find(a=>a.type==='confirm'&&/Piotr/.test(a.label));
 assert.ok(pick);
 const summary=await (await handler(request(ASSISTANT_PATH,
  {message:pick.confirmText,language:'ru',organizationId:org,section:'home'}))).json();
 assert.match(summary.text,/Меня не будет 2027-01-02/);
 assert.equal(calls.some(([p])=>p.endsWith('/absence')),false);
 const send=summary.actions.find(a=>a.type==='confirm'&&a.label==='Отправить');
 assert.ok(send);
 const done=await (await handler(request(ASSISTANT_PATH,
  {message:send.confirmText,language:'ru',organizationId:org,section:'home'}))).json();
 assert.equal(calls.filter(([p])=>p.endsWith('/absence')).length,1);
 assert.match(done.text,/предупредил об отсутствии 2027-01-02/);
 assert.match(done.text,/Piotr/);
});
