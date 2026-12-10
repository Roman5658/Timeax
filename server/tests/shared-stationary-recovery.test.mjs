import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverSharedStationary} from '../../tools/nfc-stationary-web/shared-timecards-runtime.mjs';

test('a failed NFC startup is retried once cooldown expires; successful initialization is shared and cached',async()=>{
 let time=100,calls=0;
 const ready={handle:'verified'};
 const recover=recoverSharedStationary(async()=>{calls++;if(calls===1)throw Error('query timeout');return ready},{now:()=>time,cooldownMs:12});
 const first=recover();
 assert.equal(recover(),first); assert.equal(await first,null);
 assert.equal(await recover(),null);assert.equal(calls,1);
 time=112;
 const second=recover();assert.equal(recover(),second);assert.equal(await second,ready);
 time=200;assert.equal(await recover(),ready);assert.equal(calls,2);
});
