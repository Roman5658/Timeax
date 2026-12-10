import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';
import {factoryContextQuery,factoryReceiptHistoryQuery} from '../lib/factory-receipt-history.server.mjs';
import {parseFactoryReceiptHistoryPage} from '../../src/hosted/factory-receipt-history.ts';

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),member=id(2),worksite=id(3),factory=id(4),other=id(5),dateFrom='2026-12-01',dateTo='2026-12-31',createdAt='2026-12-12T13:00:00.123456+00:00';
const origin='https://timeax.example.test',url=(suffix)=>origin+'/api/factory-timecards/'+org+'/'+suffix;
const validSession={state:'verified',issuer:ISSUER,subject:'fixture',emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+10000,isActive:async()=>true};
const records=Array.from({length:10},(_,i)=>({id:id(20-i),agencyId:org,factoryId:factory,worksiteId:worksite,worksiteName:'Fixture worksite',agencyName:'Fixture agency',factoryName:'Fixture factory',
 paidMinutes:480,dateFrom,dateTo,createdAt,agencyApproval:i===5?'pending':'approved',needsReconciliation:i===5}));
const {id:last,dateTo:end,createdAt:stamp}=records.at(-1),next={id:last,dateTo:end,createdAt:stamp};
const result={organizationId:org,membershipId:member,role:'agency_admin',items:records,next};
test('factory admin can see placements but not shifts or receipt contents',async()=>{
 const factorySession={...validSession,workspaceRole:'factory_admin',workspaceMembershipId:member};
 const management={organizationId:org,membershipId:member,role:'factory_admin',sites:[],agencies:[],workers:[],assignments:[],placements:[{id:id(70),state:'pending'}]};
 const calls=[];
 const route=createFactoryTimecardsHandler({origin,resolveSession:async()=>factorySession,store:{invoke:async(_actor,action)=>{
  calls.push(action);
  return {...management,shifts:[{comment:'private'}],archive:[{snapshot:'private'}],liveAgencyShifts:[{comment:'private'}]};
 }}});
 const context=await route(new Request(url('context')));
 assert.equal(context.status,200);
 assert.deepEqual(await context.json(),{...management,shifts:[],archive:[]});
 assert.equal((await route(new Request(url('read/'+id(30))))).status,403);
 assert.equal((await route(new Request(url('receipt-history')))).status,403);
 assert.deepEqual(calls,['context']);
});

const query=(text)=>new URLSearchParams(text);
const handler=(fn,session=validSession)=>createFactoryTimecardsHandler({origin,resolveSession:async()=>session,store:{invoke:fn}});

test('receipt page query has fixed size, valid calendar dates and a complete keyset cursor',()=>{
 assert.deepEqual(factoryReceiptHistoryQuery(query('')),{});assert.deepEqual(factoryContextQuery(query('month=2026-12')),{month:'2026-12'});
 assert.equal(factoryContextQuery(query('month=2026-12&archive=none')),undefined);
 assert.equal(factoryReceiptHistoryQuery(query('limit=500')),undefined);
 assert.equal(factoryReceiptHistoryQuery(query('dateFrom=2026-02-31&dateTo=2026-12-31')),undefined);
 assert.equal(factoryReceiptHistoryQuery(query('dateFrom=2026-01-01')),undefined);
 assert.equal(factoryReceiptHistoryQuery(query('beforeId='+last)),undefined);
 assert.equal(factoryReceiptHistoryQuery(query('worksiteId='+worksite+'&worksiteId='+worksite)),undefined);
 const params=new URLSearchParams({beforeId:last,beforeDateTo:end,beforeCreatedAt:stamp});
 assert.equal(factoryReceiptHistoryQuery(params).beforeCreatedAt,stamp);
});

