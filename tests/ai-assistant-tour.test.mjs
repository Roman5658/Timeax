import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessSectionLoad,buildTourSteps,cursorShouldRunHandler,isHelpRequest,latchTourLoadState,nextCursorPhase,planCursorMove,tourElementIndex,tourLoadDisplaySeconds,tourNavigationPhases,tourStepUsesHeading,TOUR_COPY,TOUR_RATE_MENU_LABEL,TOUR_ELEMENT_DWELL_MS,TOUR_LOAD_TIMEOUT_MS,TOUR_STEP_ELEMENTS} from '../src/hosted/assistant-tour.ts';
import {diagnosticSnapshot,dispatchSoftRefresh,recordDiagnostic,setDiagnosticSection,SOFT_REFRESH_EVENTS} from '../src/hosted/assistant-diagnostics.ts';

const menu=(sections)=>sections.map(section=>({section,label:'Label '+section,path:'/workspace/org/'+section}));

test('help trigger in pl/ru/uk, ordinary questions untouched',()=>{
 for(const text of ['help','Help!','помощь','как пользоваться','объясни приложение','pomoc','jak korzystać','допомога','як користуватися'])
  assert.equal(isHelpRequest(text),true,text);
 for(const text of ['сколько я заработал','помоги отправить листки','help me with hours',''])
  assert.equal(isHelpRequest(text),false,text);
});

test('worker tour follows the real worker menu and ends back home',()=>{
 const steps=buildTourSteps('worker','agency',
  menu(['home','timecards','schedule','messages','notifications','payslips']),'ru');
 assert.deepEqual(steps.map(s=>s.id),
  ['home','personal-rate','templates','timecards','schedule','absence','messages','notifications','payslips','assistant','return-home']);
 assert.equal(steps[0].title,'Label home'); // real menu label, not a code name
 assert.match(steps[1].text,/netto.*brutto|ставку/);
 assert.match(steps[2].text,/шаблон|Расставить шаблоны/);
 assert.match(steps[5].text,/отсутств|не выйдете/);
 assert.ok(steps.every(s=>s.text.length>30&&!s.text.includes('timecards')));
});

test('agency tour explains the hours to payslips chain, no absence step',()=>{
 const steps=buildTourSteps('agency_admin','agency',
  menu(['home','setup','workers','timecards','schedule','messages','notifications','factory-timecards','payslips','accountants','subscription','settings']),'ru');
 assert.ok(!steps.some(s=>s.id==='absence'));
 const timekeeping=steps.find(s=>s.id==='timecards');
 assert.match(timekeeping.text,/расчётных листков/);
 assert.equal(steps.at(-2).id,'assistant');
 assert.equal(steps.at(-1).id,'return-home');
});

test('leader and factory menus only show their own sections',()=>{
 const leader=buildTourSteps('team_leader','factory',
  menu(['home','workers','factory-timecards','schedule','messages','notifications','timesheets']),'pl');
 assert.deepEqual(leader.map(s=>s.id),
  ['home','workers','factory-timecards','schedule','messages','notifications','timesheets','assistant','return-home']);
 assert.match(leader[0].text,/brygadzisty|zespół/);
 const factory=buildTourSteps('factory_admin','factory',
  menu(['home','setup','workers','own-workers','teams','notifications','subscription','settings']),'uk');
 assert.ok(factory.every(s=>s.text.length>20));
});

test('tour is manual: next/back/close/ask, no timer; assistant opens sections itself',()=>{
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.match(assistant,/isHelpRequest\(message\)/);
 assert.match(assistant,/navigate\(step\.path\)/); // opens the section itself
 // No running timer: the person moves with «Дальше» or closes the guide.
 assert.doesNotMatch(assistant,/tourAutoAdvanceMs/);
 assert.doesNotMatch(assistant,/ai-tour-progress/);
 assert.doesNotMatch(assistant,/tour\.paused/);
 assert.match(assistant,/goTo\(tour\.index\+1\)[^>]*>\{tourCopy\.next\}/);
 assert.match(assistant,/tourCopy\.close/);
 assert.match(assistant,/tourCopy\.back/); // step back
 assert.match(assistant,/askAboutTourStep/); // question from the tour card
 assert.match(assistant,/kind:'tour-question'/);
 assert.match(assistant,/kind:'tour',menu:/); // server plan from visible menu
 assert.match(assistant,/applyTourPlan/);
 assert.match(assistant,/Escape/);
 assert.match(assistant,/data-tour="assistant"/);
 // data-tour may be absent: heading/menu-link fallbacks are used.
 assert.match(assistant,/\.portal-content \.page-heading/);
 assert.match(assistant,/a\.portal-nav-link/);
 assert.equal(TOUR_COPY.ru.next,'Дальше');
});

