import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createSupportRequests,normalizeSupportSnapshot} from '../lib/support-requests.mjs';
import {createAssistantHandler,detectIntent,ASSISTANT_PATH,ASSISTANT_REPORT_PATH} from '../lib/ai-assistant.server.mjs';
import {createAccountAdminHandler} from '../lib/account-admin.mjs';
import {createSupportMailer,DOCUMENTED_SUPPORT_EMAIL} from '../lib/support-mail.mjs';

const origin='https://timeax.pl';
const org='11111111-1111-4111-8111-111111111111';
const account='22222222-2222-4222-8222-222222222222';

test('support store keeps request, role and cabinet, resolves by revision',()=>{
 let now=Date.parse('2027-01-02T05:00:00Z');
 const store=createSupportRequests({now:()=>now});
 const added=store.add({text:'Удалить карту NFC работника',reason:'unsupported',role:'agency_admin',
  kind:'agency',language:'ru',section:'workers',accountId:account,organizationId:org});
 assert.equal(added.state,'open');
 assert.equal(added.at,'2027-01-02T05:00:00.000Z');
 assert.equal(store.counts().open,1);
 assert.equal(store.changeState(added.id,99,'resolved'),'changed');
 assert.equal(store.changeState(added.id,1,'resolved'),'ok');
 const list=store.list();
 assert.equal(list.open,0);assert.equal(list.resolved,1);
 assert.equal(list.requests[0].text,'Удалить карту NFC работника');
 assert.equal(list.requests[0].role,'agency_admin');
 now+=31*24*60*60*1000;
 assert.equal(store.list().requests.length,0);
 assert.equal(normalizeSupportSnapshot({version:1,discarded:0,entries:[{id:'bad'}]}),null);
 assert.equal(store.add({text:'   '}),null);
});

test('assistant honestly refuses an NFC card deletion, asks what to write, shows draft, sends after confirmation',async()=>{
 assert.equal(detectIntent('удали карту nfc у работника'),'unsupported');
 assert.equal(detectIntent('usuń kartę NFC pracownika'),'unsupported');
 assert.equal(detectIntent('удали смену за вчера'),'delete-shift');
 const supportRequests=createSupportRequests({});
 const sentMail=[];
 const supportMailer={recipient:'support@timeax.pl',configured:true,
  async send(input){sentMail.push(input);return {status:'submitted',recipient:'support@timeax.pl'}}};
 const session={state:'verified',subject:account,isActive:async()=>true};
 const handler=createAssistantHandler({origin,resolveSession:async()=>session,env:{},supportRequests,supportMailer,
  callInternal:async(_request,path)=>{
   if(path.startsWith('/api/workspace-access/'))
    return new Response(JSON.stringify({organization:{id:org,kind:'agency'},membership:{role:'agency_admin'}}),{status:200});
   return new Response('{}',{status:404});
  }});
 const ask=body=>handler(new Request(origin+ASSISTANT_PATH,{method:'POST',
  headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}))
  .then(r=>r.json());
 const diagnostics=[{kind:'info',label:'device.iphone.safari',ms:null,at:'2027-01-02T05:00:00.000Z'},
  {kind:'error',label:'read.failed.denied',ms:1200,at:'2027-01-02T05:00:00.000Z',status:403}];
 const body=await ask({message:'удали карту nfc у работника',language:'ru',organizationId:org,section:'workers',diagnostics});
 assert.match(body.text,/сам я это сделать не могу/);
 assert.match(body.text,/Что написать разработчику\?/);
 assert.match(body.text,/удали карту nfc у работника/);
 assert.equal(body.actions.length,0);
 assert.ok(body.state);
 // Nothing is sent before the user writes and confirms.
 assert.equal(supportRequests.counts().open,0);
 assert.equal(sentMail.length,0);
 const draft=await ask({message:'карта потеряна, работник Иван',language:'ru',organizationId:org,
  section:'workers',diagnostics,state:body.state});
 assert.match(draft.text,/Вот готовый текст обращения/);
 assert.match(draft.text,/удали карту nfc у работника/);
 assert.match(draft.text,/Дополнение: карта потеряна, работник Иван/);
 assert.match(draft.text,/Где искать проблему/);
 assert.match(draft.text,/Раздел\/экран: workers/);
 assert.match(draft.text,/Роль\/кабинет: agency_admin \/ agency/);
 assert.match(draft.text,/read\.failed\.denied 403/);
 assert.match(draft.text,/Устройство\/браузер: iphone\.safari/);
 assert.match(draft.text,/Язык: ru/);
 const confirm=draft.actions.find(a=>a.payload?.kind==='support-send');
 assert.equal(confirm.label,'Отправить в техподдержку');
 assert.equal(supportRequests.counts().open,0);
 assert.equal(sentMail.length,0);
 const done=await ask({message:confirm.confirmText,language:'ru',organizationId:org,section:'workers',
  diagnostics,state:draft.state,action:confirm.payload});
 assert.match(done.text,/сохранено в админке Timeax и продублировано письмом на почту разработчика support@timeax\.pl/);
 const [request]=supportRequests.list().requests;
 assert.match(request.text,/удали карту nfc у работника/);
 assert.match(request.text,/Где искать проблему/);
 assert.equal(request.reason,'unsupported');
 assert.equal(request.role,'agency_admin');
 assert.equal(request.kind,'agency');
 assert.equal(request.accountId,account);
 assert.equal(sentMail.length,1);
 assert.equal(sentMail[0].deliveryId,request.id);
 assert.match(sentMail[0].text,/карта потеряна/);
});

