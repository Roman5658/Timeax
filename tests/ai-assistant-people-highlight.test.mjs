import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
 autoOpenAction,isPayslipWalkStep,normalizePeopleName,PAYSLIP_WALK_STEPS,
 payslipAskStep,PEOPLE_COPY,PEOPLE_HIGHLIGHT_LIMIT,replyNeedsPanel,
 selectPeopleHighlights,
} from '../src/hosted/assistant-tour.ts';

const tsx=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/styles/ai-assistant.css',import.meta.url),'utf8');
const cand=(id,text,top,width=600,height=48,visible=true)=>
 ({id,text,rect:{top,left:0,width,height},visible});

test('people selection: smallest visible row wins, containers and hidden rows lose',()=>{
 const {found,missing}=selectPeopleHighlights([
  cand('list','Jan Kowalski Anna Nowak Piotr Zieliński',0,600,400),
  cand('row-jan','Jan Kowalski 120:00 нет ставки',10),
  cand('card-jan','Jan Kowalski',12,300,80),
  cand('hidden-anna','Anna Nowak',70,600,48,false),
  cand('row-anna','Anna Nowak 98:30',70),
 ],['Jan Kowalski','Anna Nowak','Piotr Zieliński']);
 // Jan: his card (300x80) is the smallest box carrying his name —
 // smaller than his row and far smaller than the whole list.
 assert.equal(found[0].id,'card-jan');
 assert.equal(found[1].id,'row-anna');
 // Piotr is only inside the big list container, which already framed
 // nobody else... the list is still free, so it is his smallest match.
 assert.equal(found[2].id,'list');
 assert.deepEqual(missing,[]);
});

test('people selection: honest missing, no duplicate boxes, cap of five',()=>{
 const names=['A One','B Two','C Three','D Four','E Five','F Six','Ghost Person'];
 const candidates=names.slice(0,6).map((name,i)=>cand('r'+i,name+' hours',i*60));
 // A wrapper sharing the exact box of the first row must not double-frame.
 candidates.push(cand('wrapper','A One B Two',0));
 const {found,missing}=selectPeopleHighlights(candidates,names);
 assert.equal(found.length,PEOPLE_HIGHLIGHT_LIMIT);
 assert.deepEqual(found.map(f=>f.name),names.slice(0,5));
 assert.deepEqual(missing,['F Six','Ghost Person']);
 const boxes=found.map(f=>[f.rect.top,f.rect.left,f.rect.width,f.rect.height].join(':'));
 assert.equal(new Set(boxes).size,boxes.length);
 assert.equal(new Set(found.map(f=>f.id)).size,found.length);
});

test('people selection: diacritics, surname-first rows, duplicate names',()=>{
 assert.equal(normalizePeopleName('Łukasz Żak'),'lukasz zak');
 const {found,missing}=selectPeopleHighlights([
  cand('r1','Żak Łukasz — brak stawki',0),
  cand('r2','Иван Петров 100:00',60),
 ],['Lukasz Zak','Петров Иван','Lukasz Zak','']);
 assert.deepEqual(found.map(f=>f.id),['r1','r2']);
 assert.deepEqual(missing,[]);
});

test('people selection: maxArea rejects a whole-section container',()=>{
 const {found,missing}=selectPeopleHighlights([
  cand('section','Jan Kowalski Anna Nowak',0,1200,900),
 ],['Jan Kowalski'],{maxArea:800*600*0.75});
 assert.deepEqual(found,[]);
 assert.deepEqual(missing,['Jan Kowalski']);
});

test('payslips walk steps and panel-vs-plaque decision',()=>{
 for(const step of ['rate-ask','deductions-ask','prepare','keep-rate','skip-deductions'])
  assert.equal(isPayslipWalkStep({kind:'payslips',step}),true,step);
 assert.deepEqual([...PAYSLIP_WALK_STEPS],
  ['rate-ask','deductions-ask','prepare','keep-rate','skip-deductions']);
 for(const step of ['worker','issue',undefined])
  assert.equal(isPayslipWalkStep({kind:'payslips',step}),false,String(step));
 assert.equal(isPayslipWalkStep({kind:'absence',step:'prepare'}),false);
 assert.equal(isPayslipWalkStep(null),false);
 assert.equal(payslipAskStep({kind:'payslips',step:'rate-ask'}),true);
 assert.equal(payslipAskStep({kind:'payslips',step:'deductions-ask'}),true);
 assert.equal(payslipAskStep({kind:'payslips',step:'prepare'}),false);

 const nav={type:'navigate',section:'payslips',label:'Листки',autoOpen:true,
  highlight:['Jan Kowalski']};
 assert.equal(autoOpenAction([nav]),nav);
 assert.equal(autoOpenAction([{...nav,autoOpen:false}]),null);
 assert.equal(autoOpenAction([]),null);
 // Highlight + plaque only: no input/confirmation needed.
 assert.equal(replyNeedsPanel([nav]),false);
 // A lone optional next step (incl. «Проверить снова») waits in the panel.
 assert.equal(replyNeedsPanel([nav,
  {type:'confirm',label:'Проверить снова',payload:{kind:'payslips',step:'prepare'}}]),
  false);
 assert.equal(replyNeedsPanel([nav,
  {type:'confirm',label:'Отправить',payload:{kind:'absence'}}]),true);
 assert.equal(replyNeedsPanel([nav,
  {type:'navigate',label:'x',payload:{kind:'payslips',step:'prepare'}}]),false);
 // Typed input, choice and issue confirmation bring the panel back.
 for(const step of ['rate-ask','deductions-ask','worker','issue'])
  assert.equal(replyNeedsPanel([nav,
   {type:'navigate',label:'x',payload:{kind:'payslips',step}}]),true,step);
 assert.equal(replyNeedsPanel([nav],['Оставить ставку']),true);
 assert.equal(replyNeedsPanel([],[]),false);
});

