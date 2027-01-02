import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {workerCalendarCopy} from '../src/hosted/worker-calendar-copy.ts';

const source=(name)=>readFile(new URL('../src/'+name,import.meta.url),'utf8');

test('foreman pages keep a named push settings dialog and the compact status-only header control',async()=>{
 const [cabinet,push]=await Promise.all(['hosted/HostedCabinet.tsx','hosted/PhonePushSettings.tsx'].map(source));
 assert.match(cabinet,/\(section==='home'\|\|foreman\)&&<PhonePushSettings/);
 assert.match(push,/on\?'ON':'OFF'/);
 assert.match(push,/aria-label=\{c\[0\]\+': '\+indicator\}/);
 assert.match(push,/<span aria-hidden="true">\{indicator\}<\/span>/);
});

test('the message composer keeps its validations and submission without the advisory copy',async()=>{
 const workflow=await source('hosted/TeamWorkflow.tsx');
 const compose=workflow.split('<form className="auth-form team-message-compose"')[1].split('</form>')[0];
 assert.doesNotMatch(compose,/noSensitive/);
 assert.match(compose,/recipients\.length>100\|\|!body\.trim\(\)/);
 assert.match(compose,/void run\('message'/);
 assert.match(compose,/<button type="submit"/);
});

test('the light green worker calendar mark identifies a schedule, not a pending review',async()=>{
 const [calendar,styles]=await Promise.all(['hosted/WorkerCalendar.tsx','styles/worker-hosted-calendar.css'].map(source));
 assert.match(calendar,/pendingDay&&<i className="[^"]*mark--review"/);
 // Planned comes from schedule plans (or the month preview), never reviews.
 assert.match(calendar,/planned=cached\?!!prior\?\.planned:!!entry\.plans\.length/);
 assert.match(calendar,/\{planned&&<i className="[^"]*mark--planned"\/>\}/);
 assert.match(calendar,/mark--planned" aria-hidden="true"\/>\{c\.scheduledLegend\}/);
 assert.match(styles,/mark--planned\{[^}]*background:#a9edc3/);
 const copy=['ru-RU','uk-UA','pl-PL','en-GB'].map(language=>workerCalendarCopy(language).scheduledLegend);
 assert.equal(new Set(copy).size,4);
 assert.equal(copy[3],'Scheduled shift');
 assert.doesNotMatch(copy.join(' '),/review|провер|перевір|sprawdzen/i);
});

