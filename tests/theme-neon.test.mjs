import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

test('Neon theme glows: layered background, lit cards, gradient primary', () => {
  const css = read('../src/styles/theme-neon.css');
  // Layered night background: blue, violet and green radial glows.
  assert.match(css, /radial-gradient\(ellipse 90% 55% at 88% -5%, rgb\(38 110 255/);
  assert.match(css, /radial-gradient\(ellipse 70% 50% at -12% 22%, rgb\(122 63 255/);
  assert.match(css, /radial-gradient\(ellipse 65% 45% at 55% 112%, rgb\(22 199 132/);
  // Cards/panels carry a lit edge and outer glow, not a flat fill.
  assert.match(css, /\.dashboard-panel, \.action-panel/);
  assert.match(css, /inset 0 1px 0 rgb\(166 255 94 \/ \.22\)/);
  assert.match(css, /0 0 26px rgb\(47 120 255 \/ \.16\)/);
  // Primary button is a lime-to-mint gradient with a real glow.
  assert.match(css, /\.button--primary \{\s*background: linear-gradient\(135deg, #d2ff8f 0%, var\(--accent\) 42%, #4dffb8 100%\)/);
  assert.match(css, /0 0 28px var\(--neon-glow\)/);
  // Sidebar/topline seams and the assistant dock join the theme.
  assert.match(css, /\.portal-sidebar \{/);
  assert.match(css, /\.ai-tour-button, \.ai-assistant-fab/);
  // Every rule stays inside the neon theme.
  const selectors = css.split('\n').filter((line) => /^[a-z.*#\[:]/i.test(line));
  assert.ok(selectors.every((line) => line.startsWith(':root[data-theme="neon"]')), selectors.join('\n'));
});

test('Neon glow stays cheap on phones and does not trap scrolling', () => {
  const css = read('../src/styles/theme-neon.css').replace(/\/\*[\s\S]*?\*\//g, '');
  // Static paint only: no animation, no fixed blur repaint per frame.
  assert.doesNotMatch(css, /animation|@keyframes|backdrop-filter/);
  // The rejected phone softening (solid cabinet, shrunk shadows, dead
  // primary glow) is gone from the cabinet stylesheet.
  const cabinetCss = read('../src/styles/hosted-cabinet.css');
  assert.doesNotMatch(cabinetCss, /--shadow-soft:0 2px 8px/);
  assert.doesNotMatch(cabinetCss, /\.hosted-cabinet \.button--primary\{box-shadow:none\}/);
  // Page edges still use clip, so the reverse scroll gesture is free.
  const globalCss = read('../src/styles/global.css');
  assert.match(globalCss, /html, body, #root \{ width: 100%; min-width: 0; overflow-x: hidden; overflow-x: clip; \}/);
});
