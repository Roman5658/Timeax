import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pendingFactoryWorkerNotices,pendingForemanShiftNotices} from '../src/hosted/factory-worker-notice-domain.ts';
import {bellPreviewDestination,noticeDestination,isActionNotice,latestBellPreviews} from '../src/hosted/notification-navigation.ts';
const uid=n=>'12345678-1234-4123-8123-'+String(n).padStart(12,'0');
const org=uid(1),worker=uid(2),shift=uid(3);
const event={id:shift,membership_id:worker,agency_id:org,state:'needs-confirmation',sent:false,revision:2,
 needsConfirmationAt:'2026-12-09T15:00:00Z',data:{localDate:'2026-12-09',startTime:'08:15',endTime:'12:00'}};
const raw={organizationId:org,membershipId:worker,role:'worker',shifts:[event]};
const titles={new:'Confirm shift',corrected:'Correction needs confirmation'};
test('only exact unsent worker shifts with a current confirmation request are shown',()=>{
 const rows=pendingFactoryWorkerNotices(raw,org,worker,titles);
 assert.equal(rows[0].title,titles.corrected);
 assert.equal(rows[0].at,event.needsConfirmationAt);
 assert.equal(latestBellPreviews(rows).length,1);
 assert.equal(isActionNotice(rows[0].anchor),true);
 assert.equal(noticeDestination(rows[0].anchor,rows[0].day),'timecards?month=2026-12&date=2026-12-09');
 assert.equal(noticeDestination(rows[0].anchor,'2026-02-31'),'timecards');
 for(const patch of [{agency_id:uid(4)},{membership_id:uid(5)},{sent:true},{state:'ready'},{needsConfirmationAt:null}]){
  assert.deepEqual(pendingFactoryWorkerNotices({...raw,shifts:[{...event,...patch}]},org,worker,titles),[]);
 }
 assert.deepEqual(pendingFactoryWorkerNotices({...raw,role:'agency_admin'},org,worker,titles),[]);
 assert.deepEqual(pendingFactoryWorkerNotices(raw,uid(4),worker,titles),[]);
});

test('foreman action links the exact pending member, site and month in a verified foreman scope',()=>{
 const leader=uid(7),site=uid(8),agency=uid(9);
 const row={...event,source:'self',state:'needs-review',worksite_id:site,agency_id:agency,created_at:'2026-12-10T09:10:00Z'};
 const input={organizationId:org,membershipId:leader,role:'team_leader',sites:[{id:site,factoryId:org,name:'Carrier'}],shifts:[row,row]};
 const notices=pendingForemanShiftNotices(input,org,leader,'Review');
 assert.equal(notices.length,1);
 assert.equal(isActionNotice(notices[0].anchor),true);
 assert.equal(latestBellPreviews(notices).length,1);
 assert.equal(bellPreviewDestination(notices[0]),'factory-timecards?site='+site+'&worker='+worker+'&month=2026-12#shift-'+shift);
 assert.equal(bellPreviewDestination({...notices[0],factoryReview:{siteId:'//other',workerId:worker}}),'notifications#factory-review-'+shift);
 for(const rowPatch of [{state:'ready'},{sent:true},{source:'attendance'},{worksite_id:uid(99)},{membership_id:'other'}])
  assert.deepEqual(pendingForemanShiftNotices({...input,shifts:[{...row,...rowPatch}]},org,leader,'Review'),[]);
 assert.deepEqual(pendingForemanShiftNotices(input,org,uid(14),'Review'),[]);
 assert.deepEqual(pendingForemanShiftNotices({...input,role:'factory_admin'},org,leader,'Review'),[]);
});

test('ordinary NFC shifts do not enter the review queue; an explicit note does',()=>{
 const leader=uid(7),site=uid(8),agency=uid(9);
 const row={...event,source:'self',state:'needs-review',worksite_id:site,agency_id:agency,created_at:'2026-12-10T09:10:00Z',data:{...event.data,nfcTaps:{}}};
 const request={...row,reviewRequest:'Actual end time'};
 const input={organizationId:org,membershipId:leader,role:'team_leader',sites:[{id:site,factoryId:org,name:'Carrier'}],shifts:[row]};
 assert.deepEqual(pendingForemanShiftNotices(input,org,leader,'Review'),[]);
 assert.equal(pendingForemanShiftNotices({...input,shifts:[request]},org,leader,'Review').length,1);
 assert.deepEqual(pendingForemanShiftNotices({...input,shifts:[{...request,state:'ready'}]},org,leader,'Review'),[]);
});
