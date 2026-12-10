import assert from 'node:assert/strict';
import test from 'node:test';
import {stationaryDetachCopy,stationaryDetachFallback} from '../src/hosted/stationary-card-detach.ts';

test('detach only selects fallback for the last paired card while NFC is in use',()=>{
 assert.equal(stationaryDetachFallback('nfc_stationary',2,true,'manual'),null);
 assert.equal(stationaryDetachFallback('nfc_stationary',2,false,'leader'),null);
 assert.equal(stationaryDetachFallback('nfc_stationary',1,true,'leader'),'manual');
 assert.equal(stationaryDetachFallback('nfc_stationary',1,false,'manual'),'manual');
 assert.equal(stationaryDetachFallback('nfc_stationary',1,false,'leader'),'leader');
 for(const current of ['manual','leader','nfc_terminal',null])assert.equal(stationaryDetachFallback(current,1,true,'manual'),null);
 assert.equal(Object.keys(stationaryDetachCopy).length,4);
});

