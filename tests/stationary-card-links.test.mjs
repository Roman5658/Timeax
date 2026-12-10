import test from 'node:test';
import assert from 'node:assert/strict';
import {stationaryCardTapEvidence,stationaryCardWriteTemplate,stationaryCardScanIssue} from '../src/hosted/stationary-card-links.ts';

const origin='https://timeax.pl',root=origin+'/nfc/stationary-clock#tap=',binding='1'.repeat(32);
const setup=root+binding+'.'+'0'.repeat(32)+'.'+'0'.repeat(16);
const scanned=binding+'.'+'a'.repeat(32)+'.'+'b'.repeat(16);
test('card setup link is copyable as an SDM template, not accepted as fresh evidence',()=>{
 assert.equal(stationaryCardWriteTemplate(setup,origin),root+binding+'.{picc}.{cmac}');
 assert.equal(stationaryCardTapEvidence(setup,setup,origin),null);
 assert.equal(stationaryCardTapEvidence(root+binding+'.{picc}.{cmac}',setup,origin),null);
 assert.equal(stationaryCardTapEvidence(root+scanned,setup,origin),scanned);
});
test('a different binding, origin, credentials or other Timeax route does not match this setup',()=>{
 for(const bad of [setup.replace('timeax.pl','other.example'),setup.replace('timeax.pl','example@timeax.pl'),setup.replace('/nfc/stationary-clock','/other'),setup.replace('#tap=','?x=1#tap=')])
  assert.equal(stationaryCardWriteTemplate(bad,origin),null);
 for(const bad of [root+scanned.replace(binding,'2'.repeat(32)), (root+scanned).replace('timeax.pl','other.example'),(root+scanned).replace('timeax.pl','example@timeax.pl')])
  assert.equal(stationaryCardTapEvidence(bad,setup,origin),null);
});

test('diagnoses copied URL templates and incomplete scans without treating them as evidence',()=>{
 for(const bad of [setup,root+binding+'.{picc}.{cmac}',root+binding+'.%7Bpicc%7D.%7Bcmac%7D']){
  assert.equal(stationaryCardScanIssue(bad,setup,origin),'template');
  assert.equal(stationaryCardTapEvidence(bad,setup,origin),null);
 }
 for(const bad of [root+binding,root.replace('#tap=','//tap=')+binding]){
  assert.equal(stationaryCardScanIssue(bad,setup,origin),'incomplete');
  assert.equal(stationaryCardTapEvidence(bad,setup,origin),null);
 }
 for(const input of [root+scanned, root+'2'.repeat(32)+'.%7Bpicc%7D.%7Bcmac%7D','https://other.example/nfc/stationary-clock#tap='+binding])
  assert.equal(stationaryCardScanIssue(input,setup,origin),null);
});
