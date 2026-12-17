import test from 'node:test';
import assert from 'node:assert/strict';
import {createStationaryWeb} from '../tools/nfc-stationary-web/server.mjs';
import {BREAK_PROTOCOL,applyVerifiedBreakChoice,breakChoices,canManageBreakSettings,projectBreakJournal,pageVerifiedBreakJournal} from '../tools/nfc-stationary-web/break-scope.mjs';
const origin='https://timeax.pl',issuer='fixture-nfc';
const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),worksiteId:id(2),cardId:id(3),membershipId:id(4),sessionId:id(5)};
const when=t=>Date.parse('2026-12-17T'+t+':00Z');
const card={...scope,active:true,ownerKind:'agency',worksiteOwnerId:id(6)};
const admin={organizationId:id(1),role:'agency_admin',active:true};
const worker={organizationId:id(1),role:'worker',membershipId:id(4),active:true};
function transition(shift,at,action,cardMode,changes={}){
 const current=when(at);
 return applyVerifiedBreakChoice({scope,offer:{scope,claimedAt:current-500,expiresAt:current+1000,expectedId:shift?.id,expectedRevision:shift?.revision},
  shift,action,at:current,cardMode,shiftId:id(12),...changes});
}
test('legacy keeps start and end only, including a shift open before policy changes',()=>{
 assert.deepEqual(breakChoices(null),['start']);
 const {shift}=transition(null,'06:00','start','legacy');
 assert.deepEqual(breakChoices(shift),['end']);
 assert.equal(transition(shift,'10:00','break-start','track-paid'),undefined);
 const result=transition(shift,'14:00','end','track-paid');
 assert.deepEqual(result.canonical,{grossMinutes:480,paidMinutes:480,breakMinutes:0,breakTreatment:'unpaid',breakStatus:'not-reported'});
});
for(const [mode,paid] of [['track-paid',480],['deduct-unpaid',480]]){
 test(mode+' supports several intervals, including a final open break, and keeps policy for the whole shift',()=>{
  let s=transition(null,'06:00','start',mode).shift;
  assert.deepEqual(breakChoices(s),['end','break-start']);
  s=transition(s,'09:01','break-start','legacy').shift;
  assert.deepEqual(breakChoices(s),['end','break-end']);
  s=transition(s,'09:11','break-end','legacy').shift;
  s=transition(s,'13:44','break-start','legacy').shift;
  const end=transition(s,'14:00','end','legacy');
  assert.equal(end.state,'ended');assert.equal(end.intervals.length,2);
  assert.deepEqual(end.canonical,{grossMinutes:480,paidMinutes:paid,breakMinutes:26,breakTreatment:'paid',breakStatus:'taken'});
 });
}
test('stale choice, other site/session and expired offer never mutate the open shift',()=>{
 const s=transition(null,'06:00','start','track-paid').shift,t=when('10:00');
 const offer={scope,claimedAt:t-600,expiresAt:t+1000,expectedId:s.id,expectedRevision:s.revision};
 const next=transition(s,'10:00','break-start','track-paid',{offer});
 assert.equal(next.state,'break-started');
 assert.equal(transition(next.shift,'10:00','end','track-paid',{offer}),undefined);
 assert.equal(transition(s,'10:00','break-start','track-paid',{offer:{...offer,expiresAt:t}}),undefined);
 assert.equal(transition(s,'10:00','break-start','track-paid',{offer:{...offer,scope:{...scope,sessionId:id(15)}}}),undefined);
 assert.equal(transition(s,'10:00','break-start','track-paid',{offer:{...offer,scope:{...scope,worksiteId:id(16)}}}),undefined);
 assert.equal(transition(s,'05:59','end','track-paid'),undefined);
});
test('journal is card, cabinet, date and role scoped; proof and sessions are never returned',()=>{
 const from=when('06:00'),to=when('14:00'),at=when('09:00');
 const rows=[
  {...scope,at,event:'verified-tap',proof:'discard'},
  {...scope,membershipId:id(8),at,event:'break-start'},
  {...scope,worksiteId:id(7),at,event:'end'},
  {...scope,organizationId:id(8),at,event:'end'},
  {...scope,cardId:id(7),at,event:'end'},
  {...scope,at:to,event:'end'},
 ];
 const manager=projectBreakJournal(rows,{actor:admin,scope,card,from,to});
 assert.deepEqual(manager,[{membershipId:id(4),event:'verified-tap',at},{membershipId:id(8),event:'break-start',at}]);
 assert.deepEqual(projectBreakJournal(rows,{actor:worker,scope,card,from,to}),manager.slice(0,1));
 const foreman={role:'team_leader',active:true,organizationId:id(6),siteId:id(2),visibleMembershipIds:new Set([id(8)]),canViewStationaryJournal:true};
 assert.deepEqual(projectBreakJournal(rows,{actor:foreman,scope,card,from,to}),manager.slice(1));
 assert.equal(projectBreakJournal(rows,{actor:{...foreman,siteId:id(9)},scope,card,from,to}).length,0);
 assert.equal(canManageBreakSettings(foreman,scope,card),false,'viewing a roster does not automatically grant payroll configuration');
 assert.equal(canManageBreakSettings(admin,scope,card),true);
 assert.equal(canManageBreakSettings({...admin,organizationId:id(8)},scope,card),false);
});
test('existing NFC endpoint offers break actions only when the reviewed store opts in and uses same one-use offer',async()=>{
 const now=when('10:00'),exp=now+9000;
 const signed={issuer,role:'worker',emailConfirmed:true,isAnonymous:false,subject:id(9),sessionKey:'a'.repeat(64),dbSessionDigest:'b'.repeat(64),expiresAt:now+60000,isActive:async()=>true};
 const make=async (enabled)=>{
  let seen=0,digest;
  return createStationaryWeb({origin,issuer,enabled:true,policy:'direct-calendar',now:()=>now,resolveSession:async()=>signed,
   verifyTap:async()=>({kind:'sdm-registered-card',cardId:scope.cardId,counter:1,tapDigest:'b'.repeat(64)}),
   store:{policy:'direct-calendar',...(enabled?{breaksProtocol:BREAK_PROTOCOL}:{}),
    async reserve(o){digest=o.offerDigest;return {action:'end',alternative:'break-start',expiresAt:exp}},
    async record(o){if(seen++||o.offerDigest!==digest)return null;return {state:'break-started'}},
   }});
 };
 const send=(handler,path,body)=>handler(new Request(origin+'/api/nfc/stationary-clock/'+path,{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body),
 }));
 const body={tagEntry:'1'.repeat(32)+'.'+'2'.repeat(32)+'.'+'3'.repeat(16)};
 const old=await make(false),a=await (await send(old,'claim',body)).json();
 assert.deepEqual(Object.keys(a),['offer','action','expiresInMs']);
 assert.equal((await send(old,'record',{offer:a.offer,action:'break-start'})).status,400);
 const recent=await make(true),b=await (await send(recent,'claim',body)).json();
 assert.equal(b.action,'end');assert.equal(b.alternative,'break-start');
 const saved=await send(recent,'record',{offer:b.offer,action:'break-start'});
 assert.equal(saved.status,200);assert.deepEqual(await saved.json(),{state:'break-started'});
 assert.equal((await send(recent,'record',{offer:b.offer,action:'break-start'})).status,409);
});

