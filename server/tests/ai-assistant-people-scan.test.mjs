import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAssistantHandler,detectIntent,ASSISTANT_PATH} from '../lib/ai-assistant.server.mjs';

const origin='https://timeax.pl';
const org='11111111-1111-4111-8111-111111111111';
const member='22222222-2222-4222-8222-222222222222';
const roman='a1111111-1111-4111-8111-111111111111';
const anna='a2222222-2222-4222-8222-222222222222';
const piotr='a3333333-3333-4333-8333-333333333333';
const site='b1111111-1111-4111-8111-111111111111';
const session={state:'verified',subject:'user-1',isActive:async()=>true};
const request=body=>new Request(origin+ASSISTANT_PATH,{method:'POST',
 headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
const json=value=>new Response(JSON.stringify(value),{status:200,
 headers:{'content-type':'application/json'}});

// January 2027, "today" is 2027-01-02 10:00 UTC (11:00 Warsaw).
// Roman planned Jan 1 (absent, warned) and Jan 2 (no clock-in);
// Anna planned Jan 1 and Jan 2, worked both; Piotr planned Jan 2
// evening (not started yet) and was absent Jan 1 without a plan.
function scanHandler(calls=[],role='agency_admin'){
 return createAssistantHandler({origin,resolveSession:async()=>session,env:{},
  now:()=>Date.parse('2027-01-02T10:00:00Z'),
  callInternal:async(_request,path,body)=>{
   calls.push([path,body]);
   if(path.startsWith('/api/workspace-access/'))
    return json({organization:{id:org,kind:'agency'},membership:{id:member,role}});
   if(path.startsWith('/api/team/')&&path.endsWith('/context'))
    return json({organizationId:org,membershipId:member,role,unread:0,
     sites:[{id:site,name:'Carrier',canPlan:true}],
     recipients:[{id:roman,role:'worker',organizationName:'Agency',organizationId:org,displayName:'Roman Pysanyi',worksiteIds:[site]},
      {id:anna,role:'worker',organizationName:'Agency',organizationId:org,displayName:'Anna Nowak',worksiteIds:[site]}],
     templates:[],
     entries:[
      {id:'e1',kind:'absence',siteId:site,state:'active',revision:1,sender:roman,
       outgoing:false,read:false,recipients:[member],
       payload:{dateFrom:'2027-01-01',dateTo:'2027-01-01',comment:'болею'}},
      {id:'e2',kind:'absence',siteId:site,state:'active',revision:1,sender:piotr,
       outgoing:false,read:false,recipients:[member],
       payload:{dateFrom:'2027-01-01',dateTo:'2027-01-01',comment:'семейные обстоятельства'}}],
     agencySchedule:[
      {id:'p1',siteId:site,localDate:'2027-01-01',startTime:'06:00',endTime:'14:00',recipients:[roman,anna]},
      {id:'p2',siteId:site,localDate:'2027-01-02',startTime:'06:00',endTime:'14:00',recipients:[roman,anna]},
      {id:'p3',siteId:site,localDate:'2027-01-02',startTime:'18:00',endTime:'22:00',recipients:[piotr]}]});
   if(path.startsWith('/api/member-names/'))
    return json({organizationId:org,canEdit:true,workers:[
     {membershipId:roman,organizationId:org,organizationName:'Agency',reference:'1',name:'Roman Pysanyi',revision:1,state:'active'},
     {membershipId:anna,organizationId:org,organizationName:'Agency',reference:'2',name:'Anna Nowak',revision:1,state:'active'},
     {membershipId:piotr,organizationId:org,organizationName:'Agency',reference:'3',name:'Piotr Zieliński',revision:1,state:'active'}]});
   if(path.startsWith('/api/timecards/'))
    return json({membershipId:member,role,worksites:[{id:site,name:'Carrier',manualEntry:true}],
     shifts:[
      {membershipId:anna,worksiteId:site,data:{localDate:'2027-01-01',startTime:'06:00',endTime:'14:00',paidMinutes:480}},
      {membershipId:anna,worksiteId:site,data:{localDate:'2027-01-02',startTime:'06:00',endTime:'14:00',paidMinutes:480}}]});
   if(path.startsWith('/api/factory-timecards/'))
    return json({sites:[{id:site,name:'Carrier',mode:'self'}],
     assignments:[{membershipId:roman,agencyId:org,worksiteId:site,nfc:false},
      {membershipId:anna,agencyId:org,worksiteId:site,nfc:false}],
     shifts:[]});
   if(path.endsWith('/message'))
    return json({id:'m1111111-1111-4111-8111-111111111111',revision:1,state:'active'});
   if(path.endsWith('/create'))
    return json({id:'c1111111-1111-4111-8111-111111111111',revision:1});
   return new Response('{}',{status:404});
  }});
}
const ask=async(handler,message,extra={})=>{
 const response=await handler(request({message,language:'ru',organizationId:org,...extra}));
 assert.equal(response.status,200);
 return response.json();
};

test('people-scan phrases are recognised with slips in four languages',()=>{
 assert.equal(detectIntent('посчитай пропуски Романа'),'people-scan');
 assert.equal(detectIntent('кто сегодня не отметился'),'people-scan');
 assert.equal(detectIntent('у меня кто-то не отметился'),'people-scan');
 assert.equal(detectIntent('кто сегодня был на работе'),'people-scan');
 assert.equal(detectIntent('кто сегодня отсутствовал'),'people-scan');
 assert.equal(detectIntent('у кого больше всего пропусков за месяц'),'people-scan');
 assert.equal(detectIntent('kto dziś się nie odbił'),'people-scan');
 assert.equal(detectIntent('kto ma najwięcej nieobecności'),'people-scan');
 assert.equal(detectIntent('хто сьогодні не відмітився'),'people-scan');
 assert.equal(detectIntent('who was absent today'),'people-scan');
 // Own missed clock-out stays the worker scenario.
 assert.equal(detectIntent('телефон разрядился и я не отметился на конец смены'),'missed-clock');
});

test('absences by name: «посчитай пропуски Романа» counts warned and unwarned with dates',async()=>{
 const body=await ask(scanHandler(),'посчитай пропуски Романа за январь');
 assert.match(body.text,/Пропуски Roman Pysanyi за 2027-01/);
 assert.match(body.text,/без записанной смены — 2/);
 assert.match(body.text,/С предупреждением об отсутствии: 1/);
 assert.match(body.text,/без отметки и без предупреждения: 1/);
 assert.match(body.text,/2027-01-01 06:00–14:00 · Carrier — предупредил об отсутствии \(болею\)/);
 assert.match(body.text,/2027-01-02 06:00–14:00 · Carrier — нет отметки и нет предупреждения/);
 const show=body.actions.find(a=>a.type==='navigate'&&a.autoOpen);
 assert.ok(show);
 assert.deepEqual(show.highlight,['Roman Pysanyi']);
});

test('missed today: list, highlight and solution buttons; message only after confirmation',async()=>{
 const calls=[];
 const handler=scanHandler(calls);
 const body=await ask(handler,'у меня кто-то не отметился');
 assert.match(body.text,/Не отметились 2027-01-02/);
 assert.match(body.text,/Roman Pysanyi: по графику 06:00–14:00 · Carrier/);
 assert.doesNotMatch(body.text,/Anna Nowak: по графику/);
 // Piotr's evening shift has not started: not accused.
 assert.doesNotMatch(body.text,/Piotr Zieliński: по графику/);
 const show=body.actions.find(a=>a.type==='navigate'&&a.autoOpen);
 assert.deepEqual(show.highlight,['Roman Pysanyi']);
 const write=body.actions.find(a=>a.payload?.step==='message');
 const record=body.actions.find(a=>a.payload?.step==='record');
 const absence=body.actions.find(a=>a.payload?.step==='absence');
 const ignore=body.actions.find(a=>a.payload?.step==='ignore');
 assert.ok(write&&record&&absence&&ignore);
 const draft=await ask(handler,write.confirmText,{action:write.payload});
 assert.match(draft.text,/Подготовил сообщение работнику Roman Pysanyi/);
 assert.equal(calls.some(([p])=>p.endsWith('/message')),false);
 const send=draft.actions.find(a=>a.payload?.step==='message-send');
 const sent=await ask(handler,send.confirmText,{action:send.payload});
 assert.match(sent.text,/отправил сообщение работнику Roman Pysanyi/);
 const messageCall=calls.find(([p])=>p.endsWith('/message'));
 assert.deepEqual(messageCall[1].recipients,[roman]);
 const ignored=await ask(handler,ignore.confirmText,{action:ignore.payload});
 assert.match(ignored.text,/игнорирую Roman Pysanyi/);
 const absenceHow=await ask(handler,absence.confirmText,{action:absence.payload});
 assert.match(absenceHow.text,/Отсутствие за работника поставить нельзя/);
});

test('record hours for a missed worker goes through the factory create handler after confirmation',async()=>{
 const calls=[];
 const handler=scanHandler(calls);
 const body=await ask(handler,'кто сегодня не отметился');
 const record=body.actions.find(a=>a.payload?.step==='record');
 const askRecord=await ask(handler,record.confirmText,{action:record.payload});
 assert.match(askRecord.text,/Записать часы работнику Roman Pysanyi за 2027-01-02: 06:00–14:00/);
 assert.equal(calls.some(([p])=>p.endsWith('/create')),false);
 const confirm=askRecord.actions.find(a=>a.payload?.step==='record-send');
 const done=await ask(handler,confirm.confirmText,{action:confirm.payload});
 assert.match(done.text,/записал часы работнику Roman Pysanyi/);
 const create=calls.find(([p])=>p.endsWith('/factory-timecards/'+org+'/create'));
 assert.ok(create);
 assert.equal(create[1].membershipId,roman);
 assert.equal(create[1].worksiteId,site);
});

test('ranking: most missed days in the month, worker button opens their dates',async()=>{
 const handler=scanHandler();
 const body=await ask(handler,'у кого больше всего пропусков за месяц');
 assert.match(body.text,/Больше всего пропусков за 2027-01/);
 assert.match(body.text,/Roman Pysanyi: 2 \(с предупреждением 1, без отметки 1\)/);
 assert.doesNotMatch(body.text,/Anna Nowak: \d/);
 const pick=body.actions.find(a=>a.payload?.kind==='person-pick');
 assert.ok(pick);
 const detail=await ask(handler,pick.confirmText,{action:pick.payload});
 assert.match(detail.text,/Пропуски Roman Pysanyi за 2027-01/);
});

test('day fact: present, absent and no-show are named lists',async()=>{
 const handler=scanHandler();
 const present=await ask(handler,'кто сегодня был на работе');
 assert.match(present.text,/На работе 2027-01-02 были/);
 assert.match(present.text,/Anna Nowak: 06:00–14:00 · 8 h 00 min · Carrier/);
 const absent=await ask(handler,'кто вчера отсутствовал');
 assert.match(absent.text,/Отсутствовали 2027-01-01/);
 assert.match(absent.text,/Roman Pysanyi: 2027-01-01 \(болею\)/);
 assert.match(absent.text,/Piotr Zieliński: 2027-01-01 \(семейные обстоятельства\)/);
 const noShow=await ask(handler,'кто сегодня не вышел по графику');
 assert.match(noShow.text,/Не вышли по графику 2027-01-02/);
 assert.match(noShow.text,/Roman Pysanyi/);
});

test('worker cannot scan other people; own absences only',async()=>{
 const handler=scanHandler([],'worker');
 const denied=await ask(handler,'кто сегодня не отметился');
 assert.match(denied.text,/Сканировать работников я могу в кабинете бригадира/);
});

// --- Payslips walk: rate add/keep/edit, deductions, intervention ---
const worker2='55555555-5555-4555-8555-555555555555';
const source1='66666666-6666-4666-8666-666666666666';
const source2='66666666-6666-4666-8666-666666666667';
const draft1='77777777-7777-4777-8777-777777777777';
const draft2='77777777-7777-4777-8777-777777777778';
function walkHandler(calls=[]){
 // Jan has a saved gross rate and a ready draft with empty
 // deductions; Anna has hours but no rate at all.
 const ctx={organizationId:org,membershipId:member,role:'agency_admin',
  settings:{enabled:true,auto_draft:false,revision:1},
  workers:[{id:worker2},{id:anna}],accountants:[],groups:[],groupAssignments:[],
  rates:[{id:'88888888-8888-4888-8888-888888888888',group_id:null,member_id:worker2,
   effective_on:'2026-12-01',basis:'gross',cents:3000}],
  sources:[
   {kind:'internal',sourceId:source1,agencyId:org,siteId:site,dateFrom:'2026-12-01',
    dateTo:'2026-12-31',siteName:'Carrier',workerKey:worker2,workerName:'Jan Kowalski',
    paidMinutes:9600,rows:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',membershipId:worker2,
     revision:1,data:{localDate:'2026-12-02',startTime:'06:00',endTime:'14:00',paidMinutes:9600}}]},
   {kind:'internal',sourceId:source2,agencyId:org,siteId:site,dateFrom:'2026-12-01',
    dateTo:'2026-12-31',siteName:'Carrier',workerKey:anna,workerName:'Anna Nowak',
    paidMinutes:4800,rows:[{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',membershipId:anna,
     revision:1,data:{localDate:'2026-12-02',startTime:'06:00',endTime:'14:00',paidMinutes:4800}}]}],
  drafts:[{id:draft1,agency_id:org,member_id:worker2,kind:'internal',source_id:source1,
   assignee_id:null,revision:2,calculation:{paidMinutes:9600,grossCents:480000,
    netCents:480000,deductions:[],mode:'saved-rates',amountCents:null,
    rateSnapshot:[{basis:'gross',cents:3000}]}}],
  published:[],issuedSources:[]};
 return createAssistantHandler({origin,resolveSession:async()=>session,env:{},
  now:()=>Date.parse('2027-01-02T10:00:00Z'),
  callInternal:async(_request,path,body)=>{
   calls.push([path,body]);
   if(path.startsWith('/api/workspace-access/'))
    return json({organization:{id:org,kind:'agency'},membership:{id:member,role:'agency_admin'}});
   if(path.endsWith('/payslips/'+org+'/context'))return json(ctx);
   if(path.endsWith('/rate')){
    ctx.rates.push({id:'88888888-8888-4888-8888-888888888889',group_id:null,
     member_id:body.memberId,effective_on:body.effectiveOn,basis:body.basis,cents:body.cents});
    return json({id:'88888888-8888-4888-8888-888888888889'});
   }
   if(path.endsWith('/create'))
    return json({id:body.memberId===anna?draft2:draft1,revision:1,calculation:null});
   if(path.endsWith('/save')){
    const target=ctx.sources.find(s=>s.workerKey===(body.id===draft2?anna:worker2));
    const rate=ctx.rates.filter(r=>r.member_id===target.workerKey).at(-1);
    const gross=Math.round(target.paidMinutes*(rate?.cents??3000)/60);
    const deductions=body.values.deductions??[];
    const deductionCents=deductions.reduce((n,d)=>n+d.cents,0);
    const draft={id:body.id,agency_id:org,member_id:target.workerKey,kind:'internal',
     source_id:target.sourceId,assignee_id:null,revision:body.revision+1,
     calculation:{paidMinutes:target.paidMinutes,grossCents:gross,
      netCents:gross-deductionCents,deductions,mode:body.values.mode,
      amountCents:body.values.amountCents,
      rateSnapshot:rate?[{basis:rate.basis,cents:rate.cents}]:[]}};
    const index=ctx.drafts.findIndex(d=>d.id===body.id);
    if(index>=0)ctx.drafts[index]=draft;else ctx.drafts.push(draft);
    return json(draft);
   }
   if(path.endsWith('/issue'))return json({id:body.id});
   return new Response('{}',{status:404});
  }});
}

