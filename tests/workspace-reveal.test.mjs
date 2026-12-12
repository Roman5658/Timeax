import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceRevealDelay} from '../src/hosted/workspace-reveal.ts';

const delay=(now,workspaceAt,primaryPending=false,reducedMotion=false)=>
 workspaceRevealDelay({now,started:100,workspaceAt,primaryPending,reducedMotion});

test('normal launch shows one 3-second cycle without restarting when data arrives',()=>{
 assert.equal(delay(500,400),2600);
 assert.equal(delay(2400,400),700);
 assert.equal(delay(3110,400),0);
});
test('late data reveals immediately on completion instead of waiting for another animation cycle',()=>{
 assert.equal(delay(3500,400,true),1900);
 assert.equal(delay(3500,400),0);
 assert.equal(delay(7100,7000),0);
});
test('the first data wait is bounded and does not add a delay in reduced motion',()=>{
 assert.equal(delay(2800,500,true),2700);
 assert.equal(delay(5500,500,true),0);
 assert.equal(delay(500,400,false,true),0);
 assert.equal(delay(500,400,true,true),4900);
});