test('overnight break spanning midnight uses elapsed time, not the wall-clock day label',()=>{
 const t=(day,hour)=>Date.parse(day+'T'+hour+':00+01:00');
 const run=(s,at,action)=>applyVerifiedBreakChoice({scope,offer:{scope,claimedAt:at-200,expiresAt:at+2000,expectedId:s?.id,expectedRevision:s?.revision},shift:s,action,at,cardMode:'deduct-unpaid',shiftId:id(12)});
 let s=run(null,t('2026-12-17','22:00'),'start').shift;
 s=run(s,t('2026-12-17','23:55'),'break-start').shift;
 s=run(s,t('2026-12-18','00:10'),'break-end').shift;
 const result=run(s,t('2026-12-18','06:00'),'end');
 assert.equal(result.canonical.grossMinutes,480);
 assert.equal(result.canonical.breakMinutes,15);
 assert.equal(result.canonical.paidMinutes,480);
});

test('existing card settings can change only the verified card revision; old stores do not enable settings',async()=>{
 const {createStationaryAgencyHandler}=await import('../tools/nfc-stationary-web/registry-http.mjs');
 const day='2026-12-17',now=when('10:00'),path='/api/agency-profile/'+scope.organizationId+'/worksite/'+scope.worksiteId+'/stationary-card';
 let config={mode:'legacy',revision:0},journalDay=day,calls=0;
 const build=enabled=>createStationaryAgencyHandler({origin,issuer,now:()=>now,
  resolveManagedSession:async()=>({state:'verified',issuer,emailConfirmed:true,isAnonymous:false,subject:id(9),pushSessionKey:'c'.repeat(64),expiresAt:now+60000}),
  store:{...(enabled?{breaksProtocol:BREAK_PROTOCOL}:{}),begin(){throw Error()},readPending(){throw Error()},verifyCounter(){throw Error()},
   async settings(actor,site,action,input){
    assert.equal(actor.subject,id(9));assert.equal(site.organizationId,id(1));assert.equal(site.worksiteId,id(2));
    if(action==='save-break-mode'){
     calls++;if(input.cardId!==scope.cardId)return null;
     if(input.revision!==config.revision)return {error:'changed'};
     config={mode:input.mode,revision:config.revision+1};
    }
    if(action==='read-break-journal')return {organizationId:id(1),worksiteId:id(2),cardId:scope.cardId,day:journalDay,more:false,
     items:[{membershipId:id(4),name:'Fixture',at:now,event:'verified-tap',secretProof:'not returned'}]};
    return {organizationId:id(1),worksiteId:id(2),mode:'nfc_stationary',cards:[{id:scope.cardId,verifiedAt:new Date(now).toISOString(),journalReady:true,breakConfig:config}]};
   }},
  vault:{seal(){throw Error()},open(){throw Error()}},
 });
 const read=h=>h(new Request(origin+path));
 const post=(h,body)=>h(new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 const save={action:'save-break-mode',cardId:scope.cardId,mode:'track-paid',revision:0};
 const old=build(false),newer=build(true);
 const legacyCard=(await (await read(old)).json()).cards[0];
 assert.equal(legacyCard.breakConfig,undefined);assert.equal(legacyCard.journalReady,undefined);
 assert.equal((await post(old,save)).status,400);
 assert.equal(calls,0);
 const newCard=(await (await read(newer)).json()).cards[0];
 assert.deepEqual(newCard.breakConfig,config);assert.equal(newCard.journalReady,true);
 assert.equal((await post(newer,{...save,cardId:id(45)})).status,403);
 assert.deepEqual((await (await post(newer,save)).json()).cards[0].breakConfig,{mode:'track-paid',revision:1});
 assert.equal((await post(newer,save)).status,409);
 const log={action:'read-break-journal',cardId:scope.cardId,day};
 const events=await (await post(newer,log)).json();
 assert.deepEqual(events.items,[{membershipId:id(4),name:'Fixture',at:now,event:'verified-tap'}]);
 assert.equal((await post(newer,{...log,cardId:id(45)})).status,403);
 journalDay='2026-12-18';
 assert.equal((await post(newer,log)).status,403);
});

test('isolated flow: initial tap, two breaks, final timesheet and private journal are consistent',async()=>{
 let time=when('06:00'),counter=0,mode='deduct-unpaid',open=null;
 const offers=new Map(),journal=[],ledger=[];
 const handler=await createStationaryWeb({origin,issuer,enabled:true,policy:'direct-calendar',now:()=>time,
  resolveSession:async()=>({issuer,role:'worker',emailConfirmed:true,isAnonymous:false,subject:id(9),sessionKey:'a'.repeat(64),dbSessionDigest:'b'.repeat(64),expiresAt:time+60000,isActive:async()=>true}),
  verifyTap:async()=>({kind:'sdm-registered-card',cardId:scope.cardId,counter:++counter,tapDigest:'b'.repeat(64)}),
  store:{policy:'direct-calendar',breaksProtocol:BREAK_PROTOCOL,
   async reserve(o){
    const choices=breakChoices(open),expiresAt=time+9000;
    offers.set(o.offerDigest,{scope,expiresAt,claimedAt:time,expectedId:open?.id,expectedRevision:open?.revision});
    journal.push({...scope,at:time,event:'verified-tap'});
    return {action:choices[0],alternative:choices[1],expiresAt};
   },
   async record(o){
    const offer=offers.get(o.offerDigest);
    if(!offer)return null;
    const result=applyVerifiedBreakChoice({scope,offer,shift:open,action:o.action,at:time,cardMode:mode,shiftId:id(12)});
    if(!result)return null;
    offers.delete(o.offerDigest);open=result.shift;
    journal.push({...scope,at:time,event:o.action});
    if(result.canonical){ledger.push(result.canonical);return {state:result.state,canonicalShiftId:id(16)}}
    return {state:result.state};
   }},
 });
 const send=(path,body)=>handler(new Request(origin+'/api/nfc/stationary-clock/'+path,{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body),
 }));
 const tap=async(at,action)=>{
  time=when(at);
  const c=await send('claim',{tagEntry:'1'.repeat(32)+'.'+'2'.repeat(32)+'.'+'3'.repeat(16)});
  assert.equal(c.status,200);
  const offer=await c.json();assert.ok([offer.action,offer.alternative].includes(action));
  const result=await send('record',{offer:offer.offer,action});assert.equal(result.status,200);
  const replay=await send('record',{offer:offer.offer,action});assert.equal(replay.status,409);
 };
 await tap('06:00','start');mode='track-paid';
 await tap('09:00','break-start');await tap('09:10','break-end');
 await tap('11:00','break-start');await tap('11:15','break-end');
 assert.equal(ledger.length,0);
 await tap('14:00','end');
 assert.deepEqual(ledger,[{grossMinutes:480,paidMinutes:480,breakMinutes:25,breakTreatment:'paid',breakStatus:'taken'}]);
 assert.equal(projectBreakJournal(journal,{actor:admin,scope,card,from:when('06:00'),to:when('14:01')}).length,12);
 assert.equal(offers.size,0);
});

