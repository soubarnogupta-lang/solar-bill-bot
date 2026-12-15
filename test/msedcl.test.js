/*
 * Regression test for the LT-II Commercial bill a real user uploaded:
 * it has a different fixed charge, a 21% duty rate instead of 16%, and
 * an Electricity Sales Tax line residential bills don't carry, so
 * NO_CLOSURE was the wrong (misleading) failure — it should be rejected
 * up front as NOT_RESIDENTIAL instead. Uses synthetic items (no real
 * bill text, no PII) so this stays in the repo.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { parseMSEDCL } = require('../src/parsers/msedcl.js');

/* Every real MSEDCL bill prints its energy-slab row and, directly below it,
   the fuel-adjustment row. The parser now refuses a bill whose FAC row it
   cannot read rather than guessing between two hardcoded vintages that no
   current bill matches, so a synthetic bill without these rows is not a
   realistic bill at all — it is one that would be (correctly) refused.
   These are the reference tables, so every precomputed total below is
   unchanged: 50 units at bp=1.00 on this FAC table still reconciles to
   exactly 496.48. Placed well clear of every other synthetic block. */
function referenceRateRows(){
  const r = (y, vals) => vals.map((v, i) => ({ s: v, x: 100 + i * 40, x1: 100 + i * 40 + 30, y, p: 1, h: 1000 }));
  return [
    ...r(820, ['3.96', '10.80', '15.03', '17.53', '17.53']),
    ...r(835, ['0.200', '0.400', '0.550', '0.600', '0.600']),
  ];
}

function syntheticItems(text, extra){
  return text.split(/\s+/).filter(Boolean).map((s, i) => ({
    s, x: i * 10, x1: i * 10 + 8, y: 100, p: 1, h: 1000, ...extra,
  }));
}

test('rejects an LT-II Commercial bill as NOT_RESIDENTIAL, not NO_CLOSURE', () => {
  const items = syntheticItems('MSEDCL SOLAR NET METER (6.00KW) 52/LT II Comm 3 Ph <20KW');
  assert.throws(
    () => parseMSEDCL(items),
    (e) => e && e.code === 'NOT_RESIDENTIAL',
    'a commercial (LT-II) category must fail as NOT_RESIDENTIAL before the closure search runs'
  );
});

test('does not reject an LT-I Residential bill on the category check', () => {
  const items = syntheticItems('MSEDCL SOLAR NET METER (5.00KW) 90/LT I Res 1-Phase 5.00 KW');
  assert.throws(
    () => parseMSEDCL(items),
    (e) => e && e.code === 'NO_METER_TABLE', // fails later, for an unrelated reason — proves it got past the category check
    'a residential (LT-I) category must not be rejected by the category check'
  );
});

test('does not reject a bill where the category text is not found at all', () => {
  const items = syntheticItems('MSEDCL SOLAR NET METER (5.00KW)');
  assert.throws(
    () => parseMSEDCL(items),
    (e) => e && e.code === 'NO_METER_TABLE', // same — missing category text is not treated as a rejection
    'missing category text must not be treated as a false rejection'
  );
});

/*
 * Regression test for a second real bill: a residential bill whose export
 * partly went to the solar bank instead of fully offsetting this cycle's
 * import (169 offset applied vs 381 actually exported — the rest banked).
 * This bill has no "Export:.. Adjusted:.. Bank:.." machine footer, only
 * the "Export offset / Solar" label cell, so adjustedExport used to
 * silently fall back to the full 381 instead of the correct 169 — giving
 * derivedUnits of -212 instead of the true 0. Built from a minimal
 * synthetic meter table + label cell (see exportOffsetLabel in msedcl.js).
 */
function meterTableItems(){
  const row = (label, y, curr, prev, mf, cons) => [
    { s: label, x: 0, x1: 8, y, p: 1, h: 1000 },
    { s: String(curr), x: 20, x1: 28, y, p: 1, h: 1000 },
    { s: String(prev), x: 40, x1: 48, y, p: 1, h: 1000 },
    { s: mf.toFixed(1), x: 60, x1: 68, y, p: 1, h: 1000 },
    { s: String(cons), x: 80, x1: 88, y, p: 1, h: 1000 },
  ];
  return [
    ...row('Import', 200, 677, 508, 1.0, 169),
    ...row('Export', 220, 1809, 1428, 1.0, 381),
    ...row('Generation', 240, 1725, 1725, 1.0, 0),
    // "Export offset" label (two words, same row) with its value below —
    // the layout used when the machine-readable footer isn't printed.
    { s: 'Export', x: 100, x1: 108, y: 300, p: 1, h: 1000 },
    { s: 'offset', x: 115, x1: 123, y: 300, p: 1, h: 1000 },
    { s: '169', x: 110, x1: 118, y: 320, p: 1, h: 1000 },
    ...referenceRateRows(),
  ];
}

test('reads the "Export offset / Solar" label cell when no machine footer is present', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...meterTableItems()];
  assert.throws(
    () => parseMSEDCL(items),
    (e) => {
      assert.equal(e.code, 'NO_CLOSURE', 'no real charge numbers were supplied, so closure must fail');
      assert.equal(e.diag.footer, 'label:169', 'must read the offset from the label cell, not fall back to raw export');
      assert.equal(e.diag.derivedUnits, 0, 'import(169) - offset(169) must be 0, not import(169) - raw export(381) = -212');
      return true;
    }
  );
});

/*
 * Regression test for a third real bill: a customer with unpaid arrears
 * from earlier cycles. This cycle's own charge reconciled exactly, but
 * `payable` still silently fell back to our own computed total whenever
 * the real printed total exceeded 1.5x it — a bound meant to catch OCR
 * garbage that also, wrongly, rejected legitimate large arrears. The
 * headline showed ~40% of what the customer actually owed. Built from a
 * minimal synthetic bill where 50 units at bp=1.00/FAC-A reconciles to
 * exactly 496.48, and the real payable (2996.00) is printed several
 * times — well outside the old 1.5x bound, comfortably inside the new one.
 */
