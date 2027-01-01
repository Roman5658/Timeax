import test from 'node:test';
import assert from 'node:assert/strict';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createTimecardsHandler} from '../lib/timecards.server.mjs';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';
import {workerCalendarMonthTotals} from '../lib/worker-calendar-month.mjs';
import {workerCalendarRecords,workerCalendarTotals} from '../../src/hosted/worker-calendar-data.ts';
const id=n=>'73000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),member=id(2),other=id(3),site=id(4),month='2026-12',origin='https://timeax.example.test';
const actor={state:'verified',issuer:ISSUER,subject:'fixture',emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+1e6,isActive:async()=>true,workspaceRole:'worker',workspaceMembershipId:member};
const row=(n,date='2026-12-01',extra={})=>({id:id(n+10),membershipId:member,worksiteId:site,worksiteName:'Fixture',revision:1,state:'recorded',data:{localDate:date,startTime:'06:00',endTime:'14:00',paidMinutes:480},...extra});
const factory=(n,extra={})=>({id:id(n+100),membership_id:member,agency_id:org,worksite_id:site,source:'self',state:'ready',sent:false,revision:1,data:row(n).data,...extra});
const internal={organizationId:org,membershipId:member,role:'worker',archive:[],worksites:[{id:site,manualEntry:true}],shifts:[row(1),row(2,'2026-11-30')],reviewRequests:[{day:'2026-12-05',state:'pending',workerResponse:'waiting'},{day:'2026-11-30',state:'pending',workerResponse:'waiting'}]};
const req=(lane,path)=>new Request(origin+'/api/'+lane+'/'+org+'/'+path);
test('internal selected-month legacy bridge filters exact rows, returns full monthly totals, validates input and membership',async()=>{
 const calls=[];const handler=createTimecardsHandler({origin,resolveSession:async()=>actor,store:{invoke:async(_actor,action,input)=>{calls.push([action,input]);return internal}}});
 const r=await handler(req('timecards','context-live?month='+month));assert.equal(r.status,200);const body=await r.json();assert.equal(body.scopeMonth,month);assert.equal(body.shifts.length,1);assert.equal(body.reviewRequests.length,1);assert.deepEqual(body.monthTotals,{recorded:480,pending:1,disputed:0,shifts:1});assert.deepEqual(calls, [['context-live',{organizationId:org,month}]]);
 for(const suffix of ['context-live?month=2026-13','context-live?month=2026-12&member='+other,'context-live?month=2026-12&month=2026-11','context?month=2026-12'])assert.ok([400,404].includes((await handler(req('timecards',suffix))).status));
 assert.equal(calls.length,1);
 const wrong=createTimecardsHandler({origin,resolveSession:async()=>actor,store:{invoke:async()=>({...internal,membershipId:other})}});assert.equal((await wrong(req('timecards','context-live?month='+month))).status,503);
 const incomplete=createTimecardsHandler({origin,resolveSession:async()=>actor,store:{invoke:async()=>({...internal,scopeMonth:month})}});assert.equal((await incomplete(req('timecards','context-live?month='+month))).status,503);
});
test('worker-specific factory query does not open agency-month or allow other membership; fallback only known app-first error',async()=>{
 const old={organizationId:org,membershipId:member,role:'worker',archive:[],scopeMonth:null,archiveOmitted:false,shifts:[factory(1),factory(2,{data:row(2,'2026-11-30').data})]};
 const calls=[];const handler=createFactoryTimecardsHandler({origin,resolveSession:async()=>actor,store:{invoke:async(_actor,action,input)=>{calls.push([action,input]);if(input.month)throw Object.assign(Error('Monthly report unavailable'),{code:'42501'});return old}}});
 assert.equal((await handler(req('factory-timecards','context?month='+month))).status,403);
 const r=await handler(req('factory-timecards','context?workerMonth='+month));assert.equal(r.status,200);const body=await r.json();assert.equal(body.scopeMonth,month);assert.equal(body.shifts.length,1);assert.deepEqual(body.monthTotals,{recorded:480,pending:0,disputed:0,shifts:1});
 assert.deepEqual(calls,[['context',{organizationId:org,month}],['context',{organizationId:org}]]);
 const agency=createFactoryTimecardsHandler({origin,resolveSession:async()=>({...actor,workspaceRole:'agency_admin'}),store:{invoke:async()=>assert.fail('wrong role')}});assert.equal((await agency(req('factory-timecards','context?workerMonth='+month))).status,403);
 const denied=createFactoryTimecardsHandler({origin,resolveSession:async()=>actor,store:{invoke:async()=>{throw Object.assign(Error('Other ACL denial'),{code:'42501'})}}});assert.equal((await denied(req('factory-timecards','context?workerMonth='+month))).status,403);
});
test('server summary equals former calendar semantics incl. provisional, NFC pending, sent, disputed, confirmation and all 21 rows',()=>{
 const rows=[factory(1),factory(2,{sent:true,state:'needs-confirmation'}),factory(3,{state:'needs-confirmation'}),factory(4,{state:'disputed'}),factory(5,{state:'needs-review',tentative:true}),factory(6,{state:'needs-review',data:{...row(6).data,nfcPresence:'pending'}}),...Array.from({length:15},(_,i)=>factory(i+7))];
 const context={organizationId:org,membershipId:member,role:'worker',archive:[],shifts:rows,sites:[{id:site,name:'Fixture'}],assignments:[]};
 const records=workerCalendarRecords({organizationId:org,membershipId:member,factory:context});
 const old=workerCalendarTotals(records.shifts);
 const actual=workerCalendarMonthTotals('factory',context,month);
 assert.deepEqual(actual,{recorded:old.recorded,pending:records.shifts.filter(r=>r.status==='needs-confirmation').length,disputed:records.shifts.filter(r=>r.status==='disputed').length,shifts:21});
 assert.equal(workerCalendarMonthTotals('factory',{...context,shifts:[factory(1,{membership_id:other})]},month),undefined);
});

test('factory-owned workers cannot turn the SQL role denial into a legacy month fallback',async()=>{
 const handler=createFactoryTimecardsHandler({origin,resolveSession:async()=>({...actor,workspaceOrganizationKind:'factory'}),store:{invoke:async()=>assert.fail('wrong organization kind must not query')}});
 assert.equal((await handler(req('factory-timecards','context?workerMonth='+month))).status,403);
});

test('cabinet owner context-live denied by RPC falls back to plain context',async()=>{
 const owner={...actor,workspaceRole:'agency_admin'};
 const calls=[];const handler=createTimecardsHandler({origin,resolveSession:async()=>owner,store:{invoke:async(_a,action)=>{calls.push(action);
  if(action==='context-live')throw Object.assign(Error('Agency administrator required'),{code:'42501'});
  return {...internal,role:'agency_admin'}}}});
 const r=await handler(req('timecards','context-live?month='+month));assert.equal(r.status,200);
 const body=await r.json();assert.equal(body.scopeMonth,month);assert.equal(body.shifts.length,1);assert.deepEqual(calls,['context-live','context']);
});