test('people copy is honest in every language',()=>{
 for(const lang of ['pl','ru','uk','en']){
  const copy=PEOPLE_COPY[lang];
  assert.match(copy.opening('X'),/X/);
  assert.match(copy.showing('Jan',2,3),/Jan.*2.*3/);
  assert.match(copy.notFound('Листки','Jan'),/Jan/);
  assert.ok(copy.openAssistant.length>3&&copy.closeHighlight.length>3);
 }
 assert.match(PEOPLE_COPY.ru.notFound('Расчётные листки','Jan'),
  /открыт, но строку на экране не нашёл/);
 assert.match(PEOPLE_COPY.ru.stopped,/ничего не отправлено/);
});

test('client wiring: autoOpen closes panel, waits for load, frames people',()=>{
 assert.match(tsx,/autoOpen\?:boolean;highlight\?:string\[\]/);
 assert.match(tsx,/const auto=autoOpenAction\(data\.actions\)/);
 assert.match(tsx,/if\(auto&&!replyNeedsPanel\(data\.actions,data\.quickReplies\)&&showPeople\(auto\)\)/);
 assert.match(tsx,/function showPeople\(action:Action\):boolean\{[\s\S]*?setOpen\(false\);setCollapsed\(false\)/);
 assert.match(tsx,/assessSectionLoad\(probe,Date\.now\(\)-started\)/);
 assert.match(tsx,/selectPeopleHighlights\(first\.candidates,names,\s*\n?\s*\{maxArea,limit:names\.length\}\)/);
 assert.match(tsx,/className=\{'ai-people-frame'/);
 assert.match(tsx,/className="ai-people-plaque" role="status"/);
 assert.match(tsx,/onClick=\{stopPeople\}>\{tourCopy\.stop\}/);
 assert.match(tsx,/onClick=\{closePeople\}>\{peopleCopy\.closeHighlight\}/);
 assert.match(tsx,/peopleCopy\.openAssistant/);
 assert.match(tsx,/scrollIntoView\(\{block:'center',behavior:reduced\?'auto':'smooth'\}\)/);
 assert.match(tsx,/if\(people\.phase==='showing'&&!people\.stopped\)stopPeople\(\)/);
 // Manual navigate buttons carrying people use the same flow.
 assert.match(tsx,/if\(action\.highlight\?\.length&&showPeople\(action\)\)return/);
 // The assistant's own UI never counts as a person's row.
 assert.match(tsx,/\.ai-assistant-panel,\.ai-tour,\.ai-people-plaque,\.ai-assistant-dock/);
});

test('client wiring: payslips walk covers steps and typed answers',()=>{
 assert.match(tsx,/isPayslipWalkStep\(options\?\.payload\)/);
 assert.match(tsx,/\(!options\?\.payload&&payslipAwaitRef\.current\)/);
 assert.match(tsx,/payslipAwaitRef\.current=\(data\.actions\?\?\[\]\)\s*\n?\s*\.some\(action=>payslipAskStep\(action\.payload\)\)/);
 assert.match(tsx,/\['timecards','payslips'\]/);
 // Panel returns after the walk only when needed; error reopens it.
 assert.match(tsx,/else if\(payslipWalk\)\{setTour\(null\);setOpen\(true\);setCollapsed\(false\);\}/);
});

test('people highlight CSS: frames pass touches through, plaque above dock',()=>{
 assert.match(css,/\.ai-people-frame\{[^}]*position:fixed;z-index:55;pointer-events:none/);
 assert.match(css,/\.ai-people-frame\.is-current\{/);
 assert.match(css,/\.ai-people-plaque\{[^}]*max-width:min\(460px,calc\(100vw - 24px\)\)/);
 assert.match(css,/\.ai-people-plaque\{[^}]*bottom:max\(84px,calc\(env\(safe-area-inset-bottom\) \+ 76px\)\)/);
 assert.match(css,/@media \(prefers-reduced-motion:reduce\)\{\.ai-people-frame\{transition:none\}\}/);
});
