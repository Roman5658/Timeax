import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const json=lang=>JSON.parse(readFileSync(new URL('../src/i18n/locales/'+lang+'.json',import.meta.url),'utf8'));
const leafKeys=(value,prefix='')=>Object.entries(value).flatMap(([key,data])=>{
 const path=prefix?prefix+'.'+key:key;
 return data&&typeof data==='object'&&!Array.isArray(data)?leafKeys(data,path):[path];
});
test('all hosted languages have the same translation keys, so English is not needed on normal startup',()=>{
 const required=leafKeys(json('en')).sort();
 for(const lang of ['pl','uk','ru'])assert.deepEqual(leafKeys(json(lang)).sort(),required,lang);
});
