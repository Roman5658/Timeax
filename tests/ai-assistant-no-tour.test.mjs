import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const assistant=read('../src/hosted/AiAssistant.tsx');
const cabinet=read('../src/hosted/HostedCabinet.tsx');
const css=read('../src/styles/ai-assistant.css');

test('no tour button, overlay or tour code left in the client',()=>{
 assert.equal(existsSync(new URL('../src/hosted/assistant-tour.ts',import.meta.url)),false);
 for(const source of [assistant,cabinet,css]){
  assert.doesNotMatch(source,/ai-tour|data-tour|assistant-tour|startTour|tourHidden/);
 }
 // The assistant itself stays: floating button, panel, voice, composer.
 assert.match(assistant,/className="ai-assistant-fab"/);
 assert.match(assistant,/className="ai-assistant-panel"/);
 assert.match(assistant,/ai-assistant-voice/);
 // Help is a normal server request (capabilities), not a local tour.
 assert.doesNotMatch(assistant,/isHelpRequest|isHideTourRequest/);
 assert.match(assistant,/Напишите help — расскажу, что умею/);
 // Visible menu still goes to the server so the capability map knows
 // this cabinet; role/kind are read server-side from workspace access.
 assert.match(assistant,/menu:menu\.map\(item=>\(\{section:item\.section,label:item\.label\}\)\)/);
});
