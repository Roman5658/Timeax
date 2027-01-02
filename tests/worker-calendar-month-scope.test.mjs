import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const calendar=readFileSync(new URL('../src/hosted/WorkerCalendar.tsx',import.meta.url),'utf8');

test('worker calendar reads only the shown month from every source',()=>{
 // Internal timecards, factory hours and the team snapshot are all
 // month-scoped; none of them may fall back to the whole history.
 assert.match(calendar,/timecardCall\(organizationId,'context-live',undefined,signal,shownMonth\)/);
 assert.match(calendar,/sharedFactory\.read\(signal,'calendar',shownMonth\)/);
 assert.match(calendar,/factoryHoursCall\(organizationId,'context',undefined,signal,\{workerMonth:shownMonth\}\)/);
 assert.match(calendar,/useTeamHome\(organizationId,shownMonth,enableTeam\)/);
 assert.doesNotMatch(calendar,/useTeam\(organizationId/);
 // A snapshot of another month is never presented as the shown month.
 assert.match(calendar,/internalData\.scopeMonth===shownMonth/);
 assert.match(calendar,/factoryData\.scopeMonth===shownMonth/);
 assert.match(calendar,/v\.scopeMonth!==shownMonth\)throw/);
 // Navigating months re-reads instead of filtering a full history.
 assert.match(calendar,/sharedFactory,shownMonth\]\)/);
});