test('payslips walk: missing rate step, typed rate saved, then deductions step',async()=>{
 const calls=[];
 const handler=walkHandler(calls);
 const first=await ask(handler,'сделай листки работникам за декабрь');
 assert.match(first.text,/Jan Kowalski/);
 assert.match(first.text,/Anna Nowak: нет сохранённой ставки/);
 assert.match(first.text,/Следующий шаг: Anna Nowak — ставки нет/);
 const show=first.actions.find(a=>a.type==='navigate'&&a.autoOpen&&a.section==='payslips');
 assert.ok(show);
 assert.ok(show.highlight.includes('Anna Nowak'));
 const addRate=first.actions.find(a=>a.payload?.step==='rate-ask');
 assert.ok(addRate);
 const rateAsk=await ask(handler,addRate.confirmText,{action:addRate.payload,state:first.state});
 assert.match(rateAsk.text,/Шаг: Anna Nowak\. Ставки нет/);
 const afterRate=await ask(handler,'32,50 brutto',{state:rateAsk.state});
 assert.match(afterRate.text,/Сохранил ставку Anna Nowak: 32,50 zł brutto/);
 assert.match(afterRate.text,/Anna Nowak: 80 h 00 min → brutto 2 600,00 zł/);
 const rateCall=calls.find(([p])=>p.endsWith('/rate'));
 assert.deepEqual({memberId:rateCall[1].memberId,basis:rateCall[1].basis,cents:rateCall[1].cents},
  {memberId:anna,basis:'gross',cents:3250});
 // Next step is deductions for a brutto worker with empty deductions.
 const dedBtn=afterRate.actions.find(a=>a.payload?.step==='deductions-ask');
 assert.ok(dedBtn);
 const dedAsk=await ask(handler,dedBtn.confirmText,{action:dedBtn.payload,state:afterRate.state});
 assert.match(dedAsk.text,/Шаг: вычеты/);
 const afterDed=await ask(handler,'ZUS 500, PIT 100',{state:dedAsk.state});
 assert.match(afterDed.text,/Сохранил вычеты/);
 assert.match(afterDed.text,/netto 4 200,00 zł|netto 2 000,00 zł/);
 const saveCall=calls.filter(([p])=>p.endsWith('/save')).at(-1);
 assert.deepEqual(saveCall[1].values.deductions,
  [{name:'ZUS',cents:50000},{name:'PIT',cents:10000}]);
});

