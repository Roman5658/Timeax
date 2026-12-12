import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPassiveWake} from '../src/hosted/passive-wake.ts';

test('autorefresh starts immediately, folds a focus/visibility burst, and resumes normally',()=>{
 let time=0,busy=false,visible=true,calls=0;
 const wake=createPassiveWake(()=>{calls++;busy=true},()=>visible&&!busy,()=>time);
 wake();assert.equal(calls,1);
 time=2;wake();assert.equal(calls,1);
 busy=false;time=30;wake();assert.equal(calls,1);
 time=1000;visible=false;wake();assert.equal(calls,1);
 visible=true;wake();assert.equal(calls,2);
 time=2000;wake();assert.equal(calls,2);
 busy=false;wake();assert.equal(calls,3);
});
