import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const auth=await readFile(new URL('../src/hosted/AuthAssistant.tsx',import.meta.url),'utf8');
const app=await readFile(new URL('../src/hosted/HostedApp.tsx',import.meta.url),'utf8');

test('assistant helps on login and registration without asking secrets',()=>{
 assert.match(app,/AuthAssistant/);
 assert.match(auth,/Не сообщайте мне пароль или код/);
 assert.match(auth,/Nie podawaj mi hasła ani kodu/);
 assert.doesNotMatch(auth,/querySelector|formData|password.*value/i);
 assert.match(auth,/Код не приходит/);
 assert.match(auth,/max-height|auth-assistant-panel/);
});
