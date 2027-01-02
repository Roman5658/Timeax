import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isThemeName, readThemePreference, saveThemePreference, themeStorageKey } from "../src/app/theme-preference.ts";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

function luminance(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
    .reduce((total, x, i) => total + x * [.2126, .7152, .0722][i], 0);
}

test("Mouse theme is selectable everywhere themes are, with localized neutral labels", () => {
  const themeToggle = read("src/components/ThemeToggle.tsx");
  assert.match(themeToggle, /mouse: MouseThemeIcon/);
  assert.match(themeToggle, /themes.map/);
  assert.match(read("src/hosted/HostedCabinet.tsx"), /<ThemeToggle\/>/);
  assert.match(read("src/modules/auth/pages/SettingsPage.tsx"), /<ThemeToggle expanded\s*\/>/);
  const labels = { en: "Mouse", pl: "Myszka", ru: "Мышонок", uk: "Мишеня" };
  for (const [lang, label] of Object.entries(labels)) {
    const { common } = JSON.parse(read(`src/i18n/locales/${lang}.json`));
    assert.equal(common.mouse, label);
  }
  // No Disney name anywhere in the theme surface.
  for (const file of ["src/styles/theme-mouse.css", "src/components/ThemeToggle.tsx",
    "public/timeax-mouse-mascot.svg", "public/timeax-mouse-wink.svg",
    "public/timeax-mouse-pattern.svg", "public/timeax-mouse-ears.svg"]) {
    assert.doesNotMatch(read(file), /mickey|микки|disney/i, file);
  }
});

test("Mouse persists using the existing preference key and never changes defaults", () => {
  const entries = new Map();
  const storage = { getItem: (key) => entries.get(key), setItem: (key, value) => entries.set(key, value) };
  assert.equal(readThemePreference(storage, true), "dark");
  assert.equal(readThemePreference(storage, false), "light");
  assert.equal(isThemeName("mouse"), true);
  saveThemePreference(storage, "mouse");
  assert.equal(entries.get(themeStorageKey), "mouse");
  assert.equal(readThemePreference(storage, false), "mouse");
  assert.equal(readThemePreference(storage, true), "mouse");
});

test("Mouse text, statuses, inputs and focus stay readable on intended surfaces", () => {
  const css = read("src/styles/theme-mouse.css");
  const vars = Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*(#[\da-f]{6});/gi)].map(([, key, color]) => [key, color]));
  const pairs = [
    ["--ink", "--surface", 4.5], ["--ink", "--page", 4.5], ["--ink", "--surface-soft", 4.5],
    ["--muted", "--surface", 4.5], ["--muted", "--surface-muted", 4.5], ["--muted", "--mint", 4.5],
    ["--muted-strong", "--mint", 4.5], ["--ink-soft", "--surface", 4.5],
    ["--mouse-accent-ink", "--accent", 4.5], ["--mouse-accent-ink", "--mouse-accent-hover", 4.5],
    ["--mouse-active-ink", "--mint", 4.5], ["--mouse-active-ink", "--surface", 4.5],
    ["--mouse-warning-ink", "--mouse-warning-surface", 4.5],
    ["--mouse-error-ink", "--mouse-error-surface", 4.5],
    ["--mouse-success-ink", "--mouse-success-surface", 4.5],
    ["--mouse-info-ink", "--blue", 4.5], ["--mouse-absence-ink", "--violet", 4.5],
    ["--mouse-peach-ink", "--peach", 4.5],
    ["--ink", "--mouse-field", 4.5], ["--line-strong", "--mouse-field", 3],
    ["--theme-focus", "--surface", 3], ["--theme-focus", "--page", 3],
    ["--mouse-red", "--surface", 3], ["#fff8ec", "--navy-deep", 4.5],
    ["--mouse-accent-hover", "--navy-deep", 3],
  ];
  for (const [fg, bg, min] of pairs) {
    const [high, low] = [luminance(vars[fg] ?? fg), luminance(vars[bg] ?? bg)].sort((a, b) => b - a);
    const ratio = (high + .05) / (low + .05);
    assert.ok(ratio >= min, `${fg}/${bg}: ${ratio.toFixed(2)} < ${min}`);
  }
});

test("Mouse pattern, mascot and ears are local, static and confined to the theme", () => {
  const css = read("src/styles/theme-mouse.css");
  assert.ok(read("src/main.tsx").indexOf("theme-mouse.css") > read("src/main.tsx").indexOf("theme-aurora.css"));
  assert.ok(read("src/hosted/main.tsx").indexOf("theme-mouse.css") > read("src/hosted/main.tsx").indexOf("theme-aurora.css"));
  assert.match(css, /@media \(max-width: 560px\)/);
  assert.match(css, /pointer-events: none/);
  assert.ok(css.split("\n").filter((line) => /^[a-z.*#\[]/.test(line))
    .every((line) => line.startsWith(':root[data-theme="mouse"]')));
  for (const name of ["timeax-mouse-mascot.svg", "timeax-mouse-wink.svg",
    "timeax-mouse-pattern.svg", "timeax-mouse-ears.svg"]) {
    assert.ok(css.includes(`url("/${name}")`), name);
    assert.match(read(`public/${name}`), /^<svg [^>]+viewBox=/);
  }
  // Scroll safety: static paint only, no blur/animation machinery.
  assert.doesNotMatch(css, /backdrop-filter|animation|@keyframes|overflow-x/);
  assert.ok(!css.match(/\b(?:grid-template-columns|margin|padding)\s*:/));
});

test("More mice: pattern background, mascot slots and assistant ears", () => {
  const css = read("src/styles/theme-mouse.css");
  assert.match(css, /\.portal-layout\) \{[\s\S]*?background-image: var\(--mouse-pattern\)/);
  assert.match(css, /\.portal-sidebar, \.portal-topline, \.mobile-nav\) \{[\s\S]*?--mouse-pattern/);
  assert.match(css, /\.settings-card--appearance \{[\s\S]*?timeax-mouse-mascot\.svg/);
  assert.match(css, /\.workflow-stat-grid \.workflow-stat-card > \.stat-icon \{[\s\S]*?--mouse-stat-sticker/);
  assert.match(css, /nth-child\(2n\)[\s\S]*?timeax-mouse-wink\.svg/);
  assert.match(css, /\.empty-state-icon \{[\s\S]*?timeax-mouse-mascot\.svg/);
  assert.match(css, /\.ai-assistant-fab::before \{[\s\S]*?timeax-mouse-ears\.svg/);
  assert.match(css, /\.button--primary[\s\S]*?radial-gradient\(circle, rgba\(255, 255, 255/);
  assert.match(css, /@media \(forced-colors: active\) \{[\s\S]*?background-image: none;[\s\S]*?visibility: visible;/);
});
