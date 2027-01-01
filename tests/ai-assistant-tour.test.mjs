import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildTourSteps,isHelpRequest,TOUR_COPY} from '../src/hosted/assistant-tour.ts';

const menu=(sections)=>sections.map(section=>({section,label:'Label '+section,path:'/workspace/org/'+section}));

test('help trigger in pl/ru/uk, ordinary questions untouched',()=>{
 for(const text of ['help','Help!','помощь','как пользоваться','объясни приложение','pomoc','jak korzystać','допомога','як користуватися'])
  assert.equal(isHelpRequest(text),true,text);
 for(const text of ['сколько я заработал','помоги отправить листки','help me with hours',''])
  assert.equal(isHelpRequest(text),false,text);
});

test('worker tour follows the real worker menu and ends with the assistant',()=>{
 const steps=buildTourSteps('worker','agency',
  menu(['home','timecards','schedule','messages','notifications','payslips']),'ru');
 assert.deepEqual(steps.map(s=>s.id),
  ['home','timecards','schedule','absence','messages','notifications','payslips','assistant']);
 assert.equal(steps[0].title,'Label home'); // real menu label, not a code name
 assert.match(steps[3].text,/отсутств|не выйдете/);
 assert.ok(steps.every(s=>s.text.length>30&&!s.text.includes('timecards')));
});

test('agency tour explains the hours to payslips chain, no absence step',()=>{
 const steps=buildTourSteps('agency_admin','agency',
  menu(['home','setup','workers','timecards','schedule','messages','notifications','factory-timecards','payslips','accountants','subscription','settings']),'ru');
 assert.ok(!steps.some(s=>s.id==='absence'));
 const timekeeping=steps.find(s=>s.id==='timecards');
 assert.match(timekeeping.text,/расчётных листков/);
 assert.equal(steps.at(-1).id,'assistant');
});

test('leader and factory menus only show their own sections',()=>{
 const leader=buildTourSteps('team_leader','factory',
  menu(['home','workers','factory-timecards','schedule','messages','notifications','timesheets']),'pl');
 assert.deepEqual(leader.map(s=>s.id),
  ['home','workers','factory-timecards','schedule','messages','notifications','timesheets','assistant']);
 assert.match(leader[0].text,/brygadzisty|zespół/);
 const factory=buildTourSteps('factory_admin','factory',
  menu(['home','setup','workers','own-workers','teams','notifications','subscription','settings']),'uk');
 assert.ok(factory.every(s=>s.text.length>20));
});

test('tour auto-plays: assistant opens sections, user only skips or closes',()=>{
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.match(assistant,/isHelpRequest\(message\)/);
 assert.match(assistant,/navigate\(step\.path\)/); // opens the section itself
 assert.match(assistant,/setTimeout/); // reading pause, then next step alone
 assert.match(assistant,/tourCopy\.skipStep/);
 assert.match(assistant,/tourCopy\.close/);
 assert.doesNotMatch(assistant,/tourCopy\.next|tourCopy\.back/);
 assert.match(assistant,/Escape/);
 assert.match(assistant,/data-tour="assistant"/);
 const cabinet=readFileSync(new URL('../src/hosted/HostedCabinet.tsx',import.meta.url),'utf8');
 assert.match(cabinet,/data-tour=\{id\}/);
 assert.match(cabinet,/menu=\{visibleMenu\.map/);
 assert.equal(TOUR_COPY.ru.skipStep,'Пропустить шаг');
});
