import test from 'node:test';
import assert from 'node:assert/strict';
import {foremanTimesheetDestination,foremanTimesheetCopy} from '../src/hosted/foreman-timesheet-destination.ts';

test('legacy agency and direct foremen never gain access through a URL',()=>{
 assert.equal(foremanTimesheetDestination(false,false,'own'),'agency');
 assert.equal(foremanTimesheetDestination(true,true,'agency'),'own');
 assert.equal(foremanTimesheetDestination(true,false,null),'own');
});
test('an authorized mixed team defaults to agency and can switch to its own staff',()=>{
 assert.equal(foremanTimesheetDestination(false,true,null),'agency');
 assert.equal(foremanTimesheetDestination(false,true,'own'),'own');
 assert.equal(foremanTimesheetDestination(false,true,'agency'),'agency');
 assert.equal(foremanTimesheetDestination(false,true,'all'),'agency');
 for(const lang of ['ru','uk','en','pl']){
  const labels=foremanTimesheetCopy(lang);
  assert.notEqual(labels.own,labels.agency);
  assert.ok(labels.ownHint&&labels.agencyHint);
 }
});