function arrearsSyntheticItems(){
  const row = (label, y, curr, prev, mf, cons) => [
    { s: label, x: 0, x1: 8, y, p: 1, h: 1000 },
    { s: String(curr), x: 20, x1: 28, y, p: 1, h: 1000 },
    { s: String(prev), x: 40, x1: 48, y, p: 1, h: 1000 },
    { s: mf.toFixed(1), x: 60, x1: 68, y, p: 1, h: 1000 },
    { s: String(cons), x: 80, x1: 88, y, p: 1, h: 1000 },
  ];
  return [
    ...row('Import', 500, 300, 200, 1.0, 100),
    ...row('Export', 520, 150, 100, 1.0, 50),
    ...row('Generation', 540, 200, 50, 1.0, 150),
    // reconstruct(50 units, FAC-A, bp=1.00) = 496.48 exactly — this is
    // what makes the current cycle close.
    { s: '496.48', x: 0, x1: 40, y: 600, p: 1, h: 1000 },
    // The real payable, stated where the bill states it: the page-1
    // payment box, between the bill date and the due date. It used to be
    // scattered around the page to win on frequency instead, which was
    // only ever a stand-in for reading the box.
    { s: '11-08-2026', x: 523, x1: 570, y: 80.4, p: 1, h: 1000 },
    { s: '2996.00', x: 535, x1: 570, y: 98.3, p: 1, h: 1000 },
    { s: '01-09-2026', x: 523, x1: 570, y: 118.4, p: 1, h: 1000 },
    { s: '500.00', x: 0, x1: 40, y: 680, p: 1, h: 1000 }, // decoy elsewhere on the page
    ...referenceRateRows(),
  ];
}

test('derives arrears from the gap between the real payable and the reconciled current-cycle charge', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...arrearsSyntheticItems()];
  const bill = parseMSEDCL(items);
  assert.equal(bill.totalUnits, 50);
  assert.equal(bill.charges.current, 496.48, "this cycle's own charge must still reconcile exactly");
  assert.equal(bill.payable, 2996, 'payable must pick up the real total (2996.00), not fall back to our own 496.48');
  assert.equal(bill.charges.arrears, 2499.52, "arrears must be payable minus this cycle's own charge");
});

/*
 * Regression test for a real bill whose payment box is blank because the
 * account is in credit and nothing is due. The payable used to be
 * guessed as whichever currency-shaped number appeared most often, which
 * on that bill was the ₹5,800 SECURITY DEPOSIT — nine times the real
 * charge. That then produced ₹5,159 of arrears out of nothing and, once
 * payment history landed, accused the customer of months of non-payment.
 * A number of roughly the right size is not evidence.
 */
function blankBoxItems(securityDeposit, roundedTotal){
  const row = (label, y, curr, prev, mf, cons) => [
    { s: label, x: 0, x1: 8, y, p: 1, h: 1000 },
    { s: String(curr), x: 20, x1: 28, y, p: 1, h: 1000 },
    { s: String(prev), x: 40, x1: 48, y, p: 1, h: 1000 },
    { s: mf.toFixed(1), x: 60, x1: 68, y, p: 1, h: 1000 },
    { s: String(cons), x: 80, x1: 88, y, p: 1, h: 1000 },
  ];
  return [
    ...row('Import', 500, 300, 200, 1.0, 100),
    ...row('Export', 520, 150, 100, 1.0, 50),
    { s: '496.48', x: 0, x1: 40, y: 600, p: 1, h: 1000 },
    // the payment box: dates present, amount genuinely absent
    { s: '11-08-2026', x: 523, x1: 570, y: 80.4, p: 1, h: 1000 },
    { s: '01-09-2026', x: 523, x1: 570, y: 118.4, p: 1, h: 1000 },
    // page 2's charge summary, ending in the rounded total for this cycle
    { s: '496.48', x: 519, x1: 548, y: 144.1, p: 2, h: 1000 },
    { s: roundedTotal, x: 529, x1: 558, y: 232.6, p: 2, h: 1000 },
    // the security deposit, printed further down page 2
    { s: securityDeposit, x: 432, x1: 466, y: 338.5, p: 2, h: 1000 },
    ...referenceRateRows(),
  ];
}

test('does not mistake the security deposit for the amount payable when the box is blank', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...blankBoxItems('5800.00','0.00')];
  const bill = parseMSEDCL(items);
  assert.notEqual(bill.payable, 5800, 'the security deposit is not what the customer owes');
  assert.equal(bill.payable, 0, "a blank box with a zero rounded total means nothing is due");
  assert.equal(bill._diag.payableSource, 'page2');
  assert.equal(bill.charges.arrears, -496.48, 'the gap is a credit covering the cycle, not money owed');
});

test('a zero payable is explained as nothing due, not as unpaid bills', () => {
  const { analyse } = require('../src/engine/analyse.js');
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...blankBoxItems('5800.00','0.00')];
  const a = analyse(parseMSEDCL(items));
  assert.equal(a.dx[0].id, 'ZERO_PAYABLE');
  assert.ok(!a.dx.some(d=>d.id==='PAYMENTS_LAPSED'||d.id==='ARREARS_DUE'),
    'a bill with nothing to pay must never be presented as one with money owed');
});

test('a blank box with a real rounded total still reads that total', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...blankBoxItems('5800.00','1,240.00')];
  const bill = parseMSEDCL(items);
  assert.equal(bill.payable, 1240, 'page 2 carries this cycle\'s total when page 1 does not');
});

