import assert from 'node:assert/strict';
import test from 'node:test';
import {getTimePlanSaveAction,getTimePlanEditorCopy} from '../src/hosted/agency-production-copy.ts';

test('the saved NFC worksite can switch to each supported non-NFC method or clear its choice',()=>{
 for(const next of ['manual','leader',null])
  assert.equal(getTimePlanSaveAction(next,'nfc_stationary',false),'save');
 assert.equal(getTimePlanSaveAction('nfc_stationary','nfc_stationary',false),'unchanged');
 assert.equal(getTimePlanSaveAction('manual','manual',false),'unchanged');
});

test('stationary NFC uses the card activation flow, while the terminal is only a preview',()=>{
 assert.equal(getTimePlanSaveAction('nfc_stationary','manual',false),'activate-card');
 assert.equal(getTimePlanSaveAction('nfc_stationary','manual',true),'activate-card');
 assert.equal(getTimePlanSaveAction('nfc_terminal','manual',false),'terminal-preview');
 assert.equal(getTimePlanSaveAction('leader','manual',true),'save');
});

test('the saved-state label and activation guidance are available in all supported languages',()=>{
 for(const language of ['ru','pl','uk','en']){
  const copy=getTimePlanEditorCopy(language);
  assert.ok(copy.stored&&copy.stationaryPending&&copy.stationarySaved&&copy.stationaryConnected&&copy.stationaryPaused&&copy.worksiteSaved);
 }
 assert.match(getTimePlanEditorCopy('ru-RU').stationaryPending,/Включить запись картой/);
});
