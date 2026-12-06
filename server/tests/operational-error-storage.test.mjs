import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openIncidentFile} from '../lib/operational-error-storage.mjs';
import {createOperationalErrorJournal} from '../lib/operational-error-journal.mjs';
const actor='22222222-2222-4222-8222-222222222222';
const site='44444444-4444-4444-8444-444444444444';
const scopeKey=Buffer.alloc(32,55);
const uri='https://timeax.pl/api/timecards/'+site+'/context';

function subprocess(directory,code){
 const script=`
 import {openIncidentFile} from ${JSON.stringify(new URL('../lib/operational-error-storage.mjs',import.meta.url).href)};
 import {createOperationalErrorJournal} from ${JSON.stringify(new URL('../lib/operational-error-journal.mjs',import.meta.url).href)};
 const directory=${JSON.stringify(directory)},actor=${JSON.stringify(actor)},uri=${JSON.stringify(uri)};
 const storage=await openIncidentFile(directory,{delayMs:5});
 const journal=createOperationalErrorJournal({scopeKey:Buffer.alloc(32,55),storage});
 ${code}
 `;
 return spawnSync(process.execPath,['--input-type=module','--eval',script],{encoding:'utf8',timeout:8000});
}
test('durable storage survives a full process restart and does not store raw scope',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'timeax-journal-test-'));
 const file=join(dir,'timeax-error-journal.json');
 t.after(async()=>{await unlink(file).catch(()=>{});await rmdir(dir).catch(()=>{})});
 const one=subprocess(dir,`
 const r=new Request(uri);journal.begin(r);journal.actor(r,actor);
 const incident=journal.capture(r,503);
 await journal.flush();console.log(JSON.stringify({incident,storage:journal.list().storage}));
 `);
 assert.equal(one.status,0,one.stderr);
 const first=JSON.parse(one.stdout);
 assert.equal(first.storage,'file');assert.ok(first.incident);
 const text=await readFile(file,'utf8');
 assert.ok(!text.includes(site));assert.ok(!text.includes(uri));
 const two=subprocess(dir,`
 const before=journal.list();
 const r=new Request(uri);journal.begin(r);journal.actor(r,actor);journal.observeSuccess(r,Response.json({ok:true}));
 await journal.flush();console.log(JSON.stringify({before,after:journal.list()}));
 `);
 assert.equal(two.status,0,two.stderr);
 const {before,after}=JSON.parse(two.stdout);
 assert.equal(before.incidents[0].id,first.incident);
 assert.equal(before.open,1);
 assert.equal(after.resolved,1);
 assert.equal(after.incidents[0].resolution,'confirmed-read');
 const reread=createOperationalErrorJournal({storage:await openIncidentFile(dir),scopeKey});
 assert.equal(reread.list().incidents[0].state,'resolved');
 assert.ok(!Object.hasOwn(reread.list().incidents[0],'scope'));
});
test('bad configured path or damaged prior journal does not stop app and damaged file is not overwritten',async t=>{
 assert.equal(await openIncidentFile(undefined),null);
 assert.equal((await openIncidentFile('relative/not-supported')).label(),'file-unavailable');
 const dir=await mkdtemp(join(tmpdir(),'timeax-journal-corrupt-'));
 const file=join(dir,'timeax-error-journal.json');
 t.after(async()=>{await unlink(file).catch(()=>{});await rmdir(dir).catch(()=>{})});
 await writeFile(file,'{broken','utf8');
 const storage=await openIncidentFile(dir);
 const journal=createOperationalErrorJournal({storage,scopeKey});
 assert.equal(journal.list().storage,'file-unavailable');
 journal.capture(new Request(uri),503);
 await journal.flush();
 assert.equal(journal.list().open,1);
 assert.equal(await readFile(file,'utf8'),'{broken');
});
