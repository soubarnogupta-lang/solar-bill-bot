const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { remarkContext } = require('../src/engine/remark.js');

/* remarks-sheet.gs runs in Google's runtime, not here, so it is checked
   as text. The one thing worth guarding is that its header row and the
   row it appends stay the same length: the file's own comment warns
   that a column added anywhere but the end puts every existing row's
   data under the wrong heading, and nothing else catches that. A
   mismatch corrupts the sheet silently -- the rows still arrive. */
test('the sheet script appends exactly as many values as it has headers', () => {
  const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'remarks-sheet.gs'), 'utf8');

  const headers = src.match(/var HEADERS = \[([\s\S]*?)\];/)[1].match(/'[^']*'/g).map(s => s.slice(1, -1));
  const body = src.match(/appendRow\(\[([\s\S]*?)\n    \]\);/)[1];

  /* split on top-level commas only: `.join(', ')` has one inside a
     string, and num_(...) calls have them inside parentheses */
  const vals = [];
  let depth = 0, quote = null, cur = '';
  for (const ch of body) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === "'" || ch === '"') { quote = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { vals.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) vals.push(cur.trim());

  assert.equal(headers.length, vals.filter(Boolean).length,
    'HEADERS and appendRow must stay the same length');
  assert.equal(headers[headers.length - 3], 'Verdict', 'Verdict stays third from last');
  assert.ok(headers.includes('Engine') && headers.includes('DISCOM'));
});

/* The payload is an allowlist precisely so a field added to the bill
   object cannot leak in. These are the fields that make a remark
   triageable now that two engines exist. */
test('a remark says which engine and DISCOM produced it', () => {
  const mp = remarkContext({
    bill: { engine: 'mp', discomName: 'MP Madhya Kshetra', capacity: 5, carryForward: 612.87, residual: 0 },
    recon: { slabScale: 1.033333 }, delta: 0, confidence: 'high', dx: [{ id: 'X' }],
    prov: { verify: [] },
  });
  assert.equal(mp.engine, 'mp');
  assert.equal(mp.discom, 'MP Madhya Kshetra');
  assert.equal(mp.slabScale, 1.033333);
  assert.equal(mp.carryForward, 612.87);

  /* an MSEDCL bill has none of the MP fields and must still say so
     explicitly rather than omitting the key */
  const mh = remarkContext({
    bill: { city: 'Nasik' }, recon: {}, delta: 0, confidence: 'high',
    dx: [{ id: 'Y' }], prov: { verify: [] },
  });
  assert.equal(mh.engine, 'msedcl', 'defaults to msedcl, never undefined');
  assert.equal(mh.discom, null);
  assert.equal(mh.slabScale, null);
  assert.equal(mh.carryForward, null);

  /* and the allowlist still excludes anything identifying */
  const leaky = remarkContext({
    bill: { engine: 'mp', name: 'A REAL NAME', consumerNo: '1234567890', agreementNo: 'AG999' },
    recon: {}, delta: 0, confidence: 'low', dx: [{ id: 'Z' }], prov: { verify: [] },
  });
  const j = JSON.stringify(leaky);
  for (const bad of ['A REAL NAME', '1234567890', 'AG999']) {
    assert.ok(!j.includes(bad), bad + ' must not reach the sheet');
  }
});
