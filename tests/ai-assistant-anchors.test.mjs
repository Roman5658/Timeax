import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assistantAnchorPath} from '../src/hosted/assistant-anchor.ts';

const org='11111111-1111-4111-8111-111111111111';

test('assistant anchors open the section on the requested month and day',()=>{
 // «Мой кабинет · 2027-01» anchor from the live test.
 assert.equal(assistantAnchorPath({section:'home',month:'2027-01'},org),
  '/workspace/'+org+'?month=2027-01');
 assert.equal(assistantAnchorPath({section:'home',month:'2027-01',day:'2027-01-01'},org),
  '/workspace/'+org+'?month=2027-01&day=2027-01-01');
 assert.equal(assistantAnchorPath({section:'timecards',month:'2026-12'},org),
  '/workspace/'+org+'/timecards?month=2026-12');
 assert.equal(assistantAnchorPath({section:'messages'},org),
  '/workspace/'+org+'/messages');
 assert.equal(assistantAnchorPath({section:'home',month:'2026-12',organizationId:'22222222-2222-4222-8222-222222222222'},org),
  '/workspace/22222222-2222-4222-8222-222222222222?month=2026-12');
 // Malformed month/day never reach the URL.
 assert.equal(assistantAnchorPath({section:'home',month:'2027-13',day:'x'},org),
  '/workspace/'+org);
 assert.equal(assistantAnchorPath({},org),null);
});

test('anchor tap scrolls to the section and the worker calendar honours day',()=>{
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.match(assistant,/assistantAnchorPath\(action,organizationId\)/);
 assert.match(assistant,/scrollTo\(\{top:0/);
 const calendar=readFileSync(new URL('../src/hosted/WorkerCalendar.tsx',import.meta.url),'utf8');
 assert.match(calendar,/searchParams\.get\('day'\)/);
 assert.match(calendar,/setSelected\(anchorDay\)/);
});
