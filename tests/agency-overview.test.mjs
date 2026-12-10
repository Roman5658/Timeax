import test from 'node:test';
import assert from 'node:assert/strict';
import {agencyOverview,overviewDays,productionOverview,productionWorkerShifts} from '../src/hosted/agency-overview.ts';

const now=Date.parse('2026-11-28T12:00:00Z');
const local=(day,paidMinutes)=>({localDate:day,startTime:'06:00',endTime:'14:00',paidMinutes});
test('agency overview keeps the newest authorized shift, merges overlapping absences and distinguishes pending hours',()=>{
 const seed={org:'a',member:'owner',month:'2026-11',now,initialSites:[{id:'site',name:'Old site name'}],setup:{
  memberships:[{id:'owner',organizationId:'a',role:'agency_admin'}],
  worksites:[{id:'site',name:'Internal site',ownerId:'a',organizationId:'a',ownerKind:'agency'}],
  connections:[{agencyId:'b',state:'active',worksiteId:'other',worksiteName:'Other'},{agencyId:'a',state:'active',worksiteId:'factory',worksiteName:'External'}],
  assignments:[{organizationId:'a',state:'active',role:'worker',startsAt:'2026-01-01',worksiteId:'site',membershipId:'worker'},
   {organizationId:'a',state:'active',role:'worker',startsAt:'2026-01-01',endsAt:'2026-01-02',worksiteId:'site',membershipId:'former'}]},
  internal:{organizationId:'a',membershipId:'owner',role:'agency_admin',shifts:[
   {id:'s1',membershipId:'worker',worksiteId:'site',revision:1,data:local('2026-11-02',420)},
   {id:'s1',membershipId:'worker',worksiteId:'site',revision:2,data:local('2026-11-02',450)},
   {id:'s2',membershipId:'worker',worksiteId:'site',revision:1,data:local('2026-10-31',480)}]},
  factory:{organizationId:'a',membershipId:'owner',role:'agency_admin',placements:[],archive:[
   {agencyId:'b',worksiteId:'factory',snapshot:{organizationId:'b',worksiteId:'factory',rows:[{id:'leak',membershipId:'worker',revision:1,data:local('2026-11-02',480)}]}},
   {agencyId:'a',worksiteId:'factory',snapshot:{organizationId:'a',worksiteId:'factory',rows:[{id:'f',membershipId:'worker',revision:1,data:local('2026-11-03',480)}]}}]},
  team:{organizationId:'a',membershipId:'owner',role:'agency_admin',entries:[
   {id:'a1',kind:'absence',sender:'worker',state:'active',outgoing:false,payload:{dateFrom:'2026-10-30',dateTo:'2026-11-01'}},
   {id:'a2',kind:'absence',sender:'worker',state:'active',outgoing:false,payload:{dateFrom:'2026-11-01',dateTo:'2026-11-01'}},
   {id:'a3',kind:'absence',sender:'worker',state:'cancelled',outgoing:false,payload:{dateFrom:'2026-11-06',dateTo:'2026-11-06'}},
   {id:'m1',kind:'message',sender:'worker',state:'active',outgoing:false,read:false},
   {id:'m2',kind:'message',sender:'worker',state:'active',outgoing:false,read:false}],
   agencySchedule:[{state:'active',localDate:'2026-11-07',recipients:['worker']}]},
  messageStates:{'team-message-m2':'archived'},requests:[{id:'r1',workerId:'worker',state:'pending',day:'2026-11-04'}]};
 const {sites,workers,shifts}=agencyOverview(seed);
 assert.deepEqual(sites.map(s=>[s.name,[...s.workers]]),[['Internal site',['worker']],['External',[]]]);
 assert.equal(shifts.reduce((n,s)=>n+s.minutes,0),930);
 const worker=workers.get('worker');
 assert.equal(worker.messages,1);
 const {offset,days}=overviewDays(seed.month,worker);
 assert.equal(offset,6);
 assert.deepEqual(days.slice(0,8).map(d=>d.kind),['absence','shift','shift','review','empty','empty','planned','weekend']);
 assert.equal(days.filter(d=>d.absences.length).length,1);
 assert.equal(days[3].minutes,0);
 assert.equal(agencyOverview({...seed,member:'different'}).shifts.length,0);
});

test('production overview counts only its shifts and keeps transfers separate from current assignments',()=>{
 const shifts=[
  {site:'a',worker:'current',minutes:450},{site:'a',worker:'transferred',minutes:480},
  {site:'a',worker:'transferred',minutes:360},{site:'b',worker:'current',minutes:250},
  {site:'b',worker:'other',minutes:480},
 ];
 assert.deepEqual(productionOverview('a',new Set(['current','new']),shifts),{
  totalMinutes:1290,
  workers:[{id:'current',assigned:true,minutes:450,shifts:1},{id:'new',assigned:true,minutes:0,shifts:0},{id:'transferred',assigned:false,minutes:840,shifts:2}],
 });
});

