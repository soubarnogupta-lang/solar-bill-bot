/*
 * The theme, checked as numbers rather than by eye.
 *
 * A retheme is exactly when contrast breaks without anyone noticing:
 * the colours are lifted from somewhere they looked fine — in
 * Lighthouse's case, from chips and 30px status dots — and then used
 * here for 11px captions and the figures off someone's bill. A colour
 * that reads at 2.5:1 is legible to whoever picked it on their own
 * monitor and gone on a phone in daylight, which is where an agent
 * standing in a customer's compound is reading it.
 *
 * Thresholds are WCAG AA: 4.5:1 for text, 3:1 for the large and
 * secondary material.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'template.html'), 'utf8');

/* the :root block is the single place the theme is declared */
const root = /:root\{([\s\S]*?)\}/.exec(html);
const TOKEN = {};
for (const m of root[1].matchAll(/--([\w-]+)\s*:\s*(#[0-9A-Fa-f]{3,8})/g)) TOKEN[m[1]] = m[2];

function luminance(hex){
  const h = hex.replace('#','');
  const full = h.length === 3 ? [...h].map(c => c + c).join('') : h;
  const [r,g,b] = [0,2,4].map(i => parseInt(full.slice(i,i+2),16) / 255)
    .map(c => c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4));
  return 0.2126*r + 0.7152*g + 0.0722*b;
}
const contrast = (fg,bg) => {
  const a = luminance(fg), b = luminance(bg);
  return (Math.max(a,b)+0.05) / (Math.min(a,b)+0.05);
};
const ratio = (fg,bg) => Math.round(contrast(fg,bg)*100)/100;

test('the theme declares every token the stylesheet spends', () => {
  const used = new Set([...html.matchAll(/var\(--([\w-]+)\)/g)].map(m => m[1]));
  const declared = new Set(Object.keys(TOKEN).concat(
    [...root[1].matchAll(/--([\w-]+)\s*:/g)].map(m => m[1])));
  const undeclared = [...used].filter(t => !declared.has(t));
  assert.deepEqual(undeclared, [], `used but never defined: ${undeclared.join(', ')}`);
});

test('body text is readable on both the card and the page', () => {
  for (const bg of ['card','paper']) {
    for (const ink of ['ink','ink-2']) {
      const r = ratio(TOKEN[ink], TOKEN[bg]);
      assert.ok(r >= 4.5, `--${ink} on --${bg} is ${r}:1, below 4.5`);
    }
  }
});

test('the quiet grey stays above the threshold for the small print it is used for', () => {
  /* --ink-3 carries captions, units and the technical hints beside a
     label. It is deliberately quiet and does not reach 4.5, but it
     must not drop below 3 — past that it stops being quiet and starts
     being unreadable. */
  const r = ratio(TOKEN['ink-3'], TOKEN.card);
  assert.ok(r >= 3, `--ink-3 on --card is ${r}:1, below 3`);
});

test('every semantic colour is readable on white and on its own wash', () => {
  for (const name of ['green','amber','red','blue','indigo']) {
    const wash = TOKEN[name + '-wash'];
    assert.ok(wash, `--${name}-wash is missing`);
    for (const [bg, label] of [[TOKEN.card,'--card'], [wash,`--${name}-wash`]]) {
      const r = ratio(TOKEN[name], bg);
      assert.ok(r >= 4.5, `--${name} on ${label} is ${r}:1, below 4.5`);
    }
  }
});

test('the reconciliation panel, which is dark, is readable too', () => {
  /* The one surface that stays dark on purpose: it is the tool showing
     its own working, and looking unlike the rest of the page is the
     point. That does not excuse it from being legible. */
  const panel = /\.recon\{background:(#[0-9A-Fa-f]{6}); color:(#[0-9A-Fa-f]{6})/.exec(html);
  assert.ok(panel, '.recon no longer declares a flat background and colour');
  const r = ratio(panel[2], panel[1]);
  assert.ok(r >= 4.5, `recon body text is ${r}:1 on its own background`);
});

test('the chart series stay distinguishable from each other', () => {
  /* Import, export and generation are read as three bars side by side.
     Two series that are close in luminance are the same bar to anyone
     who cannot separate them by hue. */
  const series = ['c-import','c-export','c-gen'].map(k => {
    assert.ok(TOKEN[k], `--${k} is missing`);
    return TOKEN[k];
  });
  for (let i = 0; i < series.length; i++)
    for (let j = i+1; j < series.length; j++)
      assert.ok(contrast(series[i], series[j]) >= 1.5,
        `${series[i]} and ${series[j]} differ by only ${ratio(series[i],series[j])}:1`);
});

test('nothing is left behind from the previous theme', () => {
  /* Tints mixed against the old indigo are the thing that makes a
     retheme look half-finished. */
  const stale = ['#1E3A8C','#101A2E','#43536E','#7A889F','#E9ECF2','#DCE1EA',
                 '#0B6B4A','#B26A11','#A82118','IBM Plex'];
  const found = stale.filter(c => html.includes(c));
  assert.deepEqual(found, [], `old theme values still in the stylesheet: ${found.join(', ')}`);
});

test('the page stays flat, the way the tool it matches is', () => {
  /* Lighthouse has no gradients and one barely-there shadow. Both are
     easy to reintroduce one rule at a time. */
  assert.ok(!/linear-gradient/.test(html), 'a gradient is back in the stylesheet');
  const shadows = [...html.matchAll(/box-shadow:(?!var\(--shadow\))([^;}]+)/g)].map(m => m[1].trim());
  assert.ok(shadows.length <= 2,
    `shadows declared outside the theme token: ${shadows.join(' | ')}`);
});
