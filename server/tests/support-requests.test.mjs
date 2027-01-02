import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createSupportRequests,normalizeSupportSnapshot} from '../lib/support-requests.mjs';
import {createAssistantHandler,detectIntent,ASSISTANT_PATH,ASSISTANT_REPORT_PATH} from '../lib/ai-assistant.server.mjs';
import {createAccountAdminHandler} from '../lib/account-admin.mjs';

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

test('assistant honestly refuses an NFC card deletion and offers support',async()=>{
 assert.equal(detectIntent('удали карту nfc у работника'),'unsupported');
 assert.equal(detectIntent('usuń kartę NFC pracownika'),'unsupported');
 assert.equal(detectIntent('удали смену за вчера'),'delete-shift');
 const supportRequests=createSupportRequests({});
 const session={state:'verified',subject:account,isActive:async()=>true};
 const handler=createAssistantHandler({origin,resolveSession:async()=>session,env:{},supportRequests,
  callInternal:async(_request,path)=>{
   if(path.startsWith('/api/workspace-access/'))
    return new Response(JSON.stringify({organization:{id:org,kind:'agency'},membership:{role:'agency_admin'}}),{status:200});
   return new Response('{}',{status:404});
  }});
 const ask=body=>handler(new Request(origin+ASSISTANT_PATH,{method:'POST',
  headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}));
 const body=await (await ask({message:'удали карту nfc у работника',language:'ru',organizationId:org,section:'workers'})).json();
 assert.match(body.text,/сам я это сделать не могу/);
 const action=body.actions.find(a=>a.type==='report');
 assert.equal(action.label,'Отправить в техподдержку');
 assert.equal(action.payload.reason,'unsupported');
 // Nothing is sent until the user confirms with the button.
 assert.equal(supportRequests.counts().open,0);
 const sent=await handler(new Request(origin+ASSISTANT_REPORT_PATH,{method:'POST',
  headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({note:action.payload.text,reason:action.payload.reason,role:'agency_admin',
   kind:'agency',language:'ru',organizationId:org,section:'workers'})}));
 assert.equal(sent.status,200);
 assert.equal((await sent.json()).stored,true);
 const [request]=supportRequests.list().requests;
 assert.equal(request.text,'удали карту nfc у работника');
 assert.equal(request.role,'agency_admin');
 assert.equal(request.kind,'agency');
 assert.equal(request.accountId,account);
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

test('asking to contact the developer offers support at once, no section opens',async()=>{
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
 const body=await (await handler(new Request(origin+ASSISTANT_PATH,{method:'POST',
  headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({message:'Мне надо связаться с разработчиком',language:'ru',organizationId:org,section:'home'})}))).json();
 assert.match(body.text,/отправить ваш запрос в техподдержку разработчику Роману/);
 assert.equal(body.actions.length,1);
 assert.equal(body.actions[0].type,'report');
 assert.equal(body.actions[0].label,'Отправить в техподдержку');
 assert.equal(body.actions[0].payload.reason,'contact');
 assert.equal(body.actions.some(a=>a.type==='navigate'),false);
 assert.equal(modelCalls,0);
 // Nothing reaches the admin inbox until the user confirms.
 assert.equal(supportRequests.counts().open,0);
 const sent=await handler(new Request(origin+ASSISTANT_REPORT_PATH,{method:'POST',
  headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({note:body.actions[0].payload.text,reason:body.actions[0].payload.reason,
   role:'worker',kind:'agency',language:'ru',organizationId:org,section:'home'})}));
 assert.equal(sent.status,200);
 assert.equal((await sent.json()).stored,true);
 const [request]=supportRequests.list().requests;
 assert.equal(request.text,'Мне надо связаться с разработчиком');
 assert.equal(request.reason,'contact');
 assert.equal(request.role,'worker');
 assert.equal(request.kind,'agency');
 assert.equal(request.accountId,account);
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