test('agency home worker button totals and calendar include connected records before sending, without counting forecasts or plans',()=>{
 const org='agency',member='admin',worker='employee',site='connected-agency-site',month='2026-12',now=Date.parse('2026-12-10T12:00:00Z');
 const row=(id,person,localDate,startTime,endTime,paidMinutes,extra={})=>({id,revision:1,agency_id:org,membership_id:person,worksite_id:site,state:'needs-review',source:'self',sent:false,
  data:{localDate,startTime,endTime,paidMinutes},...extra});
 const source={org,member,month,now,initialSites:[{id:site,name:'Factory floor'}],requests:[],
  factory:{organizationId:org,membershipId:member,role:'agency_admin',sites:[{id:site,name:'Factory floor'}],placements:[],archive:[],
   liveAgencyShifts:[row('early',worker,'2026-12-10','06:00','07:00',60),row('late',worker,'2026-12-09','18:00','22:00',240),row('other','other-worker','2026-12-10','00:00','06:00',360),
    row('forecast',worker,'2026-12-11','08:00','14:00',360,{tentative:true,data:{localDate:'2026-12-11',startTime:'08:00',endTime:'14:00',paidMinutes:360,endAt:'2026-12-11T13:00:00Z',provisional:true}}),
    row('other-org',worker,'2026-12-10','08:00','10:00',120,{agency_id:'another-agency'})]},
  team:{organizationId:org,membershipId:member,role:'agency_admin',entries:[],agencySchedule:[
   {state:'active',localDate:'2026-12-10',recipients:[worker]},{state:'active',localDate:'2026-12-12',recipients:[worker]}]}};
 const actual=agencyOverview(source);
 const chosenWorker=actual.workers.get(worker);
 assert.equal(chosenWorker.shifts.reduce((n,x)=>n+x.minutes,0),300,'the worker button says 5:00 before forwarding');
 const {days}=overviewDays(month,chosenWorker);
 const day=date=>days.find(d=>d.day===date);
 assert.deepEqual(day('2026-12-09').shifts.map(({start,end,siteName})=>[start,end,siteName]),[['18:00','22:00','Factory floor']]);
 assert.equal(day('2026-12-10').kind,'live','recorded time takes precedence over a schedule');
 assert.deepEqual(day('2026-12-10').shifts.map(({start,end,factoryState})=>[start,end,factoryState]),[['06:00','07:00','needs-review']]);
 assert.equal(day('2026-12-11').minutes,0);
 assert.equal(day('2026-12-12').kind,'planned');
 assert.equal(agencyOverview({...source,member:'other-admin'}).shifts.length,0);
 source.factory.archive=[{agencyId:org,worksiteId:site,snapshot:{organizationId:org,worksiteId:site,worksiteName:'Factory floor',rows:[
   {id:'early',revision:1,membershipId:worker,data:{...source.factory.liveAgencyShifts[0].data,paidMinutes:55}}]}}];
 const handoff=agencyOverview(source).workers.get(worker);
 assert.equal(handoff.shifts.reduce((n,x)=>n+x.minutes,0),295,'authoritative sent snapshot wins, even while the old live read is present');
 assert.equal(overviewDays(month,handoff).days.find(d=>d.day==='2026-12-10').kind,'shift');
});

test('production drawer splits one 4h record from one expected shift while still showing both rows for that worker',()=>{
 const rows=[
  {id:'manual',site:'carrier',worker:'roman',day:'2026-12-09',start:'18:00',end:'22:00',minutes:240},
  {id:'nfc',site:'carrier',worker:'roman',day:'2026-12-10',start:'06:00',end:'14:00',minutes:0,expectedMinutes:480},
  {id:'matched-other',site:'carrier',worker:'other',day:'2026-12-10',start:'07:00',end:'09:00',minutes:120},
  {id:'other-site',site:'other',worker:'roman',day:'2026-12-10',start:'15:00',end:'18:00',minutes:180}
 ];
 const production=productionOverview('carrier',new Set(['roman']),rows);
 assert.equal(production.totalMinutes,360);
 assert.equal(production.totalExpectedMinutes,480);
 assert.deepEqual(production.workers.find(row=>row.id==='roman'),{id:'roman',assigned:true,minutes:240,shifts:1,expectedMinutes:480,expectedShifts:1});
 assert.deepEqual(productionWorkerShifts('carrier','roman',rows).map(r=>[r.start,r.end,r.minutes,r.expectedMinutes]),
  [['06:00','14:00',0,480],['18:00','22:00',240,undefined]]);
});
