import assert from 'node:assert/strict';
import {test} from 'node:test';
import {foremanReviewQueue,foremanPlannedCorrection,foremanProvisionalAllowed,foremanMayConfirmReview,reviewTarget} from '../src/hosted/foreman-review-queue.ts';

const site='10000000-0000-4000-8000-000000000001',worker='10000000-0000-4000-8000-000000000002',organizationId='10000000-0000-4000-8000-000000000003',membershipId='10000000-0000-4000-8000-000000000004';
const row=(id,change={},data={})=>({id,worksite_id:site,membership_id:worker,agency_id:'agency',source:'self',state:'needs-review',sent:false,reviewRequestOpen:true,
 data:{localDate:'2026-12-10',startTime:'06:00',endTime:'14:00',endAt:'2026-12-10T13:00:00Z',...data},...change});
test('queue includes own scoped manual and explicit NFC reviews, excludes declined, sent, unassigned and attendance source choices',()=>{
 const context={organizationId,membershipId,role:'team_leader',sites:[{id:site,factoryId:organizationId,name:'Site'}],assignments:[{worksiteId:site,membershipId:worker,agencyId:'agency'}],
  shifts:[row('draft'),row('nfc',{reviewRequest:'Forgot to clock out'}, {nfcTaps:{}}),row('otherAgency',{agency_id:'private'}),row('rejected',{reviewRequestDeclined:true}),row('sent',{sent:true}),row('presence',{}, {nfcPresence:'pending',nfcTaps:{}}),row('proposal',{reviewRequest:'Check it'},{nfcTaps:{},nfcForemanProposal:{}})]};
 assert.deepEqual(foremanReviewQueue(context,organizationId,membershipId).map(r=>r.shift.id),['draft','nfc']);
 assert.deepEqual(foremanReviewQueue(context,organizationId,'other-leader'),[]);
 assert.equal(foremanPlannedCorrection(context.shifts[1]),true);
 assert.equal(foremanPlannedCorrection(row('legacy',{reviewRequestOpen:false})),false);
});
test('08:00 can save already-started 06:00–14:00 as planned but cannot confirm it as actual',()=>{
 const now=Date.parse('2026-12-10T07:00:00Z'),draft={localDate:'2026-12-10',startTime:'06:00',endTime:'14:00'};
 assert.equal(foremanProvisionalAllowed(draft,'2026-12-10',now),true);
 assert.equal(foremanProvisionalAllowed(draft,'2026-12-11',now),false);
 assert.equal(foremanProvisionalAllowed({...draft,startTime:'09:00'},'2026-12-10',now),false);
 assert.equal(foremanMayConfirmReview(row('draft'),now),false);
 assert.equal(foremanMayConfirmReview(row('draft'),Date.parse('2026-12-10T13:00:01Z')),true);
 assert.equal(reviewTarget('#factory-review-'+worker),worker);
 assert.equal(reviewTarget('#factory-review-../../access'),undefined);
});
