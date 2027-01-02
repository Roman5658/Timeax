import assert from 'node:assert/strict';
import {test} from 'node:test';
import {capTeamContextEntries,TEAM_CONTEXT_ENTRY_LIMIT} from '../lib/team-workflow.server.mjs';

const entry=(id,createdAt,extra={})=>({id,kind:'message',outgoing:false,read:true,createdAt,payload:{},...extra});

test('team context cap keeps unread and future-dated entries, drops only oldest read history',()=>{
 const entries=[
  entry('unread-old','2026-01-01T00:00:00Z',{read:false}),
  entry('future-plan','2026-01-02T00:00:00Z',{kind:'schedule',payload:{localDate:'2027-02-01'}}),
  entry('future-absence','2026-01-03T00:00:00Z',{kind:'absence',payload:{dateFrom:'2027-01-10',dateTo:'2027-01-12'}}),
  entry('read-1','2026-06-01T00:00:00Z'),
  entry('read-2','2026-07-01T00:00:00Z'),
  entry('read-3','2026-08-01T00:00:00Z'),
 ];
 const capped=capTeamContextEntries({entries},'2027-01-02',5);
 assert.equal(capped.entriesTruncated,true);
 assert.equal(capped.entriesTotal,6);
 assert.deepEqual(capped.entries.map(e=>e.id),
  ['unread-old','future-plan','future-absence','read-2','read-3']);
});

test('team context at or under the limit is returned untouched, without a flag',()=>{
 const value={entries:[entry('a','2026-01-01T00:00:00Z')]};
 assert.equal(capTeamContextEntries(value,'2027-01-02'),value);
 assert.equal(TEAM_CONTEXT_ENTRY_LIMIT,2000);
 // Protected entries alone over the limit are all kept: nothing dropped,
 // so no truncation flag either.
 const protectedOnly={entries:[entry('a','2026-01-01T00:00:00Z',{read:false}),
  entry('b','2026-01-02T00:00:00Z',{read:false})]};
 assert.equal(capTeamContextEntries(protectedOnly,'2027-01-02',1),protectedOnly);
});