test('payslips walk: keep existing rate, skip deductions, recheck after manual edit, issue after confirmation',async()=>{
 const calls=[];
 const handler=walkHandler(calls);
 // Give Anna a rate first so the walk reaches rate review.
 const first=await ask(handler,'сделай листки работникам за декабрь');
 const addRate=first.actions.find(a=>a.payload?.step==='rate-ask');
 const rateAsk=await ask(handler,addRate.confirmText,{action:addRate.payload,state:first.state});
 let current=await ask(handler,'30 netto',{state:rateAsk.state});
 assert.match(current.text,/Сохранил ставку Anna Nowak: 30,00 zł netto/);
 // Deductions step for Jan: skip it.
 const skip=current.actions.find(a=>a.payload?.step==='skip-deductions');
 assert.ok(skip);
 current=await ask(handler,skip.confirmText,{action:skip.payload,state:current.state});
 assert.doesNotMatch(current.text,/вычеты не заполнены/);
 // Rate review step: keep Jan's existing rate.
 const keep=current.actions.find(a=>a.payload?.step==='keep-rate');
 assert.ok(keep);
 assert.match(current.text,/ставка уже есть: 30,00 zł brutto/);
 current=await ask(handler,keep.confirmText,{action:keep.payload,state:current.state});
 // Recheck button always available for manual intervention.
 const recheck=current.actions.find(a=>a.payload?.step==='prepare');
 assert.ok(recheck);
 current=await ask(handler,recheck.confirmText,{action:recheck.payload,state:current.state});
 assert.match(current.text,/Отправить Jan Kowalski, Anna Nowak их расчётные листки\?/);
 assert.equal(calls.some(([p])=>p.endsWith('/issue')),false);
 const issue=current.actions.find(a=>a.payload?.step==='issue');
 const done=await ask(handler,issue.confirmText,{action:issue.payload,state:current.state});
 assert.match(done.text,/отправил листки в кабинеты: Jan Kowalski, Anna Nowak/);
});