test('visible Tour button next to the assistant starts the tour directly',()=>{
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.match(assistant,/className="ai-tour-button"[^>]*onClick=\{startTour\}/);
 assert.match(assistant,/\{tourCopy\.tour\}/);
 assert.equal(TOUR_COPY.ru.tour,'Тур');
 assert.equal(TOUR_COPY.uk.tour,'Тур');
 assert.equal(TOUR_COPY.pl.tour,'Tur');
 const css=readFileSync(new URL('../src/styles/ai-assistant.css',import.meta.url),'utf8');
 assert.doesNotMatch(css,/\.ai-tour-button\{[^}]*backdrop-filter/); // no fixed blur: it stutters scroll on iPhone
 assert.match(css,/\.ai-assistant-dock\{[^}]*max-width:calc\(100vw - 28px\)/);
 assert.match(css,/@media \(max-width:480px\)\{[\s\S]*?\.ai-tour-button\{height:44px/);
});

test('steps cover every visible menu section of each role, in menu order',()=>{
 const menus={
  worker:['home','timecards','schedule','messages','notifications','payslips'],
  factoryWorker:['home','own-workers','schedule','messages','notifications'],
  agency_admin:['home','setup','workers','timecards','schedule','messages','notifications','factory-timecards','payslips','accountants','subscription','settings'],
  team_leader:['home','workers','factory-timecards','schedule','messages','notifications','timesheets'],
  ownForeman:['home','workers','own-workers','schedule','messages','notifications','timesheets'],
  factory_admin:['home','setup','workers','own-workers','teams','notifications','subscription','settings'],
 };
 for(const [role,sections] of Object.entries(menus)){
  const kind=role==='agency_admin'||role==='worker'?'agency':'factory';
  const steps=buildTourSteps(role==='factoryWorker'||role==='ownForeman'?(role==='ownForeman'?'team_leader':'worker'):role,kind,menu(sections),'ru');
  for(const section of sections)
   assert.ok(steps.some(s=>s.id===section),role+' missing '+section);
  assert.equal(steps.at(-2).id,'assistant');
  assert.equal(steps.at(-1).id,'return-home');
  assert.ok(steps.every(s=>s.text.length>30));
 }
 // A section without dedicated copy still gets an explained step.
 const future=buildTourSteps('worker','agency',menu(['home','brand-new']),'ru');
 assert.ok(future.some(s=>s.id==='brand-new'&&/Label brand-new/.test(s.text)));
});

test('tour waits for the section to really load before explaining it',()=>{
 const loading={hasHeading:true,hasContent:false,hasLoadingIndicator:true};
 assert.equal(assessSectionLoad(loading,1000).state,'loading');
 // Heading alone (cabinet renders it before content) is not ready.
 assert.equal(assessSectionLoad({hasHeading:true,hasContent:false,hasLoadingIndicator:false},1000).state,'loading');
 // Visible content without a page heading (worker calendar) is ready:
 // live defect 2027-01-02 waited 25 s over an already-loaded calendar.
 assert.equal(assessSectionLoad({hasHeading:false,hasContent:true,hasLoadingIndicator:false},1000).state,'ready');
 // Visible content wins over a stuck background spinner after a grace.
 assert.equal(assessSectionLoad({hasHeading:false,hasContent:true,hasLoadingIndicator:true},1000).state,'loading');
 assert.equal(assessSectionLoad({hasHeading:false,hasContent:true,hasLoadingIndicator:true},4000).state,'ready');
 assert.equal(assessSectionLoad({hasHeading:true,hasContent:true,hasLoadingIndicator:false},1000).state,'ready');
 // A bare empty state gets a grace period, then is a real state.
 const empty={hasHeading:true,hasContent:false,hasLoadingIndicator:false,hasEmptyState:true};
 assert.equal(assessSectionLoad(empty,500).state,'loading');
 assert.equal(assessSectionLoad(empty,3000).state,'ready');
 assert.equal(assessSectionLoad(empty,3000).empty,true);
 assert.equal(assessSectionLoad(empty,3000).reason,'empty');
 // Empty shifts section is loaded even if a widget still reports busy.
 assert.equal(assessSectionLoad({...empty,hasLoadingIndicator:true},3000).state,'ready');
 // New user, no heading rendered yet: empty copy alone is loaded fast,
 // the guide explains instead of loading what does not exist.
 const bareEmpty={hasHeading:false,hasContent:false,hasLoadingIndicator:true,hasEmptyState:true};
 assert.equal(assessSectionLoad(bareEmpty,500).state,'loading');
 assert.equal(assessSectionLoad(bareEmpty,1500).state,'ready');
 assert.equal(assessSectionLoad(bareEmpty,1500).empty,true);
 // Honest timeout instead of inventing content.
 assert.equal(assessSectionLoad(loading,TOUR_LOAD_TIMEOUT_MS).state,'timeout');
 assert.match(TOUR_COPY.ru.loading('График',7),/Загружаю раздел «График»… 7 с/);
 assert.match(TOUR_COPY.ru.loadTimeout('График',15),/не загрузился за 15 с/);
 assert.equal(TOUR_COPY.ru.waitMore,'Подождать ещё');
 // Shown seconds never run past the promised 15-second limit, even
 // when a re-measure happens long after the wait ended (live defect:
 // «не загрузился за 99 с»).
 assert.equal(tourLoadDisplaySeconds(0),0);
 assert.equal(tourLoadDisplaySeconds(8400),8);
 assert.equal(tourLoadDisplaySeconds(TOUR_LOAD_TIMEOUT_MS),15);
 assert.equal(tourLoadDisplaySeconds(99000),15);
 // A step that already loaded stays finished: after the guide
 // closes the rate window itself, the elements leaving the screen
 // must not flip it back to loading/timeout.
 const gone={state:'loading',empty:false,reason:'no-content'};
 assert.equal(latchTourLoadState(gone,true).state,'ready');
 assert.equal(latchTourLoadState({...gone,state:'timeout'},true,true).empty,true);
 assert.equal(latchTourLoadState(gone,false).state,'loading');
 assert.equal(latchTourLoadState({state:'ready',empty:true},false).empty,true);
 // Manual advance only: no auto-advance helper, no progress bar.
 const tourSource=readFileSync(new URL('../src/hosted/assistant-tour.ts',import.meta.url),'utf8');
 assert.doesNotMatch(tourSource,/tourAutoAdvanceMs/);
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.match(assistant,/assessSectionLoad\(probe,elapsed\)/);
 // Ready is latched, shown seconds are capped at the limit, and
 // the loading poll runs until the timeout itself instead of
 // freezing the card at 8 s.
 assert.match(assistant,/latchTourLoadState\(probed,/);
 assert.match(assistant,/tourLoadDisplaySeconds\(elapsed\)/);
 assert.match(assistant,/state==='loading'/);
 assert.doesNotMatch(assistant,/Math\.floor\(elapsed\/1000\)/);
 assert.match(assistant,/tourCopy\.loading\(step\.title,load\.seconds\)/);
 assert.match(assistant,/tourCopy\.waitMore/);
 assert.match(assistant,/probeTourStep/);
 // Only the elements the step text names are highlighted, in order;
 // no primary-looking-button heuristic may substitute a foreign
 // button (live defect: absence button framed on «Мой кабинет»).
 assert.doesNotMatch(assistant,/tourKeyButton|is-key/);
 assert.match(assistant,/data-tour-element="\$\{key\}"/);
 assert.match(assistant,/tourElementIndex\(found\.length,readyFor\)/);
 assert.match(assistant,/ai-cursor is-guide/);
 // Frame/cursor only on real section elements, never on the card:
 // targets exclude the tour's own DOM, placement uses the measured
 // card size, and a frame under the card is hidden, not drawn on it.
 assert.match(assistant,/TOUR_OWN/);
 assert.match(assistant,/tourAbsenceButton/);
 assert.match(assistant,/tourCardSize/);
 assert.match(assistant,/underCard\(tourRect\)/);
 assert.doesNotMatch(assistant,/ai-tour-dim/);
 const css=readFileSync(new URL('../src/styles/ai-assistant.css',import.meta.url),'utf8');
 // Transparent card, full text, buttons wrap inside the card (never
 // cut off at the screen edge); loading text wraps normally.
 assert.doesNotMatch(css,/-webkit-line-clamp/); // full text, manual next
 assert.match(css,/\.ai-tour-loading\{[^}]*overflow-wrap:normal/);
 assert.match(css,/\.ai-tour-actions\{[^}]*flex-wrap:wrap/);
 // Button labels wrap inside the button, never clipped at the
 // edges («Подождать ещё» lost its first/last letters live).
 assert.match(css,/\.ai-tour-actions button\{[^}]*white-space:normal[^}]*overflow:visible/);
 assert.doesNotMatch(css,/\.ai-tour-actions button\{[^}]*text-overflow:ellipsis/);
 assert.match(css,/\.ai-tour-card-head strong\{[^}]*white-space:normal/);
 assert.match(css,/max-height:min\(250px,42dvh\)/);
});

test('visible cursor: plan, press, stop and reduced motion',()=>{
 const plan=planCursorMove({x:0,y:0},{x:300,y:400});
 assert.equal(plan.animated,true);
 assert.ok(plan.durationMs>=380&&plan.durationMs<=950);
 assert.ok(plan.pressMs>0);
 const reduced=planCursorMove({x:0,y:0},{x:300,y:400},{reducedMotion:true});
 assert.equal(reduced.animated,false);
 assert.equal(reduced.durationMs,0);
 assert.deepEqual(reduced.from,reduced.to); // appears at target, no travel
 // Stop before the press: handler must not run. After done: no-op.
 assert.equal(nextCursorPhase('move','stop'),'stopped');
 assert.equal(nextCursorPhase('press','stop'),'stopped');
 assert.equal(cursorShouldRunHandler('stopped'),false);
 assert.equal(nextCursorPhase('move','arrived'),'press');
 assert.equal(nextCursorPhase('press','pressed'),'done');
 assert.equal(cursorShouldRunHandler('done'),true);
 assert.equal(nextCursorPhase('done','stop'),'done');
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.match(assistant,/runWithCursor/);
 assert.match(assistant,/prefers-reduced-motion: reduce/);
 assert.match(assistant,/ai-cursor-stop/);
 assert.match(assistant,/aria-live="polite"/);
 assert.match(assistant,/e\.key==='Escape'\)stopCursor/);
 // The cursor never clicks the DOM itself.
 assert.doesNotMatch(assistant,/cursor[^\\n]*\\.click\\(\\)/);
 const css=readFileSync(new URL('../src/styles/ai-assistant.css',import.meta.url),'utf8');
 assert.match(css,/\.ai-cursor\{[^}]*pointer-events:none/);
 assert.match(css,/@media \(prefers-reduced-motion:reduce\)\{[\s\S]*?\.ai-cursor[^{]*\{transition:none\}/);
});

test('reload and refresh soft-refresh the section, diagnostics keep context',()=>{
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(assistant,/window\\.location\\.reload/);
 assert.match(assistant,/action\\.type==='reload'\\|\\|action\\.type==='refresh'/);
 assert.match(assistant,/dispatchSoftRefresh/);
 const sent=[];
 const fakeTarget={dispatchEvent(event){sent.push(event.type);return true}};
 const names=dispatchSoftRefresh({section:'timecards',organizationId:'org'},fakeTarget);
 assert.deepEqual(names,[...SOFT_REFRESH_EVENTS,'focus']);
 assert.ok(sent.includes('timeax-timecards-changed'));
 setDiagnosticSection('timecards');
 recordDiagnostic('error','read.failed.timeout',9000);
 const snapshot=diagnosticSnapshot({section:'timecards',online:false,cacheAgeMs:42000});
 assert.equal(snapshot[0].label,'screen:timecards');
 assert.ok(snapshot.some(e=>e.label==='network.offline'));
 assert.ok(snapshot.some(e=>e.label==='cache.age'&&e.ms===42000));
 const failed=snapshot.find(e=>e.label==='read.failed.timeout');
 assert.equal(failed.section,'timecards'); // which screen the read failed on
 // Soft refresh did not wipe diagnostics.
 assert.ok(diagnosticSnapshot({section:'timecards'}).some(e=>e.label==='section.soft-refresh'));
});

test('tour shows the visible path: menu, menu item, opened section',()=>{
 // Phones: cursor opens the menu first, then presses the item.
 assert.deepEqual(tourNavigationPhases({path:'/workspace/org/schedule'},true),
  ['menu-button','menu-item','section']);
 // Wider screens: menu already visible, path starts at the item.
 assert.deepEqual(tourNavigationPhases({path:'/workspace/org/schedule'},false),
  ['menu-item','section']);
 // Assistant step has no menu path.
 assert.deepEqual(tourNavigationPhases({},true),['section']);
 assert.match(TOUR_COPY.ru.openingMenu,/Открываю меню/);
 assert.match(TOUR_COPY.ru.openingSection('График'),/Открываю в меню раздел «График»/);
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 // Real menu button and real menu link are pressed by the cursor run,
 // the section opens through the person's own path.
 assert.match(assistant,/\.portal-mobile-menu/);
 assert.match(assistant,/tourNavigationPhases\(step,/);
 assert.match(assistant,/menuButton\.click\(\)/);
 assert.match(assistant,/target\.click\(\)/);
 assert.match(assistant,/tourCopy\.openingSection\(step\.menuLabel\?\?step\.title\)/);
 // While walking the menu path the guide neither closes the menu nor
 // explains the previous section; load clock starts at the section.
 assert.match(assistant,/tourNav\.phase!=='section'/);
 assert.match(assistant,/Still walking the visible menu path/);
 // Leaving mid-path does not strand an open menu.
 assert.match(assistant,/\.portal-mobile-close'\)\?\.click\(\)/);
 // Direct navigation stays only as a fallback without a menu item.
 assert.match(assistant,/No visible menu item for this path/);
});

test('worker tour shows own rate and template buttons, agency does not',()=>{
 const worker=buildTourSteps('worker','agency',
  menu(['home','timecards','schedule','messages','notifications','payslips']),'ru',
  {personalRate:{basis:'net',cents:2400}});
 const rate=worker.find(s=>s.id==='personal-rate');
 assert.equal(rate.menuTarget,'personal-rate-menu');
 assert.match(rate.text,/netto 24,00 zł/);
 assert.match(rate.text,/предварительная сумма заработка/);
 const templates=worker.find(s=>s.id==='templates');
 assert.match(templates.text,/создай шаблон с 7 до 15/);
 assert.match(templates.text,/Расставить шаблоны/);
 assert.match(templates.text,/режима площадки/);
 const noRate=buildTourSteps('worker','agency',menu(['home']),'ru');
 assert.match(noRate.find(s=>s.id==='personal-rate').text,/вводите свою ставку/);
 const agency=buildTourSteps('agency_admin','agency',menu(['home','workers']),'ru');
 assert.ok(!agency.some(s=>s.id==='personal-rate'||s.id==='templates'));
 // Rate step walks menu -> rate field; templates step opens home panel.
 assert.deepEqual(tourNavigationPhases(rate,true),['menu-button','menu-item','section']);
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.match(assistant,/personal-rate-menu/);
 assert.match(assistant,/data-tour-section="personal-rate"/);
 const cabinet=readFileSync(new URL('../src/hosted/HostedCabinet.tsx',import.meta.url),'utf8');
 assert.match(cabinet,/data-tour="personal-rate-menu"/);
 assert.match(cabinet,/role=\{access\.membership\.role\}/);
 const shortcuts=readFileSync(new URL('../src/hosted/WorkerTemplateShortcuts.tsx',import.meta.url),'utf8');
 assert.match(shortcuts,/data-tour-section="templates"/);
 assert.match(shortcuts,/data-tour-action="templates"/);
});

test('tour ends back in the main cabinet, empty sections explain fast',()=>{
 for(const [role,kind,sections] of [
  ['worker','agency',['home','timecards','schedule','messages','notifications','payslips']],
  ['agency_admin','agency',['home','setup','workers','timecards','payslips','settings']],
  ['team_leader','factory',['home','workers','schedule','timesheets']],
  ['factory_admin','factory',['home','setup','workers','settings']]]){
  const steps=buildTourSteps(role,kind,menu(sections),'ru');
  const last=steps.at(-1);
  assert.equal(last.id,'return-home',role);
  assert.equal(last.target,'home',role);
  assert.equal(last.path,'/workspace/org/home',role);
  assert.equal(last.title,'Label home',role); // real menu label
  assert.match(last.text,/главный кабинет/);
  assert.match(last.text,/Готово/);
  // Visible menu path home, same as every section step.
  assert.deepEqual(tourNavigationPhases(last,true),
   ['menu-button','menu-item','section']);
 }
 assert.match(TOUR_COPY.ru.emptyNote,/Данных здесь пока нет/);
 assert.match(TOUR_COPY.ru.loadingWait,/15 секунд/);
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 // Empty-state copy of all sections + rendered empty blocks are probed,
 // the card appends the honest no-data note, last button is «Готово».
 assert.match(assistant,/пока нет/);
 assert.match(assistant,/brak \(danych/);
 assert.match(assistant,/\.empty-state,\.template-empty,\.preview-empty-state/);
 assert.match(assistant,/load\.empty\?' '\+tourCopy\.emptyNote/);
 assert.match(assistant,/last\?tourCopy\.done:tourCopy\.close/);
});

test('step highlights only the elements its text names, in order',()=>{
 const worker=buildTourSteps('worker','agency',
  menu(['home','timecards','schedule','messages','notifications','payslips']),'ru');
 // «Мой кабинет» talks about hours, shifts, preliminary net and the
 // calendar — exactly those, in that order; the absence button is
 // not among them and belongs only to the absence step's probe.
 assert.deepEqual(worker.find(s=>s.id==='home').elements,
  ['home-hours','home-shifts','home-earnings','home-calendar']);
 assert.deepEqual(worker.find(s=>s.id==='personal-rate').elements,
  TOUR_STEP_ELEMENTS['personal-rate']);
 assert.deepEqual(worker.find(s=>s.id==='templates').elements,
  ['templates-panel','templates-add']);
 assert.deepEqual(worker.find(s=>s.id==='absence').elements,
  ['absence-form','absence-send']);
 for(const step of worker){
  if(['home','personal-rate','templates','absence'].includes(step.id))continue;
  assert.equal(step.elements,undefined,step.id); // heading only
 }
 const agency=buildTourSteps('agency_admin','agency',menu(['home','workers']),'ru');
 assert.equal(agency.find(s=>s.id==='home').elements,undefined);
 // Sequence: one element at a time, stays on the last, no wrap.
 assert.equal(tourElementIndex(4,0),0);
 assert.equal(tourElementIndex(4,TOUR_ELEMENT_DWELL_MS-1),0);
 assert.equal(tourElementIndex(4,TOUR_ELEMENT_DWELL_MS),1);
 assert.equal(tourElementIndex(4,TOUR_ELEMENT_DWELL_MS*3),3);
 assert.equal(tourElementIndex(4,TOUR_ELEMENT_DWELL_MS*99),3);
 assert.equal(tourElementIndex(0,5000),-1);
 // Markers live on the real components the text names.
 const summary=readFileSync(new URL('../src/hosted/WorkerMonthlySummary.tsx',import.meta.url),'utf8');
 assert.match(summary,/data-tour-element=\{index===0\?'home-hours':index===1\?'home-shifts'/);
 assert.match(summary,/data-tour-element="home-earnings"/);
 const calendar=readFileSync(new URL('../src/hosted/WorkerCalendar.tsx',import.meta.url),'utf8');
 assert.match(calendar,/data-tour-element="home-calendar"/);
 const shortcuts=readFileSync(new URL('../src/hosted/WorkerTemplateShortcuts.tsx',import.meta.url),'utf8');
 assert.match(shortcuts,/data-tour-element="templates-panel"/);
 assert.match(shortcuts,/data-tour-element="templates-add"/);
 const drawer=readFileSync(new URL('../src/hosted/PersonalPayDrawer.tsx',import.meta.url),'utf8');
 assert.match(drawer,/data-tour-element="personal-rate-amount"/);
 assert.match(drawer,/data-tour-element="personal-rate-basis"/);
 // The guide scrolls to each shown element and a touch freezes it.
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 assert.match(assistant,/elementChanged/);
 assert.match(assistant,/freezeSequence/);
 assert.match(assistant,/tourElementRef\.current\.frozen/);
 // Rate step: after showing the field and netto/brutto, the guide
 // itself presses the drawer × visibly and closes the window it
 // opened; early Next does the same before continuing. The person
 // closes nothing by hand, and a touch inside the drawer (typing)
 // freezes the auto-close.
 assert.match(assistant,/rateDrawerCloseButton/);
 assert.match(assistant,/step\.id==='personal-rate'[\s\S]*?runWithCursor\(closeButton\.getAttribute\('aria-label'\)/);
 assert.match(assistant,/Moving on before the guide closed the drawer itself/);
 assert.match(assistant,/closest\?\.\('\.ai-tour,\.ai-assistant-panel,\.ai-assistant-dock'\)/);
});

test('rate step presses the real menu item, heading only for section steps',()=>{
 const worker=buildTourSteps('worker','agency',
  menu(['home','timecards','schedule','messages','notifications','payslips']),'ru');
 const rate=worker.find(s=>s.id==='personal-rate');
 // Visible path presses «Рассчитать зарплату», and says so.
 assert.equal(rate.menuTarget,'personal-rate-menu');
 assert.equal(rate.menuLabel,'Рассчитать зарплату');
 assert.equal(TOUR_RATE_MENU_LABEL.pl,'Oblicz wynagrodzenie');
 assert.equal(TOUR_RATE_MENU_LABEL.uk,'Розрахувати зарплату');
 assert.equal(TOUR_RATE_MENU_LABEL.en,'Calculate pay');
 // Templates/absence live on the home screen: the path presses the
 // home item and is labelled with its real label, not the step title.
 assert.equal(worker.find(s=>s.id==='templates').menuLabel,'Label home');
 assert.equal(worker.find(s=>s.id==='absence').menuLabel,'Label home');
 // Heading is a target only when the step is about the section
 // itself; element/button steps frame what their text names.
 for(const id of ['home','personal-rate','templates','absence','assistant'])
  assert.equal(tourStepUsesHeading(worker.find(s=>s.id===id)),false,id);
 for(const id of ['timecards','schedule','messages','notifications','payslips','return-home'])
  assert.equal(tourStepUsesHeading(worker.find(s=>s.id===id)),true,id);
 const agency=buildTourSteps('agency_admin','agency',menu(['home','workers']),'ru');
 assert.equal(tourStepUsesHeading(agency.find(s=>s.id==='home')),true);
 const assistant=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');
 // The named menu item never falls through to the home link: the
 // rate item below the menu fold was replaced by «Мой кабинет» and
 // the rate window never opened (live defect 2027-01-02).
 assert.match(assistant,/never fall through to/);
 assert.match(assistant,/tourMenuLink\(step,true\)/);
 assert.match(assistant,/scroll it into the menu's/);
 assert.match(assistant,/press the\s*\n?\s*\/\/ real item itself/);
 assert.match(assistant,/openingSection\(step\.menuLabel\?\?step\.title\)/);
 // Element steps are ready by their named elements (rate window
 // open), with no heading target; absence frames its button only.
 assert.match(assistant,/step\.elements\.filter\(name=>tourStepElement\(name\)\)/);
 assert.match(assistant,/heading:button,key:null/);
 assert.doesNotMatch(assistant,/heading:button\?\?heading/);
 assert.match(assistant,/tourStepUsesHeading\(step\)\s*\n?\s*\|\|step\.id==='absence'/);
 // The 38px templates «+» button is highlightable too.
 assert.match(assistant,/templates\s*\n?\s*\/\/ «\+» button is 38px/);
});