/*
 * Regression test for a fourth real bill: a residential bill whose fuel-
 * adjustment-charge table was neither of our two hardcoded reference
 * vintages (0.15/0.30/0.40/0.45/0.45 — not FAC_A's 0.20/0.40/0.55/0.60/0.60
 * nor FAC_B's 0.15/0.25/0.35/0.40/0.40; the two tables happen to share a
 * first value, which is exactly why pattern-matching a fixed enumeration
 * of "known" vintages is the wrong approach). NO_CLOSURE was correct but
 * unhelpful — the fix reads the FAC row directly off the bill (it's
 * printed right below the energy-slab row, same columns) the same way
 * the energy slabs already were, instead of guessing between A and B.
 * Also proves the read table actually gets *used*: reconstruct() (and
 * therefore the delta check, the cost ladder, and the Q&A) must pick up
 * bill.facTable, not silently fall back to FAC_B whenever facVintage
 * isn't literally the string 'A'.
 */
function facRowSyntheticItems(){
  const row = (label, y, curr, prev, mf, cons) => [
    { s: label, x: 0, x1: 8, y, p: 1, h: 1000 },
    { s: String(curr), x: 20, x1: 28, y, p: 1, h: 1000 },
    { s: String(prev), x: 40, x1: 48, y, p: 1, h: 1000 },
    { s: mf.toFixed(1), x: 60, x1: 68, y, p: 1, h: 1000 },
    { s: String(cons), x: 80, x1: 88, y, p: 1, h: 1000 },
  ];
  const slabRow = (y, vals) => vals.map((v, i) => ({ s: String(v), x: 100 + i * 40, x1: 100 + i * 40 + 30, y, p: 1, h: 1000 }));
  return [
    ...row('Import', 500, 300, 200, 1.0, 100),
    ...row('Export', 520, 150, 100, 1.0, 50),
    ...slabRow(550, ['3.96', '10.80', '15.03', '17.53', '17.53']),   // default energy slabs — unaffected
    ...slabRow(565, ['0.15', '0.30', '0.40', '0.45', '0.45']),       // the FAC table actually printed — neither A nor B
    // reconstruct(50 units, this FAC table, bp=1.00) = 493.58 exactly
    { s: '493.58', x: 0, x1: 40, y: 600, p: 1, h: 1000 },
  ];
}

test('reads the fuel-adjustment-charge table off the bill when it matches neither hardcoded vintage', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...facRowSyntheticItems()];
  const bill = parseMSEDCL(items);
  assert.equal(bill.totalUnits, 50);
  assert.equal(bill.facVintage, 'read', 'a table matching neither A nor B must not be forced into either');
  assert.deepEqual(bill.facTable, [[100, 0.15], [200, 0.30], [200, 0.40], [500, 0.45], [Infinity, 0.45]]);
  assert.equal(bill.charges.fuel, 7.50, 'fuel charge must use the table actually printed on the bill');
  assert.equal(bill.charges.current, 493.58, 'the whole reconstruction must close using that table, not FAC_A or FAC_B');

  const { analyse } = require('../src/engine/analyse.js');
  const a = analyse(bill);
  assert.equal(a.delta, 0, 'the confidence check must re-derive the same table via facOf(), not silently fall back to FAC_B');
});

/*
 * Regression test for a fifth real bill: one with a small "Other Charges"
 * line (a DEBIT BILL ADJUSTMENT of ₹62.62) our formula doesn't model —
 * NO_CLOSURE was the correct call, but the parser didn't make it: the
 * brute-force "solve for units" fallback (meant for genuine
 * retro-adjustment bills, like the meter-change fixture) searched unit
 * counts 1-6000 and landed on a coincidental match at 107 units, when the
 * wheeling charge on the page (298-49=249 units × ₹1.60) already
 * confirmed the real unit count independently. That produced a bill
 * object with a wrong totalUnits — caught downstream by the confidence
 * gate (LOW, not a silently-wrong HIGH), but still the wrong number, for
 * the wrong reason. Fix: never brute-force alternate unit counts once
 * the wheeling charge already confirms the derived one — a mismatch at
 * that point means something else (fixed charge, or an unmodeled line
 * item), never a different unit count.
 */
function gatingSyntheticItems(){
  const row = (label, y, curr, prev, mf, cons) => [
    { s: label, x: 0, x1: 8, y, p: 1, h: 1000 },
    { s: String(curr), x: 20, x1: 28, y, p: 1, h: 1000 },
    { s: String(prev), x: 40, x1: 48, y, p: 1, h: 1000 },
    { s: mf.toFixed(1), x: 60, x1: 68, y, p: 1, h: 1000 },
    { s: String(cons), x: 80, x1: 88, y, p: 1, h: 1000 },
  ];
  return [
    ...row('Import', 500, 300, 200, 1.0, 100),
    ...row('Export', 520, 150, 100, 1.0, 50),
    // wheeling for the true 50 units (₹80.00) is on the page — an exact,
    // independent confirmation of the unit count.
    { s: '80.00', x: 0, x1: 40, y: 600, p: 1, h: 1000 },
    // a decoy: build(51 units, FAC_A, ₹140 fixed, bp=1.00).total exactly
    // — coincidentally what the old unconditional brute-force would have
    // matched, one unit off from the true, wheeling-confirmed count.
    { s: '503.16', x: 0, x1: 40, y: 620, p: 1, h: 1000 },
    // the vintage-A FAC markers, so this doesn't also exercise the
    // dynamic FAC-row path (no slab/FAC table printed in this fixture).
    { s: '0.200', x: 0, x1: 40, y: 640, p: 1, h: 1000 },
    { s: '0.550', x: 100, x1: 140, y: 640, p: 1, h: 1000 },
    ...referenceRateRows(),
  ];
}

test('does not brute-force an alternate unit count once wheeling already confirms the real one', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...gatingSyntheticItems()];
  assert.throws(
    () => parseMSEDCL(items),
    (e) => {
      assert.equal(e.code, 'NO_CLOSURE', 'a wheeling-confirmed unit count with no valid total must fail, not silently land on a decoy');
      assert.equal(e.diag.derivedUnits, 50, 'must report the true, wheeling-confirmed unit count, not the decoy (51)');
      return true;
    }
  );
});

