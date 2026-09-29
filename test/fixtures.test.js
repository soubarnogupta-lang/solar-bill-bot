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
