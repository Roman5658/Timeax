import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const source=name=>readFileSync(new URL('../src/hosted/'+name,import.meta.url),'utf8');

test('shift history loads recorded shifts without awaiting or refreshing the team feed',()=>{
 const history=source('WorkerShiftHistory.tsx');
 assert.match(history,/workerShiftPage\(organizationId,membershipId,\{month,page:requestedPage/);
 assert.doesNotMatch(history,/parseTimecards|parseFactoryHours|factoryHoursCall|timecardCall\(organizationId,'context'/);
 assert.doesNotMatch(history,/useTeam|teamCall|timeax-team-changed|refreshTeam/);
 assert.match(history,/WorkerReviewRequests/);
});

test('agency previews and exports reuse the exact loaded factory snapshot but still validate its scope',()=>{
 const panel=source('AgencyTimecardsPanel.tsx');
 assert.match(panel,/factory\?\.role==='agency_admin'&&factory\.organizationId===organizationId/);
 assert.match(panel,/row\.id===id&&row\.agencyId===organizationId/);
 assert.match(panel,/cached\?undefined:await/);
 assert.match(panel,/saved\.worksiteId!==expected\.worksiteId[\s\S]+saved\.factoryId!==expected\.factoryId/);
});

test('the applications tab does not load the roster or unopened account cards',()=>{
 const panel=source('AgencyWorkersPanel.tsx');
 assert.match(panel,/const rosterShown=section==='roster'/);
 assert.match(panel,/const cardsNeeded=rosterShown\|\|drawer\?\.type==='email'/);
 assert.match(panel,/if\(!provisioningEnabled\|\|siteId\|\|!cardsNeeded\)return/);
 assert.match(panel,/if\(!rosterShown\)return;\s*const c=new AbortController/);
});

test('phone push setup waits for opening the controls unless phone permission was already granted',()=>{
 const panel=source('PhonePushSettings.tsx');
 assert.match(panel,/const prepareNow=usable&&\(open\|\|permission==='granted'\)/);
 assert.match(panel,/if\(!prepareNow\)return;\s*const ctrl=new AbortController/);
 assert.match(panel,/\},\[prepareNow,revision\]\)/);
});
