import test from 'node:test';
import assert from 'node:assert/strict';
import {isAgencySectionOffered} from '../src/hosted/agency-menu-availability.ts';
const flags=(...names)=>(name)=>names.includes(name);
test('single-purpose links track their existing panels',()=>{
 assert.equal(isAgencySectionOffered('messages',flags()),false);
 assert.equal(isAgencySectionOffered('schedule',flags('team')),true);
 assert.equal(isAgencySectionOffered('payslips',flags('team')),false);
 assert.equal(isAgencySectionOffered('accountants',flags('team')),false);
 assert.equal(isAgencySectionOffered('accountants',flags('payroll')),false);
 assert.equal(isAgencySectionOffered('accountants',flags('team','payroll')),true);
});
test('mixed pages and working entry points stay available even when optional lanes are off',()=>{
 for(const route of ['settings','workers','setup','timecards','factory-timecards','home','subscription','notifications'])
  assert.equal(isAgencySectionOffered(route,flags()),true,route);
});
