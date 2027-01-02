import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path)=>readFileSync(new URL(path,import.meta.url),'utf8');
const aiCss=read('../src/styles/ai-assistant.css');
const authCss=read('../src/styles/auth-assistant.css');
const globalCss=read('../src/styles/global.css');
const calendarCss=read('../src/styles/worker-hosted-calendar.css');
const assistant=read('../src/hosted/AiAssistant.tsx');
const scrollLock=read('../src/shared/scroll-lock.ts');
const anchorScroll=read('../src/shared/smooth-anchor-scroll.ts');

test('always-visible dock has no backdrop blur, open surfaces keep it',()=>{
 // Dock buttons repaint on every scroll frame; fixed blur stutters iPhone.
 const tourButton=aiCss.match(/\.ai-tour-button\{[^}]*\}/)[0];
 const fab=aiCss.match(/\.ai-assistant-fab\{[^}]*\}/)[0];
 assert.doesNotMatch(tourButton,/backdrop-filter/);
 assert.doesNotMatch(fab,/backdrop-filter/);
 // Readability without blur comes from near-opaque gradients.
 assert.match(tourButton,/rgb\(244 250 238\/\.96\)/);
 assert.match(fab,/rgb\(244 250 238\/\.96\)/);
 // Open panel, tour card and people plaque keep the glass blur.
 assert.match(aiCss,/\.ai-assistant-panel\{[^}]*backdrop-filter:blur\(22px\)/);
 assert.match(aiCss,/\.ai-tour-card\{[^}]*backdrop-filter:blur\(22px\)/);
 assert.match(aiCss,/\.ai-people-plaque\{[^}]*backdrop-filter:blur\(18px\)/);
 // Auth dock is always visible on landing/login too.
 const authFab=authCss.match(/\.auth-assistant-fab\{[^}]*\}/)[0];
 assert.doesNotMatch(authFab,/backdrop-filter/);
 assert.match(authCss,/\.auth-assistant-panel\{[^}]*backdrop-filter:blur\(16px\)/);
});

test('no global smooth scroll; anchors glide via the click handler',()=>{
 assert.doesNotMatch(globalCss,/html \{[^}]*scroll-behavior: smooth/);
 assert.match(globalCss,/html \{ min-width: 320px; scrollbar-gutter: stable; \}/);
 assert.match(anchorScroll,/a\[href\^="#"\]/);
 assert.match(anchorScroll,/scrollIntoView\(\{ behavior: reduced \? "auto" : "smooth"/);
 assert.match(anchorScroll,/prefers-reduced-motion/);
 for(const main of ['../src/main.tsx','../src/hosted/main.tsx'])
  assert.match(read(main),/installSmoothAnchorScroll\(\)/);
});

test('programmatic smooth scroll yields to the user touch',()=>{
 assert.match(assistant,/function guardSmoothScroll\(\)/);
 assert.match(assistant,/addEventListener\('touchstart',cancel/);
 assert.match(assistant,/behavior:'instant'/);
 // Every smooth glide in the assistant is guarded.
 const glides=assistant.match(/behavior:'smooth'/g)??[];
 const guards=assistant.match(/guardSmoothScroll\(\)/g)??[];
 assert.ok(guards.length>=glides.length-1,
  `guards ${guards.length} cover glides ${glides.length}`);
 // People walk stops on the person's own touch, frames stay.
 assert.match(assistant,/onTouch[\s\S]*?stopped:true/);
});

test('tour and people measuring is rAF-throttled, no intervals',()=>{
 assert.doesNotMatch(assistant,/setInterval\(measure/);
 assert.match(assistant,/requestAnimationFrame\(measure\)/);
 assert.match(assistant,/requestAnimationFrame\(\(\)=>\{frame=0;measure\(\)\}\)/);
 assert.match(assistant,/new MutationObserver\(schedule\)/);
 // Loading probe is a bounded timeout chain: it re-arms only while the
 // section loads or briefly after ready (element sequence), then stops.
 assert.match(assistant,/pollWhileLoading/);
 assert.match(assistant,/readyAt!==null&&Date\.now\(\)-readyAt<sequenceMs/);
 assert.match(assistant,/poll=window\.setTimeout\(pollWhileLoading,400\)/);
 assert.doesNotMatch(assistant,/setInterval\(pollWhileLoading/);
});

test('body scroll lock is one shared counter',()=>{
 assert.match(scrollLock,/let locks = 0/);
 assert.match(scrollLock,/locks \+= 1/);
 assert.match(scrollLock,/if \(locks === 0\) document\.body\.style\.overflow = savedOverflow/);
 for(const file of ['../src/hosted/HostedApp.tsx','../src/hosted/HostedLegalSheet.tsx',
  '../src/modules/workflows/components/RightDrawer.tsx',
  '../src/modules/workflows/components/WorkerProfile.tsx']){
  const source=read(file);
  assert.match(source,/lockBodyScroll\(\)/,file);
  assert.doesNotMatch(source,/body\.style\.overflow/,file);
 }
});

test('phone cabinet paint is cheap: solid background, small shadows',()=>{
 // Live video 2027-01-02: headings/cards/calendar ghosted and doubled
 // while scrolling — repaint lag from the theme radial-gradient over
 // the whole cabinet height plus 25-55px-blur shadows on every card.
 const cabinetCss=read('../src/styles/hosted-cabinet.css');
 const mobile=cabinetCss.match(/@media \(max-width:850px\)\{\s*:root\[data-theme\] \.hosted-cabinet\.portal-layout\{[^}]*\}/)[0];
 assert.match(mobile,/background:var\(--page\)/);
 assert.doesNotMatch(mobile,/gradient/);
 assert.match(mobile,/--shadow-soft:0 2px 8px/);
 assert.match(mobile,/--shadow:0 6px 18px/);
 // Kerning/ligature text rendering also ghosts on iOS scroll.
 assert.match(globalCss,/@media \(max-width:850px\)\{ :root\{ text-rendering:auto; \} \}/);
 // Fixed dock: own layer, small-blur shadow only.
 assert.match(aiCss,/\.ai-assistant-dock\{position:fixed;transform:translateZ\(0\)/);
 assert.doesNotMatch(aiCss,/\.ai-(tour-button|assistant-fab)\{[^}]*box-shadow:0 10px 28px/);
});

test('worker cabinet blocks reserve height while data waves arrive',()=>{
 assert.match(calendarCss,/\.worker-hosted-calendar \.worker-calendar\{grid-template-rows:auto repeat\(6,minmax\(44px,auto\)\)/);
 assert.match(calendarCss,/\.worker-day-panel\{min-height:230px\}/);
 assert.match(calendarCss,/\.worker-shortcut-surface \.quick-template-list\{min-height:52px\}/);
});
