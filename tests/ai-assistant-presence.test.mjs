import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';

// Replaces ai-assistant-no-tour: the guided tour was removed on
// 2027-01-01 and deliberately restored the next day, so the old
// "no tour code left" assertions are obsolete. What must hold now is
// that assistant and tour coexist and help starts the tour.
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const assistant=read('../src/hosted/AiAssistant.tsx');

test('assistant and guided tour coexist; help starts the tour',()=>{
 assert.equal(existsSync(new URL('../src/hosted/assistant-tour.ts',import.meta.url)),true);
 assert.match(assistant,/className="ai-tour-button"/);
 assert.match(assistant,/onClick=\{startTour\}/);
 // The assistant itself stays: floating button, panel, voice, composer.
 assert.match(assistant,/className="ai-assistant-fab"/);
 assert.match(assistant,/<section className=\{'ai-assistant-panel'/);
 assert.match(assistant,/ai-assistant-voice/);
 assert.match(assistant,/isHelpRequest\(message\)/);
 assert.match(assistant,/Напишите help — покажу кабинет по шагам/);
 // Visible menu still goes to the server so the capability map knows
 // this cabinet; role/kind are read server-side from workspace access.
 assert.match(assistant,/menu:menu\.map\(item=>\(\{section:item\.section,label:item\.label\}\)\)/);
});
