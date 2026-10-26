/*
 * What each view is allowed to show.
 *
 * The customer and the agent read the same page; the only thing that
 * separates them is a CSS class on the shell. That makes the split easy
 * to get wrong in a way no other test would catch: a section added
 * without the agent-only class is immediately visible to customers, and
 * the two things that must never be — the draft note written *about*
 * the customer, and the boxes asking whether the tool did its job —
 * both sit in the middle of the same column as everything else.
 *
 * These assertions read the template rather than a rendered page: the
 * markup is the only place this is decided, and a DOM is not needed to
 * tell whether a class is on an element.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const html = fs.readFileSync(path.join(SRC, 'template.html'), 'utf8');
const ui = fs.readdirSync(path.join(SRC, 'ui'))
  .map(f => fs.readFileSync(path.join(SRC, 'ui', f), 'utf8')).join('\n');

/* the id -> what a customer would be reading if it leaked */
const AGENT_ONLY = {
  'sec-wu': 'the explanation drafted for an agent to send',
  'sec-rm': 'the team-only remarks box',
  'sec-fb': 'the question asking whether the tool helped',
};

function section(id){
  const m = new RegExp(`<div class="([^"]*)"[^>]*id="${id}"`).exec(html);
  assert.ok(m, `the template has no section #${id}`);
  return m[1].split(/\s+/);
}

test('sections meant for the agent are not in the customer view', () => {
  for (const [id, what] of Object.entries(AGENT_ONLY)) {
    assert.ok(section(id).includes('agent-only'),
      `${what} (#${id}) would be visible to customers`);
  }
});

test('agent-only is hidden by default and shown only inside the agent shell', () => {
  assert.match(html, /\.agent-only\{display:none\}/,
    'hidden by default, so a section forgotten in a later edit fails closed');
  assert.match(html, /\.shell\.agent \.agent-only\{display:block\}/);
});

test('the customer keeps the parts of the page that are about their bill', () => {
  /* The split is about audience, not about hiding detail: a customer
     who wants the reconciliation or the provenance of a figure should
     still get it. Only these three are withheld. */
  for (const id of ['sec-chg','sec-pay','sec-ph']) {
    assert.ok(!section(id).includes('agent-only'),
      `#${id} explains the customer's own bill and should stay in their view`);
  }
});

test('the ticket router is gone from the page, not merely hidden', () => {
  assert.ok(!/Route this ticket/.test(html), 'the rail still carries the routing panel');
  assert.ok(!/id="route"/.test(html), 'the routing panel markup is still in the template');
  assert.ok(!/\$\('route'\)/.test(ui), 'the renderer still writes to the routing panel');
});

/*
 * Handlers are wired by name in HTML attributes and defined in modules
 * the build concatenates into one global scope. Nothing checks the two
 * agree — a renamed or mistyped handler is a button that looks live and
 * does nothing, and only on click.
 */
test('every button in the template calls a function that exists', () => {
  const called = [...html.matchAll(/onclick="([a-zA-Z_$][\w$]*)\(/g)].map(m => m[1]);
  assert.ok(called.length >= 8, 'expected the template to wire up several buttons');
  const missing = [...new Set(called)].filter(fn =>
    !new RegExp(`function ${fn}\\s*\\(`).test(ui));
  assert.deepEqual(missing, [], `wired to nothing: ${missing.join(', ')}`);
});

test('the helpfulness block has every element the renderer paints', () => {
  for (const id of ['h-fb','fb-q','fb-yes','fb-no','fb-why','fb-label','fb-text','fb-send','fb-note','fb-done']) {
    assert.ok(html.includes(`id="${id}"`), `#${id} is painted by renderFeedback() but absent from the template`);
  }
  assert.match(html, /id="fb-why"[^>]*hidden/,
    'the reason box must start hidden — it is only asked for after a no');
});

test('the reason for a no is mandatory, and refused rather than silently dropped', () => {
  const fn = /function sendRating\(\)\{[\s\S]*?\n\}/.exec(ui);
  assert.ok(fn, 'sendRating() not found');
  assert.match(fn[0], /if\(!text\)\{[^}]*return/,
    'an empty reason must stop the send');
  const guard = fn[0].indexOf('if(!text)');
  assert.ok(guard < fn[0].indexOf('recordFeedback'),
    'the empty check has to come before anything is recorded');
});

test('both answers reach the team, not only the complaints', () => {
  /* A sheet that only ever receives failures cannot tell you whether
     the tool is working — it can only tell you how it broke. */
  assert.match(ui, /verdict:'helpful'/);
  assert.match(ui, /verdict:'not_helpful'/);
  assert.match(ui, /verdict:'remark'/);
});

test('ratings carry the same PII-free payload as a remark', () => {
  /* remarkContext() is the allowlist. Anything that posts to the sheet
     has to go through it rather than assembling its own bill summary. */
  const posts = [...ui.matchAll(/recordFeedback\(\{[\s\S]*?\}\)/g)].map(m => m[0]);
  assert.ok(posts.length >= 3, `expected every sender to use recordFeedback, saw ${posts.length}`);
  for (const p of posts) {
    assert.match(p, /bill:remarkContext\(/, `a sender builds its own payload: ${p}`);
  }
});
