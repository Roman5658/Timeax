import assert from 'node:assert/strict';
import {test} from 'node:test';
import {attendanceCandidates,attendanceOperation,attendanceReceiptMatches,attendanceIssue,candidateKey} from '../src/hosted/foreman-attendance-plan.ts';

const site={id:'site',mode:'attendance',nfcPresenceRequired:true};
const day='2026-12-10',time={localDate:day,startTime:'06:00',endTime:'14:00'},now=Date.parse('2026-12-10T18:00:00Z');
const person=(membershipId,nfc=false,...args)=>({membershipId,agencyId:args[0]??'agency',worksiteId:args[1]??site.id,nfc});
const scan=(member,id=member,extra={})=>({id,revision:3,membership_id:member,agency_id:'agency',worksite_id:site.id,sent:false,state:'ready',
 leaderCanObserveNfc:true,data:{localDate:day,endAt:'2026-12-10T13:02:00Z',nfcTaps:{},breakMinutes:15,breakStatus:'taken',breakTreatment:'paid',comment:'note'},...extra});
const rows=(people,records,configuration=site)=>attendanceCandidates(configuration,day,people,records,now);
test('bulk candidates bind exact eligible existing NFC shift, never insert a duplicate or infer from two shifts',()=>{
 const values=rows([person('a',true),person('b',true),person('c',true),person('d',false),person('offsite',false,'agency','other')],
  [scan('a'),scan('b','b1'),scan('b','b2'),scan('c','c1',{agency_id:'otherAgency'})]);
 assert.deepEqual(values.map(v=>[candidateKey(v),v.shift?.id,v.reason]),[
  ['agency:a','a',undefined],['agency:b',undefined,'ambiguous-nfc'],['agency:c',undefined,undefined],['agency:d',undefined,undefined]]);
 const proposal=attendanceOperation(values[0],time,'op','foreman attendance',now);
 assert.deepEqual(proposal,{action:'presence-observe',expectedState:'ready',body:{...time,worksiteId:'site',membershipId:'a',operationId:'op',id:'a',revision:3,
  reason:'foreman attendance',breakStatus:'taken',breakMinutes:15,breakTreatment:'paid',comment:'note'}});
 assert.equal(attendanceReceiptMatches(proposal,{id:'a',revision:4,state:'ready',proposalPending:true}),true);
 assert.equal(attendanceReceiptMatches(proposal,{id:'a',revision:3,state:'ready',proposalPending:true}),false);
 assert.equal(attendanceOperation(values[1],time,'op','foreman attendance',now),undefined);
 const nfcWithoutScan=attendanceOperation(values[2],time,'op','foreman attendance',now);
 assert.equal(nfcWithoutScan.action,'presence-create');
 assert.equal(Object.hasOwn(nfcWithoutScan.body,'id'),false);
 assert.equal(attendanceOperation(values[3],time,'op','foreman attendance',now).action,'presence-create');
 assert.equal(attendanceReceiptMatches(nfcWithoutScan,{id:'10000000-0000-4000-8000-000000000001',revision:1,state:'ready'}),true);
 assert.equal(attendanceReceiptMatches(nfcWithoutScan,{id:'10000000-0000-4000-8000-000000000001',revision:1,state:'needs-confirmation'}),false);
});
test('NFC and manual availability remain independent, scoped by flags and unchanged historical data',()=>{
 const checked=scan('nfc','x',{leaderCanObserveNfc:false});
 assert.equal(rows([person('nfc',true)], [checked])[0].reason,'already-recorded');
 const stored=scan('nfc');stored.data.nfcForemanProposal={};assert.equal(rows([person('nfc',true)],[stored])[0].reason,'already-recorded');
 assert.equal(rows([person('nfc',true),person('manual')],[scan('nfc')],{...site,nfcPresenceRequired:false}).length,1);
 assert.equal(rows([person('nfc',true),person('manual')],[scan('nfc')],{...site,mode:'self'})[0].person.membershipId,'nfc');
 const [manual]=rows([{...person('manual'),validFrom:'2026-12-10T07:00:00Z'}],[]);
 assert.equal(attendanceOperation(manual,time,'op','foreman attendance',now).action,'presence-create');
 assert.equal(attendanceOperation(manual,{...time,startTime:'09:00'},'op','foreman attendance',now).body.breakMinutes,0);
});

test('new presence can be backdated before registration and can end in the future, but the start day cannot be after today in Warsaw',()=>{
 const early={localDate:'2026-12-01',startTime:'06:00',endTime:'14:00'};
 const [candidate]=rows([{...person('manual'),validFrom:'2026-12-10T09:00:00Z'}],[]);
 assert.equal(attendanceOperation(candidate,early,'op','foreman attendance',now).body.localDate,'2026-12-01');
 const morning=Date.parse('2026-12-10T06:00:00Z');
 assert.equal(attendanceIssue(time,candidate,morning),'');
 assert.equal(attendanceIssue({...time,startTime:'22:00',endTime:'06:00'},candidate,morning),'');
 assert.equal(attendanceIssue({...time,localDate:'2026-12-11'},candidate,morning),'future-connected');
 assert.equal(attendanceIssue({...time,localDate:'2026-12-11'},candidate,Date.parse('2026-12-10T23:10:00Z')),'');
 assert.equal(attendanceIssue(time,{...candidate,person:{...candidate.person,validUntil:'2026-12-10T09:00:00Z'}},morning),'outside-assignment-period');
});

test('manual attendance accepts a separate same-day shift and flags a true overlap',()=>{
 const record=scan('manual','r',{data:{localDate:day,startAt:'2026-12-10T05:00:00Z',endAt:'2026-12-10T13:00:00Z'}});
 const entries=draft=>attendanceCandidates(site,day,[person('manual')],[record],now,draft);
 assert.equal(entries({...time,startTime:'14:00',endTime:'17:00'})[0].reason,undefined);
 assert.equal(entries({...time,startTime:'13:00',endTime:'17:00'})[0].reason,'already-recorded');
 const overnight={...record,data:{...record.data,localDate:'2026-12-09',startAt:'2026-12-09T21:00:00Z',endAt:'2026-12-10T06:00:00Z'}};
 assert.equal(attendanceCandidates(site,day,[person('manual')],[overnight],now,time)[0].reason,'already-recorded');
});
