import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

test('card recovery embedded in settings never submits the parent form',()=>{
 const panel=readFileSync(new URL('../src/hosted/OwnedCardRecovery.tsx',import.meta.url),'utf8');
 const settings=readFileSync(new URL('../src/hosted/AgencyProductionSettings.tsx',import.meta.url),'utf8');
 const start=settings.lastIndexOf('<form',settings.indexOf('<StationaryCardSettings'));
 assert.ok(settings.slice(start,settings.indexOf('</form>',start)).includes('<StationaryCardSettings'));
 assert.ok(!panel.includes('<form'));
 const button=panel.split('\n').find(line=>line.includes('{c.retrieve}'));
 assert.ok(button.includes('type="button"')&&button.includes('void redeem()'));
 assert.ok(panel.includes("if(event.key==='Enter'){event.preventDefault();event.stopPropagation();}"));
});