test('unknown request offers support instead of only sections',async()=>{
 const session={state:'verified',subject:account,isActive:async()=>true};
 const handler=createAssistantHandler({origin,resolveSession:async()=>session,env:{},
  callInternal:async(_request,path)=>{
   if(path.startsWith('/api/workspace-access/'))
    return new Response(JSON.stringify({organization:{id:org,kind:'agency'},membership:{role:'worker'}}),{status:200});
   return new Response('{}',{status:404});
  }});
 const body=await (await handler(new Request(origin+ASSISTANT_PATH,{method:'POST',
  headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({message:'сделай что-нибудь волшебное',language:'ru',organizationId:org,section:'home'})}))).json();
 const action=body.actions.find(a=>a.type==='report');
 assert.equal(action?.label,'Отправить в техподдержку');
 assert.equal(action.payload.reason,'unknown');
});

test('asking to contact the developer asks what to write and honestly reports admin-only when mail is not configured',async()=>{
 for(const phrase of [
  'Мне надо связаться с разработчиком','связаться с техподдержкой','связаться с поддержкой',
  'написать разработчику','напиши разработчеку','техподержка','мне нужна поддержка',
  'Chcę się skontaktować z programistą','napisać do wsparcia','kontakt z pomocą techniczną',
  'napisz do programiscty','Мені треба звʼязатися з розробником','написати розробнику',
  'звязатися з техпідтримкою','напиши розробнеку','I need to contact the developer',
  'write to support','talk to tech support','contakt developer'])
  assert.equal(detectIntent(phrase),'support-contact',phrase);
 assert.equal(detectIntent('напиши сообщение агентству'),'message');
 assert.equal(detectIntent('сообщить об отсутствии'),'absence');
 const supportRequests=createSupportRequests({});
 const session={state:'verified',subject:account,isActive:async()=>true};
 let modelCalls=0;
 const handler=createAssistantHandler({origin,resolveSession:async()=>session,env:{},supportRequests,
  provider:{complete:async()=>{modelCalls++;return '{"tool":"navigate","params":{"section":"home"}}';}},
  callInternal:async(_request,path)=>{
   if(path.startsWith('/api/workspace-access/'))
    return new Response(JSON.stringify({organization:{id:org,kind:'agency'},membership:{role:'worker'}}),{status:200});
   return new Response('{}',{status:404});
  }});
 const ask=body=>handler(new Request(origin+ASSISTANT_PATH,{method:'POST',
  headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)})).then(r=>r.json());
 const body=await ask({message:'Мне надо связаться с разработчиком',language:'ru',organizationId:org,section:'home'});
 assert.match(body.text,/Что написать разработчику\?/);
 assert.equal(body.actions.length,0);
 // The router model now gets its chance first, but an explicit
 // developer request is never downgraded to navigation/message:
 // the guard keeps the support flow even when the model says navigate.
 assert.equal(modelCalls,1);
 assert.equal(supportRequests.counts().open,0);
 const draft=await ask({message:'не открывается календарь смен',language:'ru',organizationId:org,
  section:'home',state:body.state});
 assert.match(draft.text,/Вот готовый текст обращения/);
 assert.match(draft.text,/не открывается календарь смен/);
 assert.equal(supportRequests.counts().open,0);
 const done=await ask({message:'да',language:'ru',organizationId:org,section:'home',state:draft.state});
 // No mailer configured in this env: saved in admin, email honestly not sent.
 assert.match(done.text,/сохранено в админке Timeax\. Письмо на почту разработчика no-reply@timeax\.pl не ушло: почтовая отправка не настроена/);
 const [request]=supportRequests.list().requests;
 assert.match(request.text,/не открывается календарь смен/);
 assert.equal(request.reason,'contact');
 assert.equal(request.role,'worker');
 assert.equal(request.kind,'agency');
 assert.equal(request.accountId,account);
});

