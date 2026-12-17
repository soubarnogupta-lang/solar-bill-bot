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

  /* The figure the agent typed must reach the sheet. b.gen is null on
     every MP bill -- MP prints no generation -- so reading it there
     blanked the Generation column on every MP remark. */
  const typed = remarkContext({
    bill: { engine: 'mp', gen: null, genManual: 742 },
    gen: { available: true, source: 'manual', current: 742 },
    recon: {}, delta: 0, confidence: 'high', dx: [{ id: 'X' }], prov: { verify: [] },
  });
  assert.equal(typed.gen, 742, 'a typed MP generation figure must not be dropped');
  assert.equal(typed.genSource, 'manual', 'and must be marked as typed, not printed');

  /* a printed MSEDCL figure comes through the same field, marked as
     printed, so the two engines produce one comparable column */
  const printed = remarkContext({
    bill: { gen: 800 }, gen: { available: true, source: 'bill', current: 800 },
    recon: {}, delta: 0, confidence: 'high', dx: [{ id: 'X' }], prov: { verify: [] },
  });
  assert.equal(printed.gen, 800);
  assert.equal(printed.genSource, 'bill');

  /* and a rejected figure records WHY, rather than silently reading as
     "no generation" */
  const bad = remarkContext({
    bill: { engine: 'mp' }, gen: { available: false, rejected: 'above-capacity', ceil: 900 },
    recon: {}, delta: 0, confidence: 'low', dx: [{ id: 'X' }], prov: { verify: [] },
  });
  assert.equal(bad.gen, null);
  assert.equal(bad.genRejected, 'above-capacity');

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

/* Neither DISCOM's month label is a reliable guide to the dates.
   MSEDCL names the month the bill was ISSUED: on 26 of 28 real bills
   only about a fifth of the period falls in the labelled month, and on
   five of them none of it does. Rather than relabel a live product,
   both engines now publish the period and the table prints it beside
   the month. So the period has to actually be there. */
test('both engines publish the period the meter measured', () => {
  const { parseMSEDCL } = require('../src/parsers/msedcl.js');
  assert.equal(typeof parseMSEDCL, 'function');

  /* the view's formatter: compact, numeric, and silent when it has
     nothing -- a half-formed range in a column header is worse than
     none, because it reads as fact */
  const src = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', 'src', 'ui', 'render.js'), 'utf8');
  const m = src.match(/function periodLabel\(from,to\)\{[\s\S]*?\n\}/);
  assert.ok(m, 'periodLabel must exist');
  // eslint-disable-next-line no-eval
  const periodLabel = eval('(' + m[0].replace('function periodLabel', 'function') + ')');

  assert.equal(periodLabel('01-11-2026', '30-11-2026'), '01/11 – 30/11');
  assert.equal(periodLabel('03-07-2026', '03-08-2026'), '03/07 – 03/08');
  /* a period crossing a year carries the year, or it would read as a
     one-day-apart range */
  assert.equal(periodLabel('28-12-2026', '03-01-2027'), '28/12/26 – 03/01/27');
  /* and nothing at all when the dates are missing or malformed, which
     is the MSEDCL previous column: its history grid has no dates, so
     inventing one would be fabrication */
  assert.equal(periodLabel(null, '30-11-2026'), '');
  assert.equal(periodLabel('01-11-2026', null), '');
  assert.equal(periodLabel('rubbish', '30-11-2026'), '');
});