test('included breaks are preserved; only the one approved interval is deducted',()=>{
 const ruleId=id(49);
 let s=transition(null,'06:00','start','deduct-unpaid',{approvedRuleId:ruleId}).shift;
 for(const [a,b] of [['09:00','09:15'],['11:00','11:15']]){
  s=transition(s,a,'break-start','legacy').shift;
  s=transition(s,b,'break-end','legacy').shift;
 }
 const current=when('14:00');
 const offer={scope,claimedAt:current-500,expiresAt:current+1000,expectedId:s.id,expectedRevision:s.revision,
  approvedExclusion:{ruleId,from:when('13:50'),to:when('14:35')}};
 s=transition(s,'14:00','break-start','legacy',{offer}).shift;
 s=transition(s,'14:30','break-end','legacy').shift;
 const result=transition(s,'18:00','end','legacy');
 assert.equal(result.trackedBreakMinutes,60);
 assert.deepEqual(result.canonical,{grossMinutes:720,paidMinutes:690,breakMinutes:30,breakTreatment:'unpaid',breakStatus:'taken'});
 const conflict=transition(s,'18:00','end','legacy',{manualDeductionPresent:true});
 assert.equal(conflict.state,'review-required');
 assert.equal(conflict.canonical,undefined);
});
test('busy single-card day retains morning entries on the next authorized page',()=>{
 const from=when('06:00'),to=when('15:00');
 const rows=Array.from({length:400},(_,n)=>({...scope,id:id(n+1000),membershipId:id(100+Math.floor(n/8)),at:from+Math.floor(n/4)*60000,event:n%2?'start':'verified-tap'}));
 const options={actor:admin,scope,card,from,to};
 const first=pageVerifiedBreakJournal(rows,options),older=pageVerifiedBreakJournal(rows,options,first.next);
 assert.equal(first.items.length,200);assert.equal(older.items.length,200);
 assert.equal(first.items[0].id,id(1399));assert.equal(older.items.at(-1).id,id(1000));
 assert.equal(new Set([...first.items,...older.items].map(r=>r.id)).size,400);
 assert.equal(pageVerifiedBreakJournal(rows,options,{at:from,id:id(9000)}),null);
 assert.equal(pageVerifiedBreakJournal(rows,{...options,scope:{...scope,cardId:id(700)}},first.next),null);
});