test('scoped HTTP receipt metadata returns only ten and rejects row payloads outside the authenticated agency',async()=>{
 const suffix='receipt-history?'+new URLSearchParams({dateFrom,dateTo,worksiteId:worksite});
 const route=handler(async(_actor,action,input)=>{
  assert.equal(action,'receipt-history');assert.deepEqual(input,{organizationId:org,dateFrom,dateTo,worksiteId:worksite});
  return {...result,items:records.map(row=>({...row,snapshot:{rows:[]}}))};
 });
 const response=await route(new Request(url(suffix)));
 assert.equal(response.status,200);
 const data=parseFactoryReceiptHistoryPage(await response.json(),org,'agency_admin',{dateFrom,dateTo,worksiteId:worksite});
 assert.deepEqual(data,result);assert.equal(data.items.length,10);
 assert.equal((await handler(async()=>({...result,items:[{...records[0],agencyId:other}],next:null}))(new Request(url(suffix)))).status,503);
 assert.equal((await handler(async()=>({...result,items:[...records,records[0]]}))(new Request(url(suffix)))).status,503);
 assert.equal((await handler(async()=>assert.fail('wrong role must not query history'),{...validSession,workspaceRole:'worker'})(new Request(url(suffix)))).status,403);
 assert.equal((await route(new Request(url(suffix),{headers:{'Sec-Fetch-Site':'cross-site'}}))).status,403);
});

test('verified full-month view retains overlapping receipts and all month shifts; legacy bridge never powers the receipt list',async()=>{
 const previous={id:id(39),dateFrom:'2026-11-15',dateTo:'2026-11-30'};
 const overlap={id:id(40),dateFrom:'2026-11-28',dateTo:'2026-12-02'};
 const recent=Array.from({length:12},(_,i)=>({id:id(41+i),dateFrom,dateTo}));
 const shift=day=>({data:{localDate:day}});
 const base={organizationId:org,membershipId:member,role:'agency_admin',archive:[previous,overlap,...recent],shifts:[],liveAgencyShifts:[shift('2026-11-30'),...Array.from({length:12},()=>shift('2026-12-01'))]};
 const route=handler(async(_actor,action,input)=>{
  assert.equal(action,'context');assert.deepEqual(input,{organizationId:org,month:'2026-12'});return base;
 });
 const res=await route(new Request(url('context?month=2026-12')));
 assert.equal(res.status,200);
 const body=await res.json();
 assert.equal(body.archive.length,13);assert.ok(body.archive.some(r=>r.id===overlap.id));assert.equal(body.liveAgencyShifts.length,12);
 assert.equal(body.scopeMonth,'2026-12');
 const wrong=handler(async()=>({...base,scopeMonth:'2026-11',archiveOmitted:false}));
 assert.equal((await wrong(new Request(url('context?month=2026-12')))).status,503);
 const actual=handler(async()=>({...base,scopeMonth:'2026-12',archiveOmitted:false,archive:[overlap,...recent]}));
 assert.equal((await (await actual(new Request(url('context?month=2026-12')))).json()).archive.length,13);
 const noArchive=handler(async()=>({...base,role:'team_leader',shifts:[shift('2026-11-30')]}),{...validSession,workspaceRole:'team_leader',workspaceMembershipId:member});
 const lean=await (await noArchive(new Request(url('context?archive=none')))).json();
 assert.ok(lean.archiveOmitted);assert.equal(lean.archive.length,0);assert.equal(lean.shifts.length,1);
});

test('installed app agency membership gets its monthly hours and receipt history without relaxing role checks', async()=>{
 const session={...validSession,workspaceRole:'agency_admin',workspaceMembershipId:member};
 const run=handler(async(_actor,action)=>action==='receipt-history'?result:{organizationId:org,membershipId:member,role:'agency_admin',archive:[],scopeMonth:'2026-12',archiveOmitted:false},session);
 for(const path of ['context?month=2026-12','receipt-history']) {
  assert.equal((await run(new Request(url(path)))).status,200,path);
  for(const role of ['worker','factory_admin']){
   const denied=handler(async()=>assert.fail('wrong role must not query'),{...session,workspaceRole:role});
   assert.equal((await denied(new Request(url(path)))).status,403,path);
  }
  const mismatch=handler(async()=>({...result,membershipId:other,archive:[],scopeMonth:'2026-12'}),session);
  assert.equal((await mismatch(new Request(url(path)))).status,503,path);
 }
 assert.equal((await run(new Request(url('context?archive=none')))).status,403);
});