/*
 * Regression test for a sixth real bill: the "Your last 12 months" chart
 * rendered almost empty — only one bar out of eleven. The IMP/EXP/GEN value
 * columns sit ~37-40px apart, each only a few px right of its own header;
 * the old "first item within 32px of the header" match let a neighbouring
 * column win (GEN's 32px search window reached far enough left to also
 * cover EXP's value, and `find()` returned whichever came first in the
 * array), so several months' generation silently duplicated that month's
 * export instead of reading its own figure. The same loose window also let
 * the row scan run straight past the end of the real table into unrelated
 * numbers elsewhere on the page (the payment barcode block), producing
 * bogus extra "months". Fix: nearest match within a tight radius, and stop
 * the scan as soon as a row can't supply all three columns.
 */
function historySyntheticItems(){
  const row = (label, y, curr, prev, mf, cons) => [
    { s: label, x: 0, x1: 8, y, p: 1, h: 1000 },
    { s: String(curr), x: 20, x1: 28, y, p: 1, h: 1000 },
    { s: String(prev), x: 40, x1: 48, y, p: 1, h: 1000 },
    { s: mf.toFixed(1), x: 60, x1: 68, y, p: 1, h: 1000 },
    { s: String(cons), x: 80, x1: 88, y, p: 1, h: 1000 },
  ];
  return [
    ...row('Import', 500, 300, 200, 1.0, 100),
    ...row('Export', 520, 150, 100, 1.0, 50),
    ...row('Generation', 540, 200, 50, 1.0, 150),
    // reconstruct(50 units, FAC-A, bp=1.00) = 496.48 exactly
    { s: '496.48', x: 0, x1: 40, y: 600, p: 1, h: 1000 },
    // the 12-month history grid, same real column spacing as the reported bill
    { s: 'IMP', x: 309.0, x1: 320, y: 345.6, p: 1, h: 1000 },
    { s: 'EXP', x: 347.0, x1: 358, y: 345.6, p: 1, h: 1000 },
    { s: 'GEN', x: 384.5, x1: 396, y: 345.6, p: 1, h: 1000 },
    { s: '526', x: 312.7, x1: 322, y: 360.4, p: 1, h: 1000 },
    { s: '242', x: 353.7, x1: 362, y: 360.4, p: 1, h: 1000 }, // 30.8px from the GEN header — inside the old 32px window
    { s: '498', x: 391.7, x1: 400, y: 360.4, p: 1, h: 1000 }, // the real GEN value, only 7.2px from its own header
    // an unrelated number far below the real table (like the payment
    // barcode block on a real bill), close enough in x to the old 32px
    // window to have been mistaken for a second history row.
    { s: '90', x: 324.0, x1: 330, y: 696.4, p: 1, h: 1000 },
    ...referenceRateRows(),
  ];
}

test('reads generation from its own column, not a duplicate of export, and stops at the real end of the history table', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...historySyntheticItems()];
  const bill = parseMSEDCL(items);
  assert.deepEqual(bill.hist.map(h=>[h.i,h.e,h.g]), [[526,242,498]],
    'generation must read its own column (498), not duplicate export (242), and an unrelated number elsewhere on the page must not become a bogus second row');
});

/*
 * The offset between a history-grid header and its own values differs
 * between bill templates — about +4px on some, +16px on others. A fixed
 * match radius cannot serve both: tight enough to stop a neighbouring
 * column bleeding in on one layout, it silently drops a real column on
 * the other (a 16px radius missed a Generation column sitting 16.1px out
 * and returned an empty 12-month chart). Columns are claimed by whichever
 * header is nearest instead, which needs no per-layout tuning.
 */
function historyAtOffset(offset){
  const base = [
    { s: 'IMP', x: 309.0, x1: 320, y: 345.6, p: 1, h: 1000 },
    { s: 'EXP', x: 347.0, x1: 358, y: 345.6, p: 1, h: 1000 },
    { s: 'GEN', x: 384.5, x1: 396, y: 345.6, p: 1, h: 1000 },
  ];
  const row = (y, i, e, g) => [
    { s: String(i), x: 309.0 + offset, x1: 309 + offset + 9, y, p: 1, h: 1000 },
    { s: String(e), x: 347.0 + offset, x1: 347 + offset + 9, y, p: 1, h: 1000 },
    ...(g === null ? [] : [{ s: String(g), x: 384.5 + offset, x1: 384.5 + offset + 9, y, p: 1, h: 1000 }]),
    ...referenceRateRows(),
  ];
  return { base, row };
}

test('reads the history grid whether its values sit close to the headers or well off them', () => {
  for (const offset of [3.7, 16.1]) {
    const { base, row } = historyAtOffset(offset);
    const items = [
      ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...minimalReconcilingBillItems(),
      ...base, ...row(360.4, 457, 242, 512), ...row(373.4, 678, 541, 603),
    ];
    const bill = parseMSEDCL(items);
    assert.deepEqual(bill.hist.map(h=>[h.i,h.e,h.g]), [[457,242,512],[678,541,603]],
      `a column ${offset}px from its header must still be read — a radius tuned to one layout empties the chart on the other`);
  }
});

test('keeps the import/export history of a bill that carries no generation column', () => {
  const { base, row } = historyAtOffset(3.7);
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...minimalReconcilingBillItems(),
    ...base, ...row(360.4, 457, 242, null), ...row(373.4, 678, 541, null),
  ];
  const bill = parseMSEDCL(items);
  assert.deepEqual(bill.hist.map(h=>[h.i,h.e,h.g]), [[457,242,0],[678,541,0]],
    'no generation history is not the end of the table — those bills still have a real import/export history to show');
});

/*
 * Regression test for a seventh real bill: a Pune customer whose bill has no
 * "S/DN./<circle>" marker at all — that bill prints "SUB-DN./NAGAR" instead,
 * where "NAGAR" is a sub-division name, not the city, so using it would
 * confidently show the wrong place. City detection used to fall back to the
 * generic "Maharashtra" placeholder whenever S/DN. wasn't found. Now it also
 * tries the customer's own printed PIN code (always the topmost Maharashtra-
 * range 6-digit number on page 1) through a small table of independently-
 * confirmed PIN-prefix -> city mappings.
 */
