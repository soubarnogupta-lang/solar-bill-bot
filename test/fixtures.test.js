/*
 * Fixture harness. Loads every PDF in fixtures/, runs the real parser
 * through real pdf.js (Node's "legacy" build — pdfjs-dist is a
 * devDependency only, the shipped app still loads pdf.js from a CDN),
 * and checks the result against fixtures/expected.json.
 *
 * `npm test` prints a pass/fail table; per-fixture assertions also run
 * so a failure points at the exact field that's wrong.
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = require.resolve('pdfjs-dist/legacy/build/pdf.worker.js');
} catch (e) { /* Node runs pdf.js without a real worker either way */ }

const { extractItems } = require('../src/parsers/extract.js');
const { parseFromItems } = require('../src/parsers/index.js');
const { analyse } = require('../src/engine/analyse.js');

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');
const expected = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, 'expected.json'), 'utf8'));

const results = [];

function loadPdfBytes(file){
  return new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, file)));
}

const fixtureFiles = Object.keys(expected).filter(k => !k.startsWith('_'));

for (const file of fixtureFiles) {
  const exp = expected[file];

  test(file, async () => {
    if (!fs.existsSync(path.join(FIXTURES_DIR, file))) {
      results.push({ file, status: 'SKIP', note: 'PDF not present in fixtures/ (see fixtures/expected.json)' });
      return; // fixture PDFs are gitignored for privacy; not an error if absent locally
    }

    const items = await extractItems(loadPdfBytes(file), pdfjsLib);

    if (exp.expectThrow) {
      assert.throws(
        () => parseFromItems(items),
        (e) => e && e.code === exp.expectThrow,
        `expected parseFromItems to throw ${exp.expectThrow}`
      );
      results.push({ file, status: 'PASS', note: `threw ${exp.expectThrow} as expected` });
      return;
    }

    let bill;
    try {
      bill = parseFromItems(items);
    } catch (e) {
      results.push({ file, status: 'FAIL', note: `parse threw ${e && e.code ? e.code : e}` });
      throw e;
    }

    /* MP bills have a different shape: no bill-period scaling, no FAC
       vintage, no generation on the bill, and -- unlike MSEDCL -- the
       reconstruction does NOT always land on zero. 13 of 33 real MP
       bills carry an adjustment inside the printed energy line that the
       bill never itemises, so delta is pinned per bill as ground truth
       rather than asserted to be zero. That still catches a regression:
       if a parser change moves one of those numbers, the fixture fails. */
    if (exp.engine === 'mp') {
      const a = analyse(bill);
      const mpChecks = [
        ['discomName', bill.discomName, exp.discomName],
        ['month', bill.month, exp.month],
        ['days', bill.days, exp.days],
        ['imp', bill.imp, exp.imp],
        ['exp', bill.exp, exp.exp],
        ['totalUnits', bill.totalUnits, exp.totalUnits],
        ['payable', bill.payable, exp.payable],
        ['residual', bill.residual, exp.residual],
        ['capacity', bill.capacity, exp.capacity],
        ['carryForward', bill.carryForward, exp.carryForward],
        ['delta', a.delta, exp.delta],
        /* which of the two width schedules reproduced this bill: 1 for
           fixed slab widths, days/30 where MP prorated them. Pinned so a
           bill silently switching schedules is caught. */
        ['slabScale', require('../src/engine/tariff-mp.js').slabScaleMP(bill), exp.slabScale],
      ];
      const miss = mpChecks.filter(([, got, want]) => got !== want);
      /* every structural identity the bill prints about itself must hold
         on every bill, closure or not -- those are the DISCOM's own
         arithmetic and a mismatch means we misread the page */
      const cl = bill.closures || {};
      for (const k of ['A', 'B', 'E', 'netBill', 'units', 'fixed']) {
        if (exp.closures && k in exp.closures && cl[k] !== exp.closures[k]) {
          miss.push(['closures.' + k, cl[k], exp.closures[k]]);
        }
      }
      results.push(miss.length
        ? { file, status: 'FAIL', note: miss.map(([k, g, w]) => `${k}: got ${JSON.stringify(g)} want ${JSON.stringify(w)}`).join('; ') }
        : { file, status: 'PASS', note: `delta ₹${a.delta} · ${bill.totalUnits} units · ${bill.payable}` });
      for (const [k, got, want] of miss.slice(0, 1)) {
        assert.equal(got, want, `${file}: field "${k}" — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
      }
      assert.equal(miss.length, 0, `${file}: ${miss.length} field(s) differ from ground truth`);
      return;
    }

    /* Rajasthan: every line is modelled, so unlike MP the delta must be
       exactly zero. A closure is null when the bill gives nothing to
       test it on; which ones are null is pinned too, so a check cannot
       quietly stop running. */
    if (exp.engine === 'rj') {
      const a = analyse(bill), c = bill.charges;
      const s = require('../src/engine/tariff-rj.js').scheduleOfRJ(bill);
      const got = { current: c.current, arrears: c.arrears, subsidy: c.subsidy, solarCredit: c.solarCredit,
        rates: s ? s.id : null, top: a.dx[0].id };
      const miss = Object.keys(exp).map(k => [k, k in got ? got[k] : bill[k], exp[k]])
        .filter(([, g, w]) => JSON.stringify(g) !== JSON.stringify(w));
      if (a.delta !== 0) miss.push(['delta', a.delta, 0]);
      const note = miss.map(([k, g, w]) => `${k}: got ${JSON.stringify(g)} want ${JSON.stringify(w)}`).join('; ');
      results.push(miss.length ? { file, status: 'FAIL', note }
        : { file, status: 'PASS', note: `delta ₹0.00 · ${bill.totalUnits} units · ${bill.payable}` });
      assert.equal(miss.length, 0, `${file}: ${note}`);
      return;
    }

    /* Kanpur: every charge line is modelled, so the delta is exactly zero
       and every closure is pinned, including the one bill whose printed
       slab table contradicts its own energy charge. */
    if (exp.engine === 'up') {
      const a = analyse(bill), c = bill.charges;
      const got = { current: c.current, arrears: c.arrears, penalty: c.penalty, other: c.other, promptAmount: bill.terms.promptAmount, diagnoses: a.dx.map(d => d.id) };
      const miss = Object.keys(exp).map(k => [k, k in got ? got[k] : bill[k], exp[k]])
        .filter(([, g, w]) => JSON.stringify(g) !== JSON.stringify(w));
      if (a.delta !== 0) miss.push(['delta', a.delta, 0]);
      const note = miss.map(([k, g, w]) => `${k}: got ${JSON.stringify(g)} want ${JSON.stringify(w)}`).join('; ');
      results.push(miss.length ? { file, status: 'FAIL', note }
        : { file, status: 'PASS', note: `delta ₹0.00 · ${bill.totalUnits} units · ${bill.payable}` });
      assert.equal(miss.length, 0, `${file}: ${note}`);
      return;
    }

    const checks = [
      ['city', bill.city, exp.city],
      ['kw', bill.kw, exp.kw],
      ['month', bill.month, exp.month],
      ['bp', bill.bp, exp.bp],
      ['days', bill.days, exp.days],
      ['imp', bill.imp, exp.imp],
      ['exp', bill.exp, exp.exp],
      ['gen', bill.gen, exp.gen],
      ['totalUnits', bill.totalUnits, exp.totalUnits],
      ['payable', bill.payable, exp.payable],
      ['facVintage', bill.facVintage, exp.facVintage],
      ['adjusted', bill.adjusted, exp.adjusted],
      ['continuity', bill.continuity, exp.continuity],
    ];
    if ('exportOffset' in exp) checks.push(['exportOffset', bill.exportOffset, exp.exportOffset]);
    if ('bankOpening' in exp) checks.push(['bankOpening', bill.bankOpening, exp.bankOpening]);

    const a = analyse(bill);
    const mismatches = checks.filter(([, got, want]) => got !== want);

    if (mismatches.length || a.delta !== 0) {
      const note = mismatches.map(([k, got, want]) => `${k}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
        .concat(a.delta !== 0 ? [`delta: ₹${a.delta}`] : []).join('; ');
      results.push({ file, status: 'FAIL', note });
    } else {
      results.push({ file, status: 'PASS', note: `delta ₹0.00 · ${bill.totalUnits} units · ${bill.payable}` });
    }

    for (const [k, got, want] of checks) {
      assert.equal(got, want, `${file}: field "${k}" — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    }
    assert.equal(a.delta, 0, `${file}: reconstruction delta must be exactly ₹0.00, got ₹${a.delta}`);

    if (file === 'Maharashtra E Bill.pdf') {
      assert.equal(a.dx[0].id, 'RETRO_ADJUSTMENT', 'a meter change is a diagnosis, not a read failure — top diagnosis must be RETRO_ADJUSTMENT');
      assert.equal(a.dx[0].route, 'liaison');
    }
  });
}

after(() => {
  const nameW = Math.max(...fixtureFiles.map(f => f.length), 4) + 2;
  console.log('\nFixture results:');
  console.log('  ' + 'file'.padEnd(nameW) + 'status'.padEnd(8) + 'note');
  for (const r of results) {
    console.log('  ' + r.file.padEnd(nameW) + r.status.padEnd(8) + r.note);
  }
  const failed = results.filter(r => r.status === 'FAIL').length;
  const skipped = results.filter(r => r.status === 'SKIP').length;
  console.log(`\n  ${results.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped\n`);
});
