import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pendingFactoryWorkerNotices} from '../src/hosted/factory-worker-notice-domain.ts';
import {noticeDestination,isActionNotice,latestBellPreviews} from '../src/hosted/notification-navigation.ts';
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
