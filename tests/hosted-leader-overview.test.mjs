import test from 'node:test';
import assert from 'node:assert/strict';
import {leaderOverviewRows} from '../src/hosted/leader-overview-rows.ts';
import {timesheetSenderName} from '../src/hosted/timesheet-sender.ts';

test('leader overview shows distinct active workers and excludes other sites, future and cancelled shifts',()=>{
 const scope={factoryId:'plant',leaderId:'lead',siteId:'a',month:'2026-12',now:Date.parse('2026-12-10T18:00Z')};
 const a=(membershipId,patch={})=>({worksiteId:'a',leaderId:'lead',agencyId:'agency',agencyName:'Agency',membershipId,...patch});
 const data=(paidMinutes,localDate='2026-12-05')=>({localDate,endAt:localDate+'T10:00Z',paidMinutes});
 const s=(id,membership_id,paidMinutes,patch={})=>({worksite_id:'a',agency_id:'agency',membership_id,id,data:data(paidMinutes),...patch});
 const agency={organizationId:'plant',scopeMonth:'2026-12',assignments:[a('w1'),a('zero'),a('else',{leaderId:'other'}),a('ended',{validUntil:'2026-12-08T00:00Z'}),a('another',{worksiteId:'b'})],shifts:[
  s('1','w1',300),s('1','w1',300),s('2','w1',60,{worksite_id:'b'}),s('3','w1',60,{tentative:true}),s('4','w1',60,{data:data(60,'2026-12-31')}),s('5','w1',60,{data:{...data(60),nfcPresence:'cancelled'}}),s('6','else',480)
 ]};
 const own={organizationId:'plant',month:'2026-12',workers:[{id:'internal',name:'Direct worker',worksiteIds:['a']},{id:'other',name:'Other',worksiteIds:['a']}],shifts:[
  {id:'1',worksiteId:'a',membershipId:'internal',status:'pending',data:data(120)},{id:'2',worksiteId:'a',membershipId:'internal',status:'cancelled',data:data(120)}
 ]};
 const direct=[{workerId:'internal',leaderId:'lead',worksiteId:'a'},{workerId:'other',leaderId:'other',worksiteId:'a'}];
 const rows=leaderOverviewRows(scope,agency,own,direct,id=>id);
 assert.deepEqual(rows.map(({id,source,minutes})=>[id,source,minutes]),[['w1','agency',300],['zero','agency',0],['internal','own',120]]);
 assert.equal(leaderOverviewRows({...scope,month:'2026-11'},agency,own,direct,id=>id).length,0);
});
test('sender display name is optional and cannot contain hidden control characters',()=>{
 assert.equal(timesheetSenderName('Jan Kowalski'),'Jan Kowalski');
 for(const bad of [null,'','   ','A\nB','a'.repeat(122),'name\u202e'])assert.equal(timesheetSenderName(bad),undefined);
});
