const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const FAIL_COPY = require('../src/copy/fail.js');

/* Every code a parser can throw has to land on a screen that says
   something useful. A code with no entry silently degrades to the
   generic "Something went wrong while reading it", which tells the
   customer nothing and tells us nothing either — so the set of thrown
   codes and the set of copy keys are asserted against each other
   rather than kept in step by hand. */
const SRC = ['parsers/mp.js', 'parsers/jvvnl.js', 'parsers/uppcl.js', 'parsers/msedcl.js', 'parsers/index.js', 'parsers/extract.js', 'ui/app.js'];
/* DISCOM identifiers share the `code:` key shape but are not failures. */
const NOT_FAILURES = new Set(['MPCZ', 'MPEZ', 'MPWZ']);

function thrownCodes() {
  const codes = new Set();
  for (const rel of SRC) {
    const s = fs.readFileSync(path.join(__dirname, '..', 'src', rel), 'utf8');
    for (const m of s.matchAll(/code:\s*'([A-Z][A-Z_0-9]+)'/g)) {
      if (!NOT_FAILURES.has(m[1])) codes.add(m[1]);
    }
  }
  return [...codes].sort();
}

test('every thrown error code has failure copy', () => {
  const missing = thrownCodes().filter(c => !FAIL_COPY[c]);
  assert.deepStrictEqual(missing, [], 'codes with no entry in copy/fail.js: ' + missing.join(', '));
});

test('failure copy is well formed', () => {
  for (const [code, v] of Object.entries(FAIL_COPY)) {
    assert.ok(Array.isArray(v) && v.length === 2, code + ' should be [title, body]');
    assert.ok(v[0] && v[0].length > 5, code + ' needs a title');
    assert.ok(v[1] && v[1].length > 20, code + ' needs a body that explains what to do');
  }
});

/* These screens are shown before we know which state the bill came
   from, so pointing at one state's portal sends the other state's
   customers somewhere that does not have their bill. Naming the DISCOMs
   is fine — the two "which states do you support" messages exist to do
   exactly that. What must not appear is a web address to go to. */
test("failure copy never sends the customer to another state's portal", () => {
  const A_WEB_ADDRESS = /[a-z0-9-]+(\.[a-z0-9-]+)*\.(in|com|org|net|gov)/i;
  const offenders = Object.entries(FAIL_COPY)
    .filter(([, v]) => A_WEB_ADDRESS.test(v.join(' ')))
    .map(([code]) => code);
  assert.deepStrictEqual(offenders, [], 'web addresses in: ' + offenders.join(', '));
});
