import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleCabinetPassiveWaves,CABINET_PASSIVE_WAVES} from '../src/hosted/cabinet-startup-waves.ts';

test('background reads start in distinct early waves without delaying foreground work',t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:0});
 const calls=[[0,'foreground']];
 const stop=scheduleCabinetPassiveWaves(wave=>calls.push([Date.now(),wave]),setTimeout,clearTimeout);
 for(const n of [299,1,500,600])t.mock.timers.tick(n);
 assert.deepEqual(calls,[[0,'foreground'],[300,1],[800,2],[1400,3]]);
 assert.ok(CABINET_PASSIVE_WAVES.at(-1)<3000);
 stop();
});
test('leaving a workspace stops its unfinished background waves',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const calls=[];
 const stop=scheduleCabinetPassiveWaves(wave=>calls.push(wave),setTimeout,clearTimeout);
 t.mock.timers.tick(450);stop();
 t.mock.timers.tick(3000);
 assert.deepEqual(calls,[1]);
});
