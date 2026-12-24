import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceRevealDelay} from '../src/hosted/workspace-reveal.ts';
test('verified shell is usable immediately, regardless of optional data or animation settings',()=>{
 for(const primaryPending of [false,true])for(const reducedMotion of [false,true])
 for(const now of [100,500,7000])assert.equal(workspaceRevealDelay({now,started:100,workspaceAt:now,primaryPending,reducedMotion}),0);
});
