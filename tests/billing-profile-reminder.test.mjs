import test from 'node:test';
import assert from 'node:assert/strict';
import {BILLING_PROFILE_SNOOZE_MS,billingReminderKey,snoozeUntil} from '../src/hosted/billing-profile-reminder.mjs';

test('billing reminder opens again exactly after 72 hours',()=>{
 const now=Date.UTC(2026,11,18,16,30),until=now+BILLING_PROFILE_SNOOZE_MS;
 assert.equal(snoozeUntil(String(until),now),until);
 assert.equal(snoozeUntil(String(until),until-1),until);
 assert.equal(snoozeUntil(String(until),until),0);
});
test('bad storage entries cannot permanently suppress the reminder',()=>{
 const now=Date.UTC(2026,11,18);
 for(const value of [null,'','Infinity','NaN','-1','1.25',String(now+31*86400000)])assert.equal(snoozeUntil(value,now),0);
});
test('dismissal is isolated across workspaces and memberships',()=>{
 assert.notEqual(billingReminderKey('north','member1'),billingReminderKey('south','member1'));
 assert.notEqual(billingReminderKey('north','member1'),billingReminderKey('north','member2'));
 assert.notEqual(billingReminderKey('a:b','c'),billingReminderKey('a','b:c'));
});
