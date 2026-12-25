import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readRememberedWorkspaceHint,writeRememberedWorkspaceHint} from '../src/hosted/pwa-launch.ts';
const org='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222',epoch='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444';
const route={organizationId:org,membershipId:member};
function memory(){const rows=new Map();return {rows,getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)}}
test('remembers only routing IDs, account epoch and timestamp for up to 24h',()=>{
 const s=memory(),now=Date.now();writeRememberedWorkspaceHint(s,epoch,{...route,secret:'never'},now);
 assert.equal(s.rows.size,1);const value=JSON.parse([...s.rows.values()][0]);assert.deepEqual(value,{...route,epoch,at:now});
 assert.deepEqual(readRememberedWorkspaceHint(s,epoch,now+23*3600000),route);
 assert.equal(readRememberedWorkspaceHint(s,epoch,now+86400000),undefined);assert.equal(s.rows.size,0);
});
test('changed account epoch, absent epoch, future timestamp and malformed IDs are rejected and removed',()=>{
 const s=memory(),now=Date.now();writeRememberedWorkspaceHint(s,epoch,route,now);
 assert.equal(readRememberedWorkspaceHint(s,other,now),undefined);assert.equal(s.rows.size,0);
 writeRememberedWorkspaceHint(s,undefined,route,now);assert.equal(s.rows.size,0);
 writeRememberedWorkspaceHint(s,epoch,route,now+2);assert.equal(readRememberedWorkspaceHint(s,epoch,now),undefined);
 writeRememberedWorkspaceHint(s,epoch,{...route,membershipId:'https://example.com'},now);assert.equal(s.rows.size,0);
 writeRememberedWorkspaceHint(s,epoch,route,now);writeRememberedWorkspaceHint(s,epoch);assert.equal(s.rows.size,0);
});
test('disabled storage is optional and cannot prevent opening',()=>{
 const s={getItem(){throw Error()},removeItem(){throw Error()},setItem(){throw Error()}};
 assert.doesNotThrow(()=>writeRememberedWorkspaceHint(s,epoch,route));assert.equal(readRememberedWorkspaceHint(s,epoch),undefined);
});