function minimalReconcilingBillItems(opts){
  const row = (label, y, curr, prev, mf, cons) => [
    { s: label, x: 0, x1: 8, y, p: 1, h: 1000 },
    { s: String(curr), x: 20, x1: 28, y, p: 1, h: 1000 },
    { s: String(prev), x: 40, x1: 48, y, p: 1, h: 1000 },
    { s: mf.toFixed(1), x: 60, x1: 68, y, p: 1, h: 1000 },
    { s: String(cons), x: 80, x1: 88, y, p: 1, h: 1000 },
  ];
  return [
    ...row('Import', 500, 300, 200, 1.0, 100),
    ...row('Export', 520, 150, 100, 1.0, 50),
    ...row('Generation', 540, 200, 50, 1.0, 150),
    // reconstruct(50 units, FAC-A, bp=1.00) = 496.48 exactly
    { s: '496.48', x: 0, x1: 40, y: 600, p: 1, h: 1000 },
    ...((opts && opts.rateRows === false) ? [] : referenceRateRows()),
  ];
}

test('falls back to the PIN-code prefix when no S/DN. marker is present', () => {
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'),
    { s: 'PUNE', x: 200, x1: 208, y: 100, p: 1, h: 1000 },
    { s: '411014', x: 220, x1: 228, y: 100, p: 1, h: 1000 }, // the customer's own printed PIN
    ...minimalReconcilingBillItems(),
  ];
  const bill = parseMSEDCL(items);
  assert.equal(bill.city, 'Pune', 'a recognised PIN prefix (411xxx) must resolve to the real city, not the generic placeholder');
});

test('does not treat a SUB-DN. sub-division name as the city', () => {
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'),
    { s: 'SUB-DN./NAGAR', x: 200, x1: 240, y: 100, p: 1, h: 1000 }, // a sub-division, not a city
    { s: '411014', x: 260, x1: 268, y: 100, p: 1, h: 1000 },
    ...minimalReconcilingBillItems(),
  ];
  const bill = parseMSEDCL(items);
  assert.notEqual(bill.city, 'Nagar', 'a SUB-DN. sub-division name must never be shown as the city — it can name a locality within a different city entirely');
  assert.equal(bill.city, 'Pune', 'must fall through to the PIN-based city instead');
});

test('keeps the honest generic placeholder for an unrecognised PIN prefix rather than guessing', () => {
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'),
    { s: '412307', x: 220, x1: 228, y: 100, p: 1, h: 1000 }, // a real Maharashtra PIN, but not in our confirmed table
    ...minimalReconcilingBillItems(),
  ];
  const bill = parseMSEDCL(items);
  assert.equal(bill.city, 'Maharashtra', 'an unconfirmed PIN prefix must not produce a guessed city');
});

/*
 * Regression test for a bug found while adding the payment-terms section:
 * three real bills were reporting a payable ₹20-40 BELOW what the bill
 * actually asked for. MSEDCL prints three figures — a discounted amount if
 * you pay early, the amount due, and a higher amount after the due date —
 * and picking the payable by counting how often a number appears was
 * landing on the discounted one whenever it was printed more often. The
 * payable is now read from the payment box on page 1, anchored on the two
 * dates in it (everything labelling that box is Devanagari, which extracts
 * as mojibake, and the vertical offsets shift between bill templates).
 */
function paymentBoxItems(amountDue, afterDue, extraCopies){
  const out = [
    { s: '11-09-2026', x: 523, x1: 570, y: 80.4, p: 1, h: 1000 },   // bill date
    { s: amountDue.toFixed(2), x: 535, x1: 570, y: 98.3, p: 1, h: 1000 },
    { s: '01-10-2026', x: 523, x1: 570, y: 118.4, p: 1, h: 1000 },  // due date
    { s: afterDue.toFixed(2), x: 535, x1: 570, y: 133.4, p: 1, h: 1000 },
    // the prompt-payment row on page 2: date and discounted amount share a row
    { s: '21-09-2026', x: 348, x1: 395, y: 253.4, p: 2, h: 1000 },
    { s: '2390.00', x: 515, x1: 555, y: 253.1, p: 2, h: 1000 },
    { s: '20.74', x: 450, x1: 475, y: 264.4, p: 2, h: 1000 },
  ];
  // the discounted figure printed repeatedly elsewhere, as on the real bills
  for (let i = 0; i < extraCopies; i++) out.push({ s: '2390.00', x: 100, x1: 140, y: 700 + i * 12, p: 1, h: 1000 });
  return out;
}

test('reads the payable from the bill\'s payment box, not the prompt-payment discount', () => {
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'),
    ...minimalReconcilingBillItems(),
    ...paymentBoxItems(2410, 2440, 5),
  ];
  const bill = parseMSEDCL(items);
  assert.equal(bill.payable, 2410,
    'must take the amount actually due, even though the ₹2,390 discounted figure appears more often');
  assert.equal(bill.terms.dueDate, '01-10-2026');
  assert.equal(bill.terms.afterDue, 2440);
  assert.equal(bill.terms.lateFee, 30, 'late payment charge is what the bill asks for after the due date, minus the amount due');
  assert.equal(bill.terms.promptAmount, 2390);
  assert.equal(bill.terms.rebate, 20, 'the rebate is what the customer actually saves against the amount due');
});

/*
 * The PAYMENT HISTORY block. Anchored on the printed "PAID"/"RECEIPT"
 * headers rather than coordinates: the column's x varies by template
 * (498, 517 and 529 all appear on real bills), so anything fixed would
 * read one layout and silently return nothing on another.
 */
