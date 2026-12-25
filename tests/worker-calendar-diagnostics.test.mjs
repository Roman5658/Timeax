import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TemporaryReadError,describeReadFailure,readWithRetry} from '../src/hosted/retry-read.ts';
import {calendarReadDiagnostics} from '../src/hosted/worker-calendar-copy.ts';

test('safe diagnostic categories distinguish server, timeout, network, session, ACL, response and unknown',()=>{
 assert.deepEqual(describeReadFailure(new TemporaryReadError(503)),{kind:'server',status:503});
 assert.deepEqual(describeReadFailure(new TemporaryReadError(undefined,'timeout')),{kind:'timeout'});
 assert.deepEqual(describeReadFailure(new TemporaryReadError(undefined,'invalid-response')),{kind:'invalid-response'});
 assert.deepEqual(describeReadFailure(new TypeError('secret URL')),{kind:'network'});
 assert.deepEqual(describeReadFailure(new Error('login')),{kind:'login'});
 assert.deepEqual(describeReadFailure(new Error('denied')),{kind:'denied'});
 assert.deepEqual(describeReadFailure(new Error('Unavailable')),{kind:'invalid-response'});
 assert.deepEqual(describeReadFailure(new Error('user identity or raw SQL never displayed')),{kind:'unknown'});
});
test('localized source is explicit and status is bounded; no raw messages or injected values',()=>{
 for(const lang of ['ru-RU','pl-PL','uk-UA','en-GB']){
  const c=calendarReadDiagnostics(lang);
  assert.match(c.line('internal',{kind:'denied'}),/CAL-INTERNAL/);
  assert.match(c.line('factory',{kind:'timeout'}),/CAL-FACTORY/);
  assert.match(c.line('team',{kind:'server',status:503}),/CAL-TEAM · HTTP 503/);
  assert.doesNotMatch(c.line('team',{kind:'server',status:'secret URL'}),/secret|HTTP/);
  assert.notEqual(c.line('team',{kind:'unknown'},true),c.line('team',{kind:'unknown'},false));
 }
 assert.match(calendarReadDiagnostics('ru').line('team',{kind:'server',status:503}),/График, отсутствия и шаблоны смен/);
});
test('final deadline retains a specific timeout category, not an arbitrary abort exception',async()=>{
 await assert.rejects(readWithRetry(signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true})),new AbortController().signal,0,10),e=>describeReadFailure(e).kind==='timeout');
});
