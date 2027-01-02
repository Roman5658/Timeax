import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css=readFileSync(new URL('../src/styles/ai-assistant.css',import.meta.url),'utf8');
const tsx=readFileSync(new URL('../src/hosted/AiAssistant.tsx',import.meta.url),'utf8');

test('composer is a real auto-growing textarea, not a one-line input',()=>{
 assert.doesNotMatch(tsx,/<input[\s>]/);
 assert.match(tsx,/<textarea ref=\{inputRef\}[^>]*rows=\{1\}/);
 // Auto-grow resets height before measuring, caps at 132px, scrolls beyond.
 assert.match(tsx,/el\.style\.height='auto'/);
 assert.match(tsx,/Math\.min\(el\.scrollHeight\+border,132\)/);
 // Enter sends, Shift+Enter keeps a new line, IME composition is respected.
 assert.match(tsx,/event\.key==='Enter'&&!event\.shiftKey&&!event\.nativeEvent\.isComposing/);
 // Text wraps inside the field instead of running in one long line.
 assert.match(css,/\.ai-assistant-form textarea\{[^}]*white-space:pre-wrap/);
 assert.match(css,/\.ai-assistant-form textarea\{[^}]*overflow-wrap:anywhere/);
 assert.match(css,/\.ai-assistant-form textarea\{[^}]*font-size:16px/);
});

test('panel and composer row fit phone widths 320-430px',()=>{
 // Desktop/tablet: capped width with screen margins.
 assert.match(css,/\.ai-assistant-panel\{[^}]*width:min\(360px,calc\(100vw - 24px\)\)/);
 assert.match(css,/\.ai-assistant-panel\{[^}]*max-height:min\(540px,72dvh\)/); // never full height
 assert.match(css,/\.ai-assistant-panel\{[^}]*max-width:calc\(100vw - 24px\)/);
 assert.match(css,/\.ai-assistant-panel\{[^}]*box-sizing:border-box/);
 // Phone: both edges pinned, width derives from the viewport.
 const phone=css.slice(css.indexOf('@media (max-width:480px)'));
 assert.match(phone,/\.ai-assistant-panel\{left:max\(8px,env\(safe-area-inset-left\)\);\s*right:max\(8px,env\(safe-area-inset-right\)\)/);
 assert.match(phone,/\.ai-assistant-panel\{[^}]*width:auto/);
 // The textarea is the only flexible item and may shrink to zero basis.
 assert.match(css,/\.ai-assistant-form textarea\{flex:1 1 auto;min-width:0;width:0/);
 assert.match(css,/\.ai-assistant-form\{[^}]*width:100%;min-width:0;box-sizing:border-box/);
 // Send and voice are fixed 44px round buttons on the phone, voice label hidden.
 assert.match(css,/\.ai-assistant-form \.ai-assistant-send\{width:44px;height:44px;padding:0;border-radius:50%\}/);
 assert.match(phone,/\.ai-assistant-form \.ai-assistant-voice\{width:44px;height:44px;padding:0;border-radius:50%\}/);
 assert.match(phone,/\.ai-assistant-form \.ai-assistant-voice span\{display:none\}/);
 // Arithmetic: panel inner width minus fixed row parts leaves room for text.
 for(const vw of [320,360,390,430]){
  const panel=vw-16; // 8px margins each side
  const fixed=10+10+44+8+8+44; // form padding, voice, gaps, send
  assert.ok(panel-fixed>=180,`textarea room at ${vw}px: ${panel-fixed}px`);
 }
});

test('floating button stays fully on screen with safe-area insets',()=>{
 assert.match(css,/\.ai-assistant-dock\{[^}]*right:max\(14px,env\(safe-area-inset-right\)\)/);
 assert.match(css,/\.ai-assistant-dock\{[^}]*bottom:max\(14px,env\(safe-area-inset-bottom\)\)/);
 assert.match(css,/\.ai-assistant-dock\{[^}]*box-sizing:border-box;max-width:calc\(100vw - 28px\)/);
});

test('header buttons are labeled in words, panel collapses, phone keeps calendar visible',()=>{
 // Words, not bare icons: Tour, Hide/Show tour, Collapse/Expand, Close.
 assert.match(tsx,/className="ai-header-button" onClick=\{startTour\}>[\s\S]*?\{tourCopy\.tour\}/);
 assert.match(tsx,/tourHidden\?tourCopy\.showTourShort:tourCopy\.hideTourShort/);
 assert.match(tsx,/aria-label=\{tourHidden\?tourCopy\.showTour:tourCopy\.hideTour\}/);
 assert.match(tsx,/collapsed\?copy\.expand:copy\.collapse/);
 assert.match(tsx,/\{copy\.close\}/);
 assert.match(tsx,/collapse:'Свернуть',expand:'Развернуть'/);
 assert.match(tsx,/collapse:'Zwiń',expand:'Rozwiń'/);
 assert.match(tsx,/is-collapsed/);
 assert.match(css,/\.ai-assistant-panel header \.ai-header-button\{[^}]*border-radius:999px/);
 assert.match(css,/\.ai-assistant-panel\.is-collapsed\{[^}]*max-height:none/);
 // Phone: panel takes at most 58% of the height, so the section and
 // calendar above it stay visible; collapsed it is just the header bar.
 const phone=css.slice(css.indexOf('@media (max-width:480px)'));
 assert.match(phone,/max-height:min\(500px,58dvh\)/);
 for(const vh of [640,740,844]){
  assert.ok(Math.min(500,vh*0.58)<vh*0.62,`panel height at ${vh}px viewport`);
 }
 // Cursor stop pill sits above the dock and fits phone widths.
 assert.match(css,/\.ai-cursor-stop\{[^}]*max-width:calc\(100vw - 24px\)/);
 assert.match(css,/\.ai-cursor\{[^}]*pointer-events:none/);
});

test('tour hint is a compact card or plaque, not half the phone screen',()=>{
 assert.match(css,/\.ai-tour-card\.is-collapsed\{width:min\(420px,calc\(100vw - 16px\)\)/);
 assert.match(tsx,/ai-tour-collapse/);
 assert.match(tsx,/aria-expanded=\{!collapsed\}/);
 // Card caps at 42dvh on phones (full text, manual next); collapsed is one head row
 // plus one compact button row (~88px placement height).
 const phone=css.slice(css.indexOf('@media (max-width:640px){.ai-tour-card'));
 assert.match(phone,/max-height:min\(250px,42dvh\)/);
 assert.match(tsx,/height:88/);
});