function paymentHistoryItems(paidX){
  return [
    { s: 'PAYMENT', x: paidX - 59, x1: paidX - 25, y: 356.2, p: 2, h: 1000 },
    { s: 'HISTORY', x: paidX - 28, x1: paidX - 2, y: 356.2, p: 2, h: 1000 },
    { s: 'RECEIPT', x: paidX - 76, x1: paidX - 51, y: 367.0, p: 2, h: 1000 },
    { s: 'DATE', x: paidX - 51, x1: paidX - 30, y: 367.0, p: 2, h: 1000 },
    { s: 'PAID', x: paidX, x1: paidX + 22, y: 367.0, p: 2, h: 1000 },
    { s: '06-04-2026', x: paidX - 77, x1: paidX - 35, y: 377.2, p: 2, h: 1000 },
    { s: '140.00', x: paidX + 9, x1: paidX + 36, y: 377.2, p: 2, h: 1000 },
    { s: '04-03-2026', x: paidX - 77, x1: paidX - 35, y: 388.2, p: 2, h: 1000 },
    { s: '5,160.00', x: paidX + 9, x1: paidX + 36, y: 388.2, p: 2, h: 1000 },
    // an unrelated number further down the page, past the end of the table
    { s: '2,530.00', x: paidX + 9, x1: paidX + 36, y: 460.0, p: 2, h: 1000 },
  ];
}

test('reads the payment history whichever column position the template uses', () => {
  for (const paidX of [498, 517, 529]) {
    const items = [
      ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...minimalReconcilingBillItems(),
      ...paymentHistoryItems(paidX),
    ];
    const bill = parseMSEDCL(items);
    assert.deepEqual(bill.payments, [
      { date:'06-04-2026', amount:140 }, { date:'04-03-2026', amount:5160 },
    ], `a column at x=${paidX} must still be read — the header is the anchor, not a coordinate`);
  }
});

test('stops at the end of the payment table instead of absorbing later numbers', () => {
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...minimalReconcilingBillItems(),
    ...paymentHistoryItems(517),
  ];
  const bill = parseMSEDCL(items);
  assert.equal(bill.payments.length, 2,
    'the ₹2,530 further down the page has no receipt date beside it and must not become a third payment');
});

test('reports no payment history rather than inventing one when the block is absent', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...minimalReconcilingBillItems()];
  const bill = parseMSEDCL(items);
  assert.deepEqual(bill.payments, []);
});

test('leaves payment terms null when the bill does not print them', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...minimalReconcilingBillItems()];
  const bill = parseMSEDCL(items);
  assert.equal(bill.terms.dueDate, null, 'no payment box means no due date — not a guessed one');
  assert.equal(bill.terms.lateFee, null);
  assert.equal(bill.terms.rebate, null);
});

/*
 * Regression test for an eighth real bill: the Generation row had no
 * current/previous meter reading printed at all — only the lone "0" the
 * bill genuinely prints in the Consumption column, with Current/Previous
 * left blank. The old unbounded "everything to the right of the label,
 * same y" row search then wandered past the end of that near-empty row and
 * picked up two unrelated numbers sitting at a coincidentally nearby y on
 * the right side of the page (the 12-month history grid), fabricating a
 * generation figure out of that month's history data instead of correctly
 * reporting "not available". Fixed by (a) bounding the row search to the
 * meter table's own width via the printed "Consumption" column header, and
 * (b) requiring a genuine reading row to reconcile — consumption must equal
 * (current − previous) × the meter factor — before accepting it.
 */
function sparseGenerationBillItems(){
  const row = (label, y, curr, prev, mf, cons) => [
    { s: label, x: 11, x1: 19, y, p: 1, h: 1000 },
    { s: String(curr), x: 72, x1: 80, y, p: 1, h: 1000 },
    { s: String(prev), x: 121, x1: 129, y, p: 1, h: 1000 },
    { s: mf.toFixed(1), x: 155.9, x1: 160, y, p: 1, h: 1000 },
    { s: String(cons), x: 196, x1: 204, y, p: 1, h: 1000 },
  ];
  return [
    { s: 'Current', x: 56, x1: 64, y: 351, p: 1, h: 1000 },
    { s: 'Previous', x: 109, x1: 117, y: 351, p: 1, h: 1000 },
    { s: 'MF', x: 155, x1: 160, y: 356.8, p: 1, h: 1000 },
    { s: 'Consumption', x: 175, x1: 183, y: 356.8, p: 1, h: 1000 },
    ...row('Import', 373.3, 3758, 3325, 1.0, 433),
    ...row('Export', 387.3, 2273, 2049, 1.0, 224),
    // Generation: only the "0" the bill actually prints — no curr/prev/mf at all
    { s: 'Generation', x: 11, x1: 19, y: 402.3, p: 1, h: 1000 },
    { s: '0', x: 200.8, x1: 205, y: 402.3, p: 1, h: 1000 },
    // an unrelated pair of numbers far to the right, at a coincidentally
    // nearby y — standing in for the 12-month history grid on a real bill
    { s: '649', x: 312.7, x1: 320, y: 399.4, p: 1, h: 1000 },
    { s: '333', x: 353.7, x1: 360, y: 399.4, p: 1, h: 1000 },
    // reconstruct(209 units, FAC-A, bp=1.00) = 2448.99 exactly
    { s: '2448.99', x: 0, x1: 40, y: 600, p: 1, h: 1000 },
    ...referenceRateRows(),
  ];
}

/*
 * Regression test for a latent bug found while auditing the cost ladder:
 * the energy slab rates were read off each bill and used to find closure,
 * but never attached to the bill object — so reconstruct() and
 * marginalRate() both silently kept using the hardcoded SLABS reference
 * table. Dormant only because every bill seen so far happens to use
 * 3.96/10.80/15.03/17.53; MSEDCL revises these at every tariff order, and
 * when they do, bills would parse correctly and then fail reconciliation
 * (flagged LOW confidence despite a correct read) while the "what each
 * unit costs you" ladder quoted stale per-unit rates. Same bug shape as
 * the FAC table before it: read in the parser, ignored downstream.
 */