test('loading problem offers support and the draft carries where to look',async()=>{
 const supportRequests=createSupportRequests({});
 const session={state:'verified',subject:account,isActive:async()=>true};
 const handler=createAssistantHandler({origin,resolveSession:async()=>session,env:{},supportRequests,
  callInternal:async(_request,path)=>{
   if(path.startsWith('/api/workspace-access/'))
    return new Response(JSON.stringify({organization:{id:org,kind:'agency'},membership:{role:'worker'}}),{status:200});
   return new Response('{}',{status:404});
  }});
 const ask=body=>handler(new Request(origin+ASSISTANT_PATH,{method:'POST',
  headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)})).then(r=>r.json());
 const diagnostics=[{kind:'info',label:'device.android.chrome',ms:null,at:'2027-01-02T05:00:00.000Z'},
  {kind:'error',label:'read.failed.timeout',ms:8500,at:'2027-01-02T05:00:00.000Z',status:503}];
 const body=await ask({message:'часы не загрузились, прочерки',language:'ru',organizationId:org,
  section:'home',diagnostics});
 assert.match(body.text,/Обратиться в поддержку\?/);
 const action=body.actions.find(a=>a.type==='report');
 assert.equal(action.label,'Отправить в техподдержку');
 assert.equal(action.payload.reason,'loading');
 const askBody=await ask({message:action.label,language:'ru',organizationId:org,section:'home',
  diagnostics,action:{kind:'support-compose',reason:action.payload.reason,text:action.payload.text}});
 assert.match(askBody.text,/Что написать разработчику\?/);
 const draft=await ask({message:'открыл мой кабинет утром',language:'ru',organizationId:org,
  section:'home',diagnostics,state:askBody.state});
 assert.match(draft.text,/Что делал пользователь: часы не загрузились, прочерки/);
 assert.match(draft.text,/read\.failed\.timeout 503/);
 assert.match(draft.text,/android\.chrome/);
 assert.equal(supportRequests.counts().open,0);
});

test('support mailer reuses Resend config, documented recipient by default, override wins',async()=>{
 const calls=[];
 const fetchImpl=async(url,options)=>{calls.push([url,options]);
  return new Response('{}',{status:200})};
 const env={TIMEAX_WORKER_INVITE_MAIL_ENABLED:'1',
  TIMEAX_WORKER_INVITE_RESEND_API_KEY:'re_synthetic_not_a_real_key',
  TIMEAX_WORKER_INVITE_MAIL_FROM:'no-reply@timeax.pl'};
 const mailer=createSupportMailer({env,fetchImpl});
 assert.equal(mailer.recipient,DOCUMENTED_SUPPORT_EMAIL);
 assert.equal(mailer.configured,true);
 const id='33333333-3333-4333-8333-333333333333';
 const sent=await mailer.send({deliveryId:id,text:'не работает календарь',reason:'loading',
  role:'worker',kind:'agency',language:'ru',section:'home',at:'2027-01-02T05:00:00.000Z'});
 assert.equal(sent.status,'submitted');
 const payload=JSON.parse(calls[0][1].body);
 assert.deepEqual(payload.to,[DOCUMENTED_SUPPORT_EMAIL]);
 assert.match(payload.text,/не работает календарь/);
 assert.match(payload.text,/Обращения в техподдержку/);
 const override=createSupportMailer({env:{...env,TIMEAX_SUPPORT_EMAIL:'roman@timeax.pl'},fetchImpl});
 assert.equal(override.recipient,'roman@timeax.pl');
 const off=createSupportMailer({env:{},fetchImpl});
 assert.equal(off.configured,false);
 assert.equal((await off.send({deliveryId:id,text:'x'})).status,'not-configured');
 assert.equal(calls.length,1);
});

test('admin lists support requests, resolves them and shows health counts',async()=>{
 const token='a'.repeat(43);
 const keySha=createHash('sha256').update(token).digest('hex');
 const supportRequests=createSupportRequests({});
 const added=supportRequests.add({text:'Удалить карту NFC',reason:'unsupported',role:'worker',kind:'agency',accountId:account});
 const summary={accounts:3,verifiedAccounts:3,agencies:1,factories:0,newAgencies30d:0};
 const handler=createAccountAdminHandler({origin,keySha,revoked:()=>{},supportRequests,
  incidents:{list:()=>({storage:'process',open:2,resolved:1,incidents:[]})},
  lane:{async query(){return {rows:[{result:summary}]}}}});
 const send=v=>handler(new Request(origin+'/api/timeax/account-admin',{method:'POST',
  headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(v)}));
 const overview=await (await send({action:'summary'})).json();
 assert.equal(overview.supportOpen,1);
 assert.equal(overview.incidentsOpen,2);
 const list=await (await send({action:'support-requests'})).json();
 assert.equal(list.requests[0].id,added.id);
 const resolved=await (await send({action:'support-request-state',id:added.id,revision:1,state:'resolved'})).json();
 assert.equal(resolved.open,0);assert.equal(resolved.resolved,1);
 assert.equal((await send({action:'support-request-state',id:added.id,revision:1,state:'open'})).status,409);
});
