import assert from 'node:assert/strict';
import {test} from 'node:test';
import {shiftReviewDay} from '../src/hosted/shift-review.ts';

test('review reason is relative to the original submission date in Warsaw',()=>{
 const submitted='2026-11-29T23:30:00Z';
 assert.equal(shiftReviewDay('2026-11-29',submitted),'past');
 assert.equal(shiftReviewDay('2026-11-30',submitted),'same');
 assert.equal(shiftReviewDay('2026-12-01',submitted),'tomorrow');
 assert.equal(shiftReviewDay('2026-12-02',submitted),'future');
 assert.equal(shiftReviewDay('2027-01-01','2026-12-31T15:40:00Z'),'tomorrow');
});

test('malformed timestamps do not get a misleading early or late label',()=>{
 assert.equal(shiftReviewDay('2026-11-29','invalid'),'same');
 assert.equal(shiftReviewDay('', '2026-11-29T15:40:00Z'),'same');
});