function revisedSlabItems(){
  const row = (label, y, curr, prev, mf, cons) => [
    { s: label, x: 0, x1: 8, y, p: 1, h: 1000 },
    { s: String(curr), x: 20, x1: 28, y, p: 1, h: 1000 },
    { s: String(prev), x: 40, x1: 48, y, p: 1, h: 1000 },
    { s: mf.toFixed(1), x: 60, x1: 68, y, p: 1, h: 1000 },
    { s: String(cons), x: 80, x1: 88, y, p: 1, h: 1000 },
  ];
  const slabRow = (y, vals) => vals.map((v, i) => ({ s: String(v), x: 100 + i * 40, x1: 100 + i * 40 + 30, y, p: 1, h: 1000 }));
  return [
    ...row('Import', 500, 1300, 1000, 1.0, 300),
    ...row('Export', 520, 550, 500, 1.0, 50),
    // energy rates as printed on this bill — deliberately not the defaults
    ...slabRow(550, ['3.96', '12.00', '16.00', '18.00', '18.00']),
    ...slabRow(565, ['0.200', '0.400', '0.550', '0.600', '0.600']),
    // reconstruct(250 units, these slabs, bp=1.00) = 3266.56 exactly.
    // With the hardcoded defaults it would be 3057.76 — ₹208.80 out.
    { s: '3266.56', x: 0, x1: 40, y: 600, p: 1, h: 1000 },
  ];
}

test('uses the energy slab rates printed on the bill, not the hardcoded reference table', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...revisedSlabItems()];
  const bill = parseMSEDCL(items);
  assert.equal(bill.totalUnits, 250);
  assert.deepEqual(bill.slabs, [[100, 3.96], [200, 12.00], [200, 16.00], [500, 18.00], [Infinity, 18.00]],
    'the slab table read off the bill must be carried on the bill object, not just used internally');
  assert.equal(bill.charges.current, 3266.56,
    'reconstruct() must bill at the rates printed on this bill (3266.56), not the reference table (3057.76)');

  const { analyse } = require('../src/engine/analyse.js');
  const a = analyse(bill);
  assert.equal(a.delta, 0, 'a bill on revised slab rates must still reconcile to exactly ₹0.00');

  const { marginalRate } = require('../src/engine/tariff.js');
  assert.equal(marginalRate(150, bill).toFixed(2), '16.24',
    'the cost ladder must quote the rate this bill actually charges (₹16.24), not the reference rate (₹14.85)');
});

/*
 * This used to assert that a bill whose rate row can't be read falls back
 * to the reference tables and still reconciles. That contract is now wrong,
 * and three real bills are why: they carry FAC tables of
 * 0.250/0.450/0.650/0.700/0.700 and 0.250/0.500/0.650/0.700/0.700 - issued
 * weeks apart, matching neither FAC_A nor FAC_B nor each other. An
 * enumeration of "known" vintages is always behind MSEDCL's revisions, so
 * the fallback no longer rescues anything; it only converts an honest
 * "couldn't read the FAC row" into a closure that misses by a rupee or two
 * and reads like an arithmetic bug. Refuse instead, and say which row.
 */
test('refuses rather than guessing a FAC vintage when the rate row cannot be read', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...minimalReconcilingBillItems({ rateRows: false })];
  assert.throws(
    () => parseMSEDCL(items),
    (e) => {
      assert.equal(e.code, 'NO_FAC_TABLE',
        'an unreadable FAC row must name itself, not surface as NO_CLOSURE or a near-miss total');
      assert.equal(e.diag.tariff.vintage, null, 'and must not report a vintage it never read');
      return true;
    }
  );
});

test('uses the reference slab rates only when the bill prints its own FAC row', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...minimalReconcilingBillItems()];
  const bill = parseMSEDCL(items);
  assert.equal(bill.charges.current, 496.48, 'the reference rates still reconcile exactly for bills that print them');
});

test('reports generation as unavailable rather than fabricating it from an unrelated number elsewhere on the page', () => {
  const items = [...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'), ...sparseGenerationBillItems()];
  const bill = parseMSEDCL(items);
  assert.equal(bill.imp, 433);
  assert.equal(bill.exp, 224);
  assert.equal(bill.gen, null, 'a blank Generation row must report as unavailable, not fabricate a figure from unrelated numbers elsewhere on the page');
});


/* ------------------------------------------------------------------
   Regression cases for four real bills that all stopped at NO_CLOSURE
   for different reasons. Synthetic, PII-free reconstructions of each.
   ------------------------------------------------------------------ */

/* The page-2 breakdown column, as MSEDCL prints it: eight amounts in one
   right-hand column, fixed order, this cycle's own total last. */
function chargeColumnItems(vals){
  return vals.map((v, i) => ({ s: v, x: 520, x1: 552, y: 46.8 + i * 13, p: 2, h: 822 }));
}
function meterRows(impCons, expCons, genCons){
  const row = (label, y, curr, prev, cons) => [
    { s: label, x: 0, x1: 8, y, p: 1, h: 1000 },
    { s: String(curr), x: 20, x1: 28, y, p: 1, h: 1000 },
    { s: String(prev), x: 40, x1: 48, y, p: 1, h: 1000 },
    { s: '1.0', x: 60, x1: 68, y, p: 1, h: 1000 },
    { s: String(cons), x: 80, x1: 88, y, p: 1, h: 1000 },
  ];
  return [
    ...row('Import', 500, 1000 + impCons, 1000, impCons),
    ...row('Export', 520, 2000 + expCons, 2000, expCons),
    ...row('Generation', 540, 3000 + genCons, 3000, genCons),
  ];
}

/*
 * A net exporter whose export offset cancelled their entire import, so no
 * units were billed at all. MSEDCL charges the fixed charge and prints the
 * duty line as 0.00 — duty is levied on units supplied, and none were.
 * Charging 16% of the fixed charge instead (₹22.40 on ₹140) put the rebuild
 * ₹22.40 above the bill's own printed total, so the bill could never close
 * and went to a human. Seen on two real bills a week apart.
 */
test('a bill with no billed units carries no duty, and still closes', () => {
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW) Export: 243 Import: 151 Adjusted: 151 Bank: 92'),
    ...meterRows(151, 243, 340),
    ...referenceRateRows(),
    ...chargeColumnItems(['140.00','0.00','0.00','0.00','0.00','0.00','1930.00','2070.00']),
  ];
  const bill = parseMSEDCL(items);
  assert.equal(bill.totalUnits, 0, 'import fully cancelled by the export offset is zero billed units, not a failure');
  assert.equal(bill.charges.duty, 0, 'no units supplied means no electricity duty — the bill prints 0.00');
  assert.equal(bill.charges.energy, 0);
  assert.equal(bill.charges.wheeling, 0);

  const { analyse } = require('../src/engine/analyse.js');
  assert.equal(analyse(bill).delta, 0, 'a zero-unit bill must reconcile to exactly ₹0.00 like any other');
});

/*
 * The same bill, for a second and nastier reason it failed. Its tariff
 * subtotal is ₹140.00 — which is also what the fixed-charge row prints. The
 * old closure check only asked whether our total turned up *somewhere*
 * among the printed numbers, so it "closed" on that coincidence, never read
 * the ₹1,930 other-charges row, and reported a ₹2,500 bill as ₹140. The
 * printed breakdown column is now checked before any such search.
 */
test('does not close on a coincidence when the printed column says otherwise', () => {
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW) Export: 243 Import: 151 Adjusted: 151 Bank: 92'),
    ...meterRows(151, 243, 340),
    ...referenceRateRows(),
    ...chargeColumnItems(['140.00','0.00','0.00','0.00','0.00','0.00','1930.00','2070.00']),
  ];
  const bill = parseMSEDCL(items);
  assert.equal(bill.charges.other, 1930, 'the other-charges row must be read, not left on the page');
  assert.equal(bill.charges.current, 2070,
    "this cycle's own charge is what the bill prints (2070), not the tariff subtotal that happens to equal a single row (140)");
});

/*
 * A real bill printed a per-unit figure of exactly 3.96 higher up page 2 —
 * earlier in document order than the energy-slab row it anchors on. Taking
 * the first match anchored the whole tariff read on a token with no rate row
 * to its right, so BOTH the slab table and the FAC table below it silently
 * fell back to hardcoded references. Nothing threw; the bill just failed
 * closure by the gap between the real FAC and the guessed one. Same lesson
 * as the meter-row and history-grid bleeds: qualify a positional anchor
 * against the structure it is supposed to introduce.
 */
test('ignores a stray 3.96 that is not the start of a rate row', () => {
  const stray = { s: '3.96', x: 450, x1: 470, y: 264, p: 1, h: 1000 };   // nothing to its right
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'),
    stray,                                   // deliberately before the real row
    ...minimalReconcilingBillItems(),
  ];
  const bill = parseMSEDCL(items);
  assert.equal(bill.facVintage, 'read',
    'the FAC row sits below the real slab row — anchoring on the stray loses it silently');
  assert.deepEqual(bill.slabs, [[100, 3.96], [200, 10.80], [200, 15.03], [500, 17.53], [Infinity, 17.53]]);
  assert.equal(bill.charges.current, 496.48, 'and the bill still closes exactly');
});

/*
 * "इतर आकार" (other charges) — a one-time fee, a debit adjustment, a
 * rounding correction — sits between the duty line and this cycle's own
 * total, and MSEDCL never prints the subtotal that comes before it. Two real
 * bills (₹2,060 and ₹62.62) were refused for a charge we had simply never
 * read, with every component we did compute printed correctly on the page.
 */
test('reads the other-charges row and includes it in this cycle\'s charge', () => {
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'),
    ...minimalReconcilingBillItems(),
    ...chargeColumnItems(['140.00','198.00','80.00','10.00','68.48','0.00','2060.00','2556.48']),
  ];
  const bill = parseMSEDCL(items);
  assert.equal(bill.totalUnits, 50);
  assert.equal(bill.charges.other, 2060);
  assert.equal(bill.charges.current, 2556.48,
    'the fee is part of what the bill charges this cycle, so it belongs inside the figure that reconciles');

  const { analyse } = require('../src/engine/analyse.js');
  assert.equal(analyse(bill).delta, 0,
    'reconstruct() must pick the fee up too, or the confidence check contradicts the parser');
});

/*
 * The column is only trusted when it reconciles against itself. A column
 * whose stated total is not the sum of its own rows is not the breakdown
 * column, and nothing read from it — least of all a fee — can be believed.
 */
test('ignores a breakdown column that does not add up', () => {
  const items = [
    ...syntheticItems('MSEDCL SOLAR NET METER (5.00KW)'),
    ...minimalReconcilingBillItems(),
    ...chargeColumnItems(['140.00','198.00','80.00','10.00','68.48','0.00','2060.00','9999.99']),
  ];
  const bill = parseMSEDCL(items);
  assert.equal(bill.charges.other, 0, 'a column that contradicts itself must not contribute a fee');
  assert.equal(bill.charges.current, 496.48, 'the bill falls back to closing on its printed total, as before');
});

/*
 * The rebuild panel lists each charge as its own row and then states our
 * total. Folding the other-charges line into the total without giving it a
 * row made those rows visibly fail to add up on screen — the kind of defect
 * that reads, to a customer, as the tool not being able to do arithmetic.
 * Assert the invariant the panel depends on, for every charge we display.
 */
test('every charge in the rebuild is itemised, so the rows add up to the total', () => {
  const { reconstruct } = require('../src/engine/tariff.js');
  const b = { totalUnits: 50, bp: 1.0, facVintage: 'A', charges: { fixed: 140, other: 2060 } };
  const R = reconstruct(b);
  const rows = R.fixed + R.energy + R.wheeling + R.fuel + R.duty + R.other;
  assert.equal(Math.round(rows * 100) / 100, R.total,
    'the itemised rows must sum to the stated total — any charge inside the total needs a row of its own');
  assert.ok(R.other > 0, 'and the other-charges line must survive into the breakdown, not just the total');
});
