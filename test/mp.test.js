const test = require('node:test');
const assert = require('node:assert');
const { parseMP, detectDiscom, columnEdges, cellAt, printedFormula, evalFormula } = require('../src/parsers/mp.js');
const { detectAndParse } = require('../src/parsers/index.js');
const { energyOfMP, reconstructMP, MP_SLABS } = require('../src/engine/tariff-mp.js');
const { genProvider, analyse } = require('../src/engine/analyse.js');

/* ============================================================
   Synthetic MP bills. Every figure here is invented — real MP
   bills are gitignored customer PII and never become the
   regression guard themselves. The x/y positions mirror the real
   template, because this parser is positional: a test built on
   label text alone would pass while the column matching rotted.
   ============================================================ */

/* Approximate glyph width is all the parser needs: it compares right
   edges against each other, never against an absolute. */
const W = 5.2;
const txt = (p, y, x, s) => ({ s: String(s), x, x1: x + String(s).length * W, y, p, h: 842 });
/* Right-aligned cell, the way every value in this template is set. */
const rnum = (p, y, x1, s) => ({ s: String(s), x: x1 - String(s).length * W, x1, y, p, h: 842 });
function words(p, y, x, str) {
  const out = []; let cx = x;
  for (const w of String(str).split(' ')) { out.push(txt(p, y, cx, w)); cx += w.length * W + 3.5; }
  return out;
}

/* Reading-table column right edges, as measured off real bills. */
const COL = { curr: 167, prev: 264, mf: 302, metered: 384, assessed: 470, final: 572 };
function readingHeader(p, y) {
  return [
    txt(p, y, 29, 'Particulars'),
    txt(p, y, 108.5, 'Current'), rnum(p, y, COL.curr, 'Reading'),
    txt(p, y, 201.7, 'Previous'), rnum(p, y, COL.prev, 'Reading'),
    rnum(p, y, COL.mf, 'M.F.'),
    txt(p, y, 333.3, 'Metered'), rnum(p, y, COL.metered, 'Units'),
    txt(p, y, 416.3, 'Assessed'), rnum(p, y, COL.assessed, 'Units'),
    txt(p, y, 505.8, 'Final'), rnum(p, y, COL.final, 'Consumption')
  ];
}
function readingRow(p, y, label, curr, prev, mf, metered, assessed, final) {
  return [
    txt(p, y, 22.3, label),
    rnum(p, y, COL.curr, curr), rnum(p, y, COL.prev, prev), rnum(p, y, COL.mf, mf),
    rnum(p, y, COL.metered, metered), rnum(p, y, COL.assessed, assessed), rnum(p, y, COL.final, final)
  ];
}
/* Charge block: label left-aligned in its column, value right-aligned at
   that column's edge. Left column ends at 290.5, right at 577.1. */
const chargeL = (p, y, label, v) => words(p, y, 17.7, label).concat(v == null ? [] : [rnum(p, y, 290.5, v)]);
const chargeR = (p, y, label, v) => words(p, y, 304.3, label).concat(v == null ? [] : [rnum(p, y, 577.1, v)]);

const DISCOM_HEAD = {
  MPWZ: ['MADHYA PRADESH PASCHIM KSHETRA VIDYUT VITRAN COMPANY LTD.', 'GST No: 23AADCM7397N1ZU | CIN No: U40109MP2002SGC015121'],
  MPCZ: ['MADHYA PRADESH MADHYA KSHETRA VIDYUT VITRAN COMPANY LTD.', 'GST No: 23AADCM6799G2Z4 | CIN No: U40109MP2002SGC015119'],
  MPEZ: ['MADHYA PRADESH POORV KSHETRA VIDYUT VITRAN COMPANY LTD.', 'GST No: 23AADCM6175E2ZM | CIN No: U40109MP2002SGC15120']
};

/* A bill that reconciles: 189.46 net units, built from the real MP slab
   table so the energy figure is the one the tariff actually implies. */
function mpBill(o) {
  o = o || {};
  const discom = o.discom || 'MPWZ';
  const imp = o.imp != null ? o.imp : 397.25;
  const exp = o.exp != null ? o.exp : 207.79;
  const residual = o.residual != null ? o.residual : 0;
  const net = o.net != null ? o.net : Math.round((imp - exp - residual) * 100) / 100;
  const energy = o.energy != null ? o.energy : energyOfMP(net);
  const fppas = o.fppas != null ? o.fppas : 20.34;
  const fixed = o.fixed != null ? o.fixed : 810;
  const duty = o.duty != null ? o.duty : 116;
  const ccb = o.ccb != null ? o.ccb : 0;
  const rebates = o.rebates != null ? o.rebates : -28.68;
  const subsidy = o.subsidy != null ? o.subsidy : 0;
  const A = Math.round((energy + fppas + fixed) * 100) / 100;
  const variant = o.variant || 1;
  /* Variant 1 adds the subsidy, variant 2 subtracts it. */
  const current = o.current != null ? o.current
    : Math.round(A + duty + ccb + rebates + (variant === 2 ? -subsidy : subsidy));

  const it = [];
  /* ---- page 1 ---- */
  it.push(...words(1, 20, 17, DISCOM_HEAD[discom][0]));
  it.push(...words(1, 40, 17, DISCOM_HEAD[discom][1]));
  it.push(...words(1, 60, 17, 'ELECTRICITY BILL NO: 710893407 BILL MONTH: ' + (o.month || 'AUG-2026')));
  it.push(...words(1, 75, 17, 'CONSUMER NO MOBILE EMAIL'));
  it.push(...words(1, 90, 17, 'N' + (o.cno || '3005008719') + ' 96xxxxx242'));
  it.push(...words(1, 105, 17, 'CONSUMER NAME ADDRESS'));
  it.push(...words(1, 120, 17, 'TEST CONSUMER ONE'));
  it.push(...words(1, 135, 17, 'DIVISION NAME ZONE / DC NAME GROUP / RD NO CONNECTION TYPE'));
  it.push(...words(1, 150, 17, (o.division || 'Testpur Central') + ' 3425005 - Test Zone TZ64 - 21 PERMANENT'));
  it.push(...words(1, 165, 17, 'PREMISE TYPE TARIFF CATEGORY CONNECTION DATE PHASE'));
  it.push(...words(1, 180, 17, 'URBAN ' + (o.cat || 'LV1 (LV1.2)') + ' 14/01/1998 THREE'));
  it.push(...words(1, 195, 17, 'SANCTIONED LOAD CONTRACT DEMAND NET METER PREPAID'));
  it.push(...words(1, 210, 17, (o.kw != null ? o.kw : '3.00') + ' KW 0.00 KW Yes No'));
  it.push(...words(1, 225, 17, 'Due Date Consumption Current Month Bill Previous Outstanding'));
  it.push(...words(1, 240, 17, '18/08/2026 ' + (imp - exp).toFixed(2) + ' 1998.00 0.00'));
  it.push(...words(1, 255, 17, 'Scan to Pay BILL DATE BILL TYPE METER READER BILL BASIS'));
  it.push(...words(1, 270, 17, '03/08/2026 Actual Bill Original Bill'));

  /* ---- page 2: readings ---- */
  it.push(...words(2, 20, 17, 'CURRENT READING DETAILS'));
  it.push(...words(2, 38, 25, 'METER S.NO. READ DATE READ TYPE READ SOURCE P.F MD'));
  it.push(...words(2, 46, 25, 'T0502339 ' + (o.readDate || '01/08/2026') + ' ' + (o.readType || 'NORMAL') + ' Smart Meter Read 0.94 2.33'));
  if (o.capacity !== null) {
    /* The real bill wraps this header over two printed lines and puts
       the value line ABOVE both, with the meter line (which also holds
       two plausible numbers) just beyond it. The fixture used to print
       the header on one line with the values below -- a layout no real
       MP bill has -- so the parser's anchor matched here and nowhere
       else. Keep this shaped like the real thing. */
    it.push(...words(2, 86, 17, (o.capacity != null ? o.capacity : '3.00') + ' ' + (o.carry != null ? o.carry : '0.00')));
    it.push(...words(2, 78, 17, 'CAPACITY UNITS'));
    it.push(...words(2, 71, 17, 'SOLAR PLANT CARRY FORWARD VNM / GNM'));
  }
  it.push(...readingHeader(2, 93.4));
  if (!o.noRegisters) {
    it.push(...readingRow(2, 111.2, 'IMPORT', o.impCurr != null ? o.impCurr : 6084.89, o.impPrev != null ? o.impPrev : 5687.64, '1.00', imp.toFixed(2), '0.00', imp.toFixed(2)));
    it.push(...readingRow(2, 129.1, 'EXPORT', o.expCurr != null ? o.expCurr : 5036.47, o.expPrev != null ? o.expPrev : 4828.68, '1.00', exp.toFixed(2), '0.00', exp.toFixed(2)));
    it.push(txt(2, 147, 124.6, 'Residual'), txt(2, 147, 153.9, 'Units'), txt(2, 147, 173.5, 'Adjusted'), rnum(2, 147, COL.final, residual.toFixed(2)));
    it.push(txt(2, 164.8, 156.5, 'Net'), rnum(2, 164.8, COL.metered, (imp - exp).toFixed(2)), rnum(2, 164.8, COL.final, net.toFixed(2)));
  } else {
    /* single-register connection: one plain reading row, no IMPORT/EXPORT */
    it.push(...readingRow(2, 111.2, '', 3953.74, 3870.15, '1.00', '83.59', '0.00', '83.59'));
  }

  /* ---- page 2: charge block ---- */
  it.push(...words(2, 185, 17, 'DETAILED BILL BREAKUP'));
  it.push(...words(2, 200, 239, 'Billing Charges Information'));
  let y = 229.4;
  const push = (l, lv, r, rv) => {
    if (l != null) it.push(...chargeL(2, y, l, lv));
    if (r != null) it.push(...chargeR(2, y, r, rv));
    y += 14.4;
  };
  if (variant === 1) {
    push('Energy', null, 'D) Subsidy (M.P. Govt.)', subsidy.toFixed(2));
    push('Energy charges', energy.toFixed(2), 'E) Current Month Bill (E = A + B + C + D)', current.toFixed(2));
    push('Fuel & Power Purchase Adjustment Surcharge', fppas.toFixed(2), 'Arrear', null);
    push('Fixed charges', fixed.toFixed(2), 'Principal arrear', '0.00');
    push('A) Sub Total', A.toFixed(2), 'Cumulative surcharge', '0.00');
    push('Electricity Duty', duty.toFixed(2), 'ASD Arrear', '0.00');
    push('CCB Adjustment', ccb.toFixed(2), 'Net Bill', current.toFixed(2));
    push('B) Sub Total', (duty + ccb).toFixed(2), 'Total Amount Payable', current.toFixed(2));
  } else {
    push('Energy', null, 'E) Subsidy (M.P. Govt.)', subsidy.toFixed(2));
    push('Energy charges', energy.toFixed(2), 'F) Current Month Bill (F = A + B + C + D - E)', current.toFixed(2));
    push('Fuel & Power Purchase Adjustment Surcharge', fppas.toFixed(2), 'Arrear', null);
    push('Fixed charges', fixed.toFixed(2), 'Principal arrear', '0.00');
    push('A) Sub Total', A.toFixed(2), 'Cumulative surcharge', '0.00');
    push('B) Electricity Duty', duty.toFixed(2), 'ASD Arrear', '0.00');
    push('C) CCB Adjustment', ccb.toFixed(2), 'G) Sub Total', '0.00');
    push('Rebate / Charges', null, 'H) Net Bill (H = F + G)', current.toFixed(2));
    push('Penal Charge (+)', '0.00', 'Total Amount Payable', current.toFixed(2));
  }
  push('Interest on Security Deposit (-)', '12.59', null, null);
  push('Online Payment Rebate (-)', '16.09', null, null);
  push(variant === 1 ? 'C) Sub Total' : 'D) Sub Total', rebates.toFixed(2), null, null);

  /* ---- page 2: TOD ---- */
  const tods = o.tod || [[198.17, 198.17, 0], [39.49, 29.49, 10.00], [79.27, -112.61, 191.88], [80.33, 74.42, 5.91]];
  tods.forEach((t, k) => {
    const yy = y + k * 28;
    it.push(...words(2, yy, 17, 'TOD' + (k + 1) + ' IMPORT 100.00 50.00 ' + t[0].toFixed(2) + ' 0.00 ' + t[0].toFixed(2) + ' ' + t[1].toFixed(2) + ' 0.00'));
    it.push(...words(2, yy + 14, 17, 'EXPORT 10.00 5.00 ' + t[2].toFixed(2) + ' 0.00 ' + t[2].toFixed(2)));
  });

  /* ---- page 3: consumption history ---- */
  it.push(...words(3, 20, 17, 'CONSUMPTION HISTORY'));
  it.push(...words(3, 35, 17, 'Bill Month Bill Date Reading Units MD PF'));
  const hist = o.hist || [['JUL-2026', '01/07/2026', '5687.64', '594.59'], ['JUN-2026', '01/06/2026', '5093.05', '780.31']];
  hist.forEach((h, k) => it.push(...words(3, 50 + k * 15, 17, h[0] + ' ' + h[1] + ' ' + h[2] + ' ' + h[3] + ' 3.60 0.97')));
  return it;
}

/* ============================================================ */

test('reproduces the MP slab table against hand-verified figures', () => {
  /* Each pair was read off a real bill and checked by hand.

     The sub-150 range is the only place the two candidate rate splits
     disagree, and the two sub-150 bills we have disagree with each
     other: a 45.33-unit November bill prints 213.49 (4.71 gives 213.50,
     4.55 gives 206.25) while a 124-unit July bill prints 653.16 (4.55
     gives 653.00, 4.71 gives 655.08). MPERC's published LV-1.2 schedule
     and the November bill agree on 4.71, and the July bill has an
     adjustment of its own -- its FPPAS is 2.1909% of its energy where
     every other July bill is 1.8821% -- so it is the one to distrust.
     This asserts the published rate; the July bill is deliberately NOT
     asserted, because pinning the table to it is what got this wrong
     the first time. */
  assert.ok(Math.abs(energyOfMP(45.33) - 213.50) < 0.02);
  assert.ok(Math.abs(energyOfMP(189.46) - 1080.69) < 0.02);
  assert.ok(Math.abs(energyOfMP(306.93) - 1910.17) < 0.02);
  assert.ok(Math.abs(energyOfMP(616.7) - 4152.91) < 0.02);
  assert.ok(Math.abs(energyOfMP(1496.4) - 10521.94) < 0.02);
  assert.strictEqual(energyOfMP(0), 0);
  /* Slab edges are 50/150/300, expressed as widths. */
  assert.deepStrictEqual(MP_SLABS.map(s => s[0]), [50, 100, 150, Infinity]);
});

test('identifies each MP DISCOM, and needs two markers rather than one', () => {
  assert.strictEqual(detectDiscom(DISCOM_HEAD.MPWZ.join(' ')).code, 'MPWZ');
  assert.strictEqual(detectDiscom(DISCOM_HEAD.MPCZ.join(' ')).code, 'MPCZ');
  /* MPEZ prints a five-digit CIN where the others use six. */
  assert.strictEqual(detectDiscom(DISCOM_HEAD.MPEZ.join(' ')).code, 'MPEZ');
  /* A single stray marker is not an identification. */
  assert.strictEqual(detectDiscom('some unrelated document mentioning PASCHIM KSHETRA'), null);
  assert.strictEqual(detectDiscom('an MSEDCL bill'), null);
});

test('closes a clean bill to the rupee and keeps every printed identity', () => {
  const b = parseMP(mpBill());
  assert.strictEqual(b.discom, 'MPWZ');
  assert.strictEqual(b.totalUnits, 189.46);
  assert.strictEqual(b.imp, 397.25);
  assert.strictEqual(b.exp, 207.79);
  for (const k of ['A', 'B', 'E', 'units', 'energy', 'formula']) {
    assert.notStrictEqual(b.closures[k], false, k + ' closure failed');
  }
  assert.ok(Math.abs(reconstructMP(b).total - b.charges.current) <= 0.6);
});

test('reads the bill-total formula rather than assuming which letter it is', () => {
  /* Both layouts appear about equally often in the field. */
  const v1 = parseMP(mpBill({ variant: 1 }));
  const v2 = parseMP(mpBill({ variant: 2 }));
  assert.strictEqual(v1.formula, 'E=+A+B+C+D');
  assert.strictEqual(v2.formula, 'F=+A+B+C+D-E');
  /* Both must land on the same money despite the letters moving. */
  assert.strictEqual(v1.charges.current, v2.charges.current);
  assert.strictEqual(v1.charges.rebates, v2.charges.rebates);
  assert.strictEqual(v1.charges.duty, v2.charges.duty);
});

test('takes the subsidy sign from the formula, not from a constant', () => {
  /* The two layouts disagree about the sign, and a real bill carrying a
     non-zero subsidy exists. Getting this wrong is a double-the-subsidy
     error — Rs 943 on the bill this was found on. */
  const added = parseMP(mpBill({ variant: 1, subsidy: 471.49 }));
  const taken = parseMP(mpBill({ variant: 2, subsidy: 471.49 }));
  assert.strictEqual(added.charges.subsidy, 471.49);
  assert.strictEqual(taken.charges.subsidy, -471.49);
  /* And each still reconciles against its own printed total. */
  assert.notStrictEqual(added.closures.E, false);
  assert.notStrictEqual(taken.closures.E, false);
  assert.ok(taken.charges.current < added.charges.current);
});

test('bills on the residual-adjusted units, not the figure printed on page 1', () => {
  /* Page 1 shows import minus export; the charge is built on that minus
     Residual Units Adjusted. A real bill differed by 74 units. */
  const b = parseMP(mpBill({ imp: 3135.22, exp: 2754.29, residual: 74, impPrev: 1433.82, impCurr: 4569.04 }));
  assert.strictEqual(b.residual, 74);
  assert.strictEqual(b.totalUnits, 306.93);
  assert.notStrictEqual(b.totalUnits, 380.93);
  assert.ok(Math.abs(b.charges.energyPrinted - energyOfMP(306.93)) < 0.02);
});

test('matches reading columns by nearest right edge, so a neighbour cannot win', () => {
  const edges = columnEdges({
    y: 1, items: readingHeader(2, 1)
  });
  assert.strictEqual(edges.length, 7);
  assert.ok(Math.abs(edges[edges.length - 1] - COL.final) < 1);
  /* Assessed and Final sit ~100pt apart; the tolerance must be far under
     half of that or the wrong column is read. */
  assert.ok(COL.final - COL.assessed > 60);
});

test('a missing cell reads as absent, not as the neighbouring column', () => {
  /* The real failure mode of a too-wide tolerance is not picking the
     wrong cell when both are present — nearest-match handles that — but
     claiming a value for a column that has none. Assessed and Final sit
     ~102pt apart, so any tolerance over ~51 lets an Assessed figure be
     reported as Final. */
  const edges = columnEdges({ y: 1, items: readingHeader(2, 1) });
  /* The binding constraint is the TIGHTEST pair, not the average one:
     Previous Reading (264) and M.F. (302) are just 38pt apart, so the
     tolerance has to stay under 19. Checked here so the number cannot be
     widened later on the belief that columns are ~100pt apart. */
  const gaps = edges.slice(1).map((e, i) => e - edges[i]);
  assert.ok(Math.min(...gaps) < 45, 'tightest column pair should be the constraint');
  const sparse = { y: 2, items: [txt(2, 2, 22, 'IMPORT'), rnum(2, 2, COL.prev, '123.45')] };
  assert.strictEqual(cellAt(sparse, edges, edges.length - 5), 123.45, 'Previous column holds the value');
  assert.strictEqual(cellAt(sparse, edges, edges.length - 4), null,
    'M.F. column is empty and must not borrow the Previous Reading figure');
  assert.strictEqual(cellAt(sparse, edges, edges.length - 1), null,
    'Final column is empty and must not borrow a distant figure');
});

test('treats a single-register bill as not-solar rather than as a parse failure', () => {
  assert.throws(
    () => parseMP(mpBill({ noRegisters: true, capacity: null })),
    e => e.code === 'MP_NOT_SOLAR'
  );
});

test('rejects a non-residential category up front', () => {
  assert.throws(() => parseMP(mpBill({ cat: 'LV2 (LV2.1)' })), e => e.code === 'MP_NOT_RESIDENTIAL');
  assert.throws(() => parseMP(mpBill({ cat: 'HV3' })), e => e.code === 'MP_NOT_RESIDENTIAL');
});

test('names the older bill layout instead of failing field by field', () => {
  const old = [
    ...words(1, 20, 17, 'Madhya Pradesh Madhya Kshetra Vidyut Vitran Company Ltd. : Energy Bill'),
    ...words(1, 40, 17, 'GST No. 23AADCM6799G2Z4 CIN No. U40109MP2002SGC015119')
  ];
  assert.throws(() => parseMP(old), e => e.code === 'MP_OLD_TEMPLATE');
});

test('flags an export register that never moved', () => {
  const b = parseMP(mpBill({ exp: 0, expCurr: 10494.00, expPrev: 10494.00, imp: 593, net: 593, readType: 'Manual' }));
  assert.strictEqual(b.exportStalled, true);
  const dx = analyse(b).dx;
  /* This is the largest thing that can be wrong with an MP solar bill,
     so it has to lead rather than sit below the generic charge note. */
  assert.strictEqual(dx[0].id, 'MP_EXPORT_NOT_READ');
  assert.strictEqual(dx[0].route, 'liaison');
});

test('does not flag a stalled export when export genuinely moved', () => {
  assert.strictEqual(parseMP(mpBill()).exportStalled, false);
});

test('measures the period back through months the meter was never read', () => {
  /* Five consecutive zero-unit months then a catch-up cycle: taking this
     as 31 days put implied generation at five times the array's physical
     ceiling. */
  const frozen = [
    ['JUL-2026', '01/07/2026', '1433.82', '0.00'], ['JUN-2026', '01/06/2026', '1433.82', '0.00'],
    ['MAY-2026', '01/05/2026', '1433.82', '0.00'], ['APR-2026', '01/04/2026', '1433.82', '0.00'],
    ['MAR-2026', '01/03/2026', '1433.82', '0.00']
  ];
  const b = parseMP(mpBill({ imp: 3135.22, exp: 2754.29, residual: 74, hist: frozen, impPrev: 1433.82, impCurr: 4569.04 }));
  assert.strictEqual(b.continuity, false);
  assert.strictEqual(b.unreadMonths.length, 5);
  assert.ok(b.days > 140, 'period should span the unread months, got ' + b.days);
  /* A clean bill keeps a normal month. */
  const clean = parseMP(mpBill());
  assert.strictEqual(clean.continuity, true);
  assert.ok(clean.days >= 28 && clean.days <= 32);
});

test('validates a supplied generation figure against the bill itself', () => {
  const b = parseMP(mpBill());
  /* Export is a subset of generation, so generation below it is impossible. */
  assert.strictEqual(genProvider({ ...b, genManual: b.exp - 1 }).rejected, 'below-export');
  /* And generation above what the array can physically make is a typo. */
  assert.strictEqual(genProvider({ ...b, genManual: 99999 }).rejected, 'above-capacity');
  const ok = genProvider({ ...b, genManual: 359 });
  assert.strictEqual(ok.available, true);
  assert.strictEqual(ok.source, 'manual');
  /* With nothing supplied it is simply unavailable, never guessed. */
  assert.strictEqual(genProvider(b).available, false);
  assert.strictEqual(b.gen, null);
});

test('never invents generation history from the one supplied figure', () => {
  const b = parseMP(mpBill());
  const a = analyse({ ...b, genManual: 359 });
  assert.strictEqual(a.gen.history.length, 0);
  /* So no month-on-month generation comparison can be stated. */
  assert.strictEqual(a.consMean3, null);
  assert.strictEqual(a.consBaselineOk, false);
});

test('keeps MSEDCL output unchanged when no MP engine is set', () => {
  /* The MP work added a reconstruction branch and renamed the issuer in
     copy; a bill with no engine must take the original path exactly. */
  const { reconstruct } = require('../src/engine/tariff.js');
  const demo = {
    totalUnits: 200, bp: 1, kw: 3, days: 30, imp: 200, exp: 0, exportOffset: 0,
    billedUnits: 200, adjusted: 0, gen: null, hist: [], payments: [],
    facVintage: 'A', charges: { fixed: 140, current: reconstruct({ totalUnits: 200, bp: 1, facVintage: 'A', charges: { fixed: 140 } }).total },
    terms: {}, continuity: true
  };
  const a = analyse(demo);
  assert.strictEqual(a.delta, 0);
  assert.ok(a.dx.some(d => d.id === 'CHARGE_FLOOR'), 'MSEDCL charge floor should still fire');
  assert.ok(!a.dx.some(d => d.id === 'MP_CHARGE_FLOOR'));
  assert.ok(/MSEDCL/.test(a.dx.find(d => d.id === 'CHARGE_FLOOR').en));
});

test('routes an MP bill without destroying an MSEDCL bill’s own diagnosis', () => {
  /* A try-each loop reported the LAST parser's "not my bill" error,
     throwing away a real MSEDCL failure. The MP bill must route to MP… */
  const b = detectAndParse(mpBill());
  assert.strictEqual(b.discom, 'MPWZ');
  /* …and a recognisably-MSEDCL bill that fails deep must keep its own
     error code rather than coming back as NOT_MP. */
  const msedclish = words(1, 20, 17, 'MSEDCL MAHAVITARAN bill with nothing else readable on it');
  assert.throws(() => detectAndParse(msedclish), e => e.code !== 'NOT_MP');
});

test('withholds marginal-rate advice while the slab rates are unconfirmed', () => {
  /* Two of thirteen real bills do not reproduce, so "your next unit costs
     X" must not be stated on these rates yet. */
  const { marginalRateMP, MP_RATES_CONFIRMED } = require('../src/engine/tariff-mp.js');
  const b = parseMP(mpBill());
  if (!MP_RATES_CONFIRMED) {
    assert.strictEqual(marginalRateMP(200, b), null);
    assert.ok(!analyse(b).dx.some(d => d.id === 'SLAB_ESCALATION'));
  }
});

test('explains the residual adjustment to a customer who can see both figures', () => {
  const b = parseMP(mpBill({ imp: 3135.22, exp: 2754.29, residual: 74, impPrev: 1433.82, impCurr: 4569.04 }));
  const dx = analyse(b).dx.find(d => d.id === 'MP_RESIDUAL_ADJUSTMENT');
  assert.ok(dx, 'residual adjustment should be explained');
  for (const lang of ['en', 'hi', 'mr']) {
    assert.ok(dx[lang] && dx[lang].length > 40, lang + ' copy missing');
    assert.ok(dx[lang].indexOf('306.93') >= 0, lang + ' should state the billed figure');
  }
});

test('does not describe MP charges with MSEDCL’s wheeling charge', () => {
  const dx = analyse(parseMP(mpBill())).dx;
  const floor = dx.find(d => d.id === 'MP_CHARGE_FLOOR');
  assert.ok(floor, 'MP bills need their own charge floor');
  assert.ok(!dx.some(d => d.id === 'CHARGE_FLOOR'), 'MSEDCL floor must not fire for MP');
  for (const lang of ['en', 'hi', 'mr']) {
    assert.ok(!/wheeling|व्हीलिंग|वहन/i.test(floor[lang]), lang + ' mentions wheeling, which MP does not levy');
    assert.ok(!/MSEDCL/.test(floor[lang]), lang + ' names the wrong DISCOM');
    assert.ok(/Paschim|पश्चिम|MP /i.test(floor[lang]), lang + ' should name the MP DISCOM');
  }
});

test('formula parsing handles both operators and rejects nonsense', () => {
  const rows = [{ y: 1, items: words(2, 1, 304, 'F) Current Month Bill (F = A + B + C + D - E)') }];
  const f = printedFormula(rows, 'Current Month Bill');
  assert.strictEqual(f.letter, 'F');
  assert.deepStrictEqual(f.terms.map(t => t[0] + t[1]), ['+A', '+B', '+C', '+D', '-E']);
  assert.strictEqual(evalFormula(f, { A: { value: 10 }, B: { value: 1 }, C: { value: 0 }, D: { value: 2 }, E: { value: 3 } }), 10);
  /* A letter the bill never defined must not silently evaluate to zero. */
  assert.strictEqual(evalFormula(f, { A: { value: 10 } }), null);
});

/* The renderer localises months by table lookup on two exact shapes:
   mLabel() splits hist[].m on '-' and indexes by month number, and
   monthYear() looks bill.month's first word up in a short-name table.
   MP originally emitted full month names for both, which produced
   "undefined ly 2026" in the history grid on every MP bill while every
   test still passed — nothing had ever asserted the shape. */
test('emits months in the shape the rest of the app localises', () => {
  const { mLabel, monthYear, MON } = require('../src/util.js');
  const b = parseMP(mpBill({ month: 'AUG-2026' }));

  assert.match(b.month, /^[A-Z][a-z]{2} \d{4}$/, 'bill.month should be "Aug 2026", got ' + b.month);
  assert.ok(MON.indexOf(b.month.split(' ')[0]) >= 0, b.month + ' is not a known short month');

  assert.ok(b.hist.length > 0, 'fixture should carry history');
  for (const h of b.hist) {
    assert.match(h.m, /^\d{4}-\d{2}$/, 'hist[].m should be "2026-07", got ' + h.m);
    const mm = +h.m.split('-')[1];
    assert.ok(mm >= 1 && mm <= 12, 'month number out of range in ' + h.m);
  }

  /* The actual failure was visible only once rendered, so assert on the
     rendered strings rather than only on the shapes that feed them. */
  for (const lang of ['en', 'hi', 'mr']) {
    assert.doesNotMatch(monthYear(b.month, lang), /undefined|NaN/, 'monthYear ' + lang);
    for (const h of b.hist) {
      assert.doesNotMatch(mLabel(h.m, lang), /undefined|NaN/, 'mLabel ' + lang + ' on ' + h.m);
    }
  }
});

/* An MP customer must never be told about MSEDCL, mahadiscom.in, or a
   wheeling charge — their DISCOM is a different company and their bill
   has no such charge. The engine's text outputs are asserted directly
   so this is caught in CI rather than only by rendering in a browser. */
test('MP output never mentions MSEDCL, its portal, or its wheeling charge', () => {
  const { writeup } = require('../src/engine/writeup.js');
  const { provenance } = require('../src/engine/provenance.js');
  const FAIL_COPY = require('../src/copy/fail.js');

  const b = parseMP(mpBill({}));
  b.genManual = Math.round((b.exp || 0) * 1.4) + 1;
  const a = analyse(b);

  assert.equal(a.bill.engine, 'mp');
  assert.ok(a.bill.discomName && !/MSEDCL/.test(a.bill.discomName));

  const BANNED = /MSEDCL|mahadiscom|wheeling|वहन आकार/i;
  for (const lang of ['en', 'hi', 'mr']) {
    const text = writeup(a, lang);
    assert.doesNotMatch(text, BANNED, 'writeup/' + lang + ' names a Maharashtra-only thing');
    /* The letter must still name the real DISCOM somewhere. */
    assert.match(text, new RegExp(a.bill.discomName), 'writeup/' + lang + ' never names the DISCOM');

    const notes = JSON.stringify(provenance(a));
    assert.doesNotMatch(notes, BANNED, 'provenance/' + lang + ' names a Maharashtra-only thing');
  }

  /* And the MP failure screens must not send the customer to Maharashtra. */
  for (const code of Object.keys(FAIL_COPY).filter(c => c.startsWith('MP_'))) {
    assert.doesNotMatch(FAIL_COPY[code].join(' '), BANNED, 'fail copy ' + code);
  }
});

/* The "without solar this month would have cost..." figure is rebuilt
   from the consumption total rather than the billed units. It was
   running MSEDCL's reconstruct() on MP bills, which adds a wheeling
   charge at Rs 1.60/unit and a flat 16% duty that MP does not levy —
   roughly doubling the quoted figure. It must use the bill's own
   tariff. */
test('the without-solar figure uses MP rates, not MSEDCL rates', () => {
  const { reconstruct } = require('../src/engine/tariff.js');
  const b = parseMP(mpBill({}));
  const consumption = 548.46;
  const asMP = reconstructMP({ ...b, totalUnits: consumption }).total;

  /* Energy alone is the telescopic MP table, hand-checked:
     50*4.55 + 100*5.75 + 150*7.05 + 248.46*7.24 */
  const expectEnergy = 50 * 4.55 + 100 * 5.75 + 150 * 7.05 + 248.46 * 7.24;
  assert.ok(Math.abs(energyOfMP(consumption) - expectEnergy) < 0.01,
    'MP energy for ' + consumption + ' units: got ' + energyOfMP(consumption));

  /* MP's counterfactual is the MP energy plus the bill's own printed
     non-energy components — nothing per-unit beyond the slabs. */
  const nonEnergy = asMP - energyOfMP(consumption);
  const printedNonEnergy = reconstructMP(b).total - energyOfMP(b.totalUnits);
  assert.ok(Math.abs(nonEnergy - printedNonEnergy) < 0.01,
    'non-energy components should not scale with units');

  /* And it must differ from what MSEDCL's tariff would have said, or
     the dispatch is not actually happening. */
  const asMSEDCL = reconstruct({ ...b, totalUnits: consumption }).total;
  assert.ok(asMSEDCL > asMP * 1.5,
    'expected MSEDCL rates to inflate this; MP ' + Math.round(asMP) + ' vs MSEDCL ' + Math.round(asMSEDCL));
});

/* ---- MP fixed charge ----------------------------------------------
   Above 150 units MP ignores sanctioned load entirely: it derives a
   load from consumption at 0.1 kW per 15 units and charges Rs 30 per
   0.1 kW, rounding part blocks up. That is why a 3 kW connection pays
   Rs 810 one month and Rs 1200 the next, and why a 4 kW connection can
   pay less than a 3 kW one — facts that looked like parser bugs until
   the rule was found. The figures below are taken from real bills and
   contain no customer identifiers. */
test('derives the MP fixed charge from import units, not sanctioned load', () => {
  const { fixedOfMP, MP_FIXED_MIN_UNITS } = require('../src/engine/tariff-mp.js');

  /* [import units, printed fixed charge] from fourteen real bills. */
  const REAL = [
    [397.25, 810], [594.59, 1200], [593, 1200], [679.66, 1380], [429.65, 870],
    [345.26, 720], [280.27, 570], [355, 720], [757.61, 1530], [865.23, 1740],
    [863.11, 1740], [1855.8, 3720], [3135.22, 6300]
  ];
  for (const [imp, want] of REAL) {
    assert.equal(fixedOfMP(imp), want, 'import ' + imp + ' should give ' + want);
  }

  /* Every charge is a whole number of Rs 30 blocks, and a part block
     counts as a whole one. */
  for (const [imp] of REAL) assert.equal(fixedOfMP(imp) % 30, 0);
  assert.equal(fixedOfMP(300), 600, 'exactly 20 blocks');
  assert.equal(fixedOfMP(300.01), 630, 'a part block rounds up');

  /* Below the band the tariff uses a flat per-connection charge we have
     never seen on a bill, so the model declines rather than guessing. */
  assert.equal(fixedOfMP(MP_FIXED_MIN_UNITS), null);
  assert.equal(fixedOfMP(120), null);
  assert.equal(fixedOfMP(0), null);
  assert.equal(fixedOfMP(null), null);

  /* Net units would be the intuitive basis and it is the wrong one —
     on a solar bill import and net differ, and only import fits. */
  assert.notEqual(fixedOfMP(189.46), 810, 'net units must not reproduce it');
  assert.equal(fixedOfMP(397.25), 810, 'import units must');
});

/* ---- what the two energy outliers actually are --------------------
   Neither is a tariff-table error. On both, every other printed
   identity closes AND the fixed charge reproduces exactly from the
   import reading — so the discrepancy is confined to the DISCOM's own
   energy line. The fuel surcharge then separates the two cases, because
   it is a flat monthly percentage of the energy charge. */
test('isolates an unexplained energy charge to the DISCOM own line', () => {
  const { energyOfMP, fixedOfMP, fppasRatioMP, fppasAgreesMP } = require('../src/engine/tariff-mp.js');
  const JUL_AUG = 0.018821, OCT_NOV = 0.042724;

  /* Figures as printed on two real bills. */
  const jul = { imp: 594.59, net: 287.20, energy: 1778.58, fppas: 56.26, fixed: 1200 };
  const nov = { imp: 593.00, net: 593.00, energy: 3970.60, fppas: 169.64, fixed: 1200 };
  const asBill = o => ({ imp: o.imp, charges: { energyPrinted: o.energy, fppas: o.fppas, fixed: o.fixed } });

  /* The fixed charge closes on both, which is what rules out a misread
     of the charge block as the explanation. */
  assert.equal(fixedOfMP(jul.imp), jul.fixed);
  assert.equal(fixedOfMP(nov.imp), nov.fixed);

  /* The energy line does not, in opposite directions — so it is not a
     single wrong rate either, which would be consistently signed. */
  const julGap = jul.energy - energyOfMP(jul.net);
  const novGap = nov.energy - energyOfMP(nov.net);
  assert.ok(julGap > 8 && julGap < 9, 'jul gap ' + julGap.toFixed(2));
  assert.ok(novGap < -10 && novGap > -11, 'nov gap ' + novGap.toFixed(2));
  assert.ok(julGap * novGap < 0, 'the two gaps must have opposite signs');

  /* November: the surcharge matches its own printed energy at the
     month rate, so the DISCOM derived the rest of the block from that
     one figure — a single adjustment inside the energy line. */
  assert.equal(fppasAgreesMP(asBill(nov), OCT_NOV), true);

  /* July: the surcharge does NOT match, so that bill carries a second
     adjustment in the surcharge line as well. */
  assert.equal(fppasAgreesMP(asBill(jul), JUL_AUG), false);
  assert.ok(fppasRatioMP(asBill(jul)) > 0.03, 'july ratio is far above the month rate');

  /* A bill that does close must still pass, or the check is vacuous. */
  const ok = { imp: 397.25, net: 189.46, energy: 1080.69, fppas: 20.34, fixed: 810 };
  assert.equal(ok.energy, energyOfMP(ok.net));
  assert.equal(fixedOfMP(ok.imp), ok.fixed);
  assert.equal(fppasAgreesMP(asBill(ok), JUL_AUG), true);
});

/* ---- what one more unit costs in MP -------------------------------
   Three of the four components scale with the energy charge and are
   taken from the bill in hand, not from a remembered rate — the
   surcharge and duty are both revised periodically and a memorised
   figure would go stale. The fourth is the one nobody expects: MP's
   "fixed" charge steps up Rs 30 per 15 units of import, so every
   imported unit carries Rs 2 of it. */
test('prices one more MP unit from the bill own surcharge and duty', () => {
  const { marginalRateMP, MP_BANDS, MP_FIXED_PER_BLOCK, MP_UNITS_PER_BLOCK,
          energyOfMP, MP_RATES_CONFIRMED } = require('../src/engine/tariff-mp.js');

  /* MP's own slab edges, whatever the gate says — the ladder must never
     fall back to MSEDCL's 100/300/500. */
  assert.deepStrictEqual(MP_BANDS.map(x => x[0]), [0, 50, 150, 300]);

  /* The gate is currently closed: the schedule in force after August
     2026 is not pinned, so no per-unit figure may reach a customer.
     Assert the gate actually holds shut rather than skipping. */
  if (!MP_RATES_CONFIRMED) {
    const b0 = { imp: 397.25, charges: { energyPrinted: 1080.69, fppas: 20.34, duty: 116 } };
    for (const u of [10, 100, 200, 400]) {
      assert.equal(marginalRateMP(u, b0), null,
        'gate is shut but a rate escaped at ' + u + ' units');
    }
    return;
  }

  /* A real bill: 189.46 net units, 397.25 import. */
  const b = { imp: 397.25, charges: { energyPrinted: 1080.69, fppas: 20.34, duty: 116 } };
  const fixedStep = MP_FIXED_PER_BLOCK / MP_UNITS_PER_BLOCK;
  assert.equal(fixedStep, 2, 'Rs 30 per 15 units is Rs 2 a unit');

  /* Built by hand from the bill's own shares, so the test fails if the
     composition changes rather than merely tracking the code. */
  const share = 1 + 20.34 / 1080.69 + 116 / 1080.69;
  for (const u of [10, 100, 200, 400]) {
    const step = energyOfMP(u + 1) - energyOfMP(u);
    const want = Math.round((step * share + fixedStep) * 100) / 100;
    assert.equal(marginalRateMP(u, b), want, 'at ' + u + ' units');
  }

  /* It must rise with consumption, and sit above the bare slab rate by
     more than the energy-proportional part alone — that gap is the
     fixed charge, and dropping it would understate by a quarter. */
  const top = marginalRateMP(400, b), bottom = marginalRateMP(10, b);
  assert.ok(top > bottom, 'the ladder must climb');
  assert.ok(top - 7.24 * share > 1.9, 'the fixed step must be in there');

  /* Below the per-block band an extra unit adds no fixed charge. */
  const low = { imp: 120, charges: { energyPrinted: 500, fppas: 9, duty: 55 } };
  const lowShare = 1 + 9 / 500 + 55 / 500;
  /* slab 2 is 5.67 -- proven by the 124.9-unit November bill */
  assert.equal(marginalRateMP(100, low), Math.round(5.67 * lowShare * 100) / 100);

  /* A bill missing the inputs gets no figure rather than a wrong one. */
  assert.equal(marginalRateMP(100, { imp: 397, charges: {} }), null);
  assert.equal(marginalRateMP(100, null), null);

});

/* The rule that explains the charge floor used to tell MP customers
   their fixed charge was set by sanctioned load and owed whatever they
   imported. Both are false above 150 units, and the false version told
   a solar customer that a charge they can actually reduce was beyond
   reach. */
test('does not tell MP customers their fixed charge is beyond reach', () => {
  const b = parseMP(mpBill({}));
  b.genManual = Math.round((b.exp || 0) * 1.4) + 1;
  const a = analyse(b);
  const floor = a.dx.find(d => d.id === 'MP_CHARGE_FLOOR');
  assert.ok(floor, 'the charge-floor rule should still fire for MP');
  for (const k of ['en', 'hi', 'mr']) {
    const body = floor[k] || '';
    assert.doesNotMatch(body, /sanctioned load|स्वीकृत लोड|मंजूर भारानुसार/,
      k + ' still ties the fixed charge to sanctioned load');
    assert.doesNotMatch(body, /even if you import nothing|even in a month/i,
      k + ' still claims it is owed at zero import');
  }
  assert.match(floor.en, /not actually fixed/, 'it should say what is true instead');
  assert.match(floor.en, /15/, 'and name the per-15-unit step');
});

/* The sanctioned-load claim was wrong in four separate places once the
   fixed-charge rule was understood: the diagnosis rule, the ledger row
   note, the glossary entry and the "why isn't my bill zero" answer. The
   rule itself is covered above; this sweeps the copy. It asserts the
   substance rather than banning a phrase, because "nothing to do with
   your sanctioned load" is a correction worth printing — what must not
   survive is the claim that the charge does not move with usage. */
test('no MP copy claims the fixed charge is invariant', () => {
  /* assertions of invariance, per language */
  const INVARIANT = {
    en: /does not change with how much you use|applies whatever you use|owed in full even/i,
    hi: /इससे यह नहीं बदलता|हर हाल में लगता है/,
    mr: /त्यावर तो बदलत नाही|वापर कितीही असो लागतोच/
  };
  for (const lang of ['en', 'hi', 'mr']) {
    const c = require('../src/copy/' + lang + '.js');
    const mpGloss = JSON.stringify(c.glossaryMP);
    assert.doesNotMatch(mpGloss, INVARIANT[lang], lang + ' MP glossary still calls it invariant');
    assert.match(mpGloss, /15/, lang + ' MP glossary should name the per-15-unit step');
    assert.match(mpGloss, /30/, lang + ' MP glossary should name the Rs 30 block');

    /* The MSEDCL glossary legitimately says all of this — MSEDCL's fixed
       charge really does scale with sanctioned load and not with usage.
       The sweep must not have touched it. */
    assert.match(JSON.stringify(c.glossary), /sanctioned load|मंज़ूर लोड|स्वीकृत लोड|मंजूर भार/,
      lang + ' MSEDCL glossary lost a true statement');
  }
});

/* The plant block's header wraps over two printed lines, so the old
   anchor string "SOLAR PLANT CAPACITY" existed on no real bill. The
   parser matched nothing, capacity quietly fell back to sanctioned load
   and the banked balance always read as nought -- on a bill printing
   612.87 carried-forward units. The fixture hid it by printing the
   header on a single line, which is why 187 tests stayed green. */
test('reads plant capacity and banked units off the wrapped header', () => {
  const b = parseMP(mpBill({ capacity: '3.78', carry: '612.87' }));
  assert.equal(b.capacity, 3.78);
  assert.equal(b.carryForward, 612.87);

  /* The meter line sits one row beyond the value line and carries its
     own pair of plausible numbers -- power factor 0.94 and MD 2.33.
     Reading that one instead gives a 0.94 kW rooftop, which is the
     failure this guards. */
  assert.notEqual(b.capacity, 0.94);

  /* A bill with no plant block reports null, never nought: claiming a
     customer has no banked units when we simply did not read them is
     the more damaging of the two errors. */
  const none = parseMP(mpBill({ capacity: null }));
  assert.equal(none.carryForward, null);
  assert.equal(none.bankOpening, null);

  /* and null must not trip the banked-units diagnosis */
  assert.ok(!(none.bankOpening > 0));
});

/* Four of thirteen bills in the December sample were net exporters --
   more sent to the grid than taken back, so no energy charge at all.
   Before this rule they head-lined on MP_CHARGE_FLOOR, which told
   someone who finished the month ahead that their fixed charge was not
   fixed: true, but not the thing to lead with. */
test('leads a net-export bill with the surplus, not the fixed charge', () => {
  const b = parseMP(mpBill({ imp: 167.66, exp: 492.13, capacity: '3.78', carry: '612.87' }));
  b.genManual = Math.round((b.exp || 0) * 1.2);
  const a = analyse(b);
  assert.ok(a.totalUnits < 0, 'fixture should be a net exporter');
  assert.equal(a.dx[0].id, 'MP_NET_EXPORT', 'the surplus must headline');

  for (const k of ['en', 'hi', 'mr']) {
    const body = a.dx[k === 'en' ? 'en' : k] || a.dx[0][k];
    assert.match(body, /324\.47/, k + ' should state the surplus');
    assert.match(body, /612\.87/, k + ' should state the banked balance');
    assert.match(body, /₹/, k + ' should mark the fixed charge as rupees');
    /* it must not promise cash for exported units */
    assert.match(body, /cash|पैसा नहीं|पैसे मिळत नाहीत/, k + ' should say banked units are not paid out');
  }

  /* With the plant block absent the balance is unknown, and the rule
     must not invent a figure or claim the customer has none. */
  const noPlant = parseMP(mpBill({ imp: 167.66, exp: 492.13, capacity: null }));
  noPlant.genManual = Math.round((noPlant.exp || 0) * 1.2);
  const a2 = analyse(noPlant);
  const d2 = a2.dx.find(d => d.id === 'MP_NET_EXPORT');
  assert.ok(d2, 'the rule should still fire without the plant block');
  assert.doesNotMatch(d2.en, /balance now stands at/, 'must not state an unread balance');
  assert.doesNotMatch(d2.en, /\b0 units\b/, 'must never claim nought banked units');

  /* A normal importing bill must not trigger it. */
  const imp = parseMP(mpBill({}));
  imp.genManual = Math.round((imp.exp || 0) * 1.2);
  assert.ok(!analyse(imp).dx.some(d => d.id === 'MP_NET_EXPORT'));
});

/* The ladder's gate is per bill, not per state. 20 of 33 sampled MP
   bills reproduce their printed energy charge exactly; the other 13 do
   not, and their residuals reduce to no consistent alternative rate. A
   bill we could not reproduce is a bill whose schedule we do not know,
   so it gets no per-unit figure at all rather than a plausible guess. */
test('quotes a per-unit rate only on a bill whose energy we reproduced', () => {
  const { ladderAllowedMP } = require('../src/engine/tariff-mp.js');
  const charges = { energyPrinted: 1080.69, fppas: 20.34, duty: 116 };

  assert.equal(ladderAllowedMP({ closures: { energy: true }, charges }), true);
  assert.equal(ladderAllowedMP({ closures: { energy: false }, charges }), false,
    'a bill that did not reconcile must not be priced');
  assert.equal(ladderAllowedMP({ closures: { energy: null }, charges }), false,
    'unknown is not the same as closed');
  assert.equal(ladderAllowedMP({ charges }), false, 'no closures at all means no rate');
  assert.equal(ladderAllowedMP(null), false);

  /* A net exporter reconciles trivially -- nought against nought -- but
     their next unit comes out of the banked balance, not off a slab, so
     a slab rate would be actively wrong rather than merely unknown. */
  assert.equal(ladderAllowedMP({ closures: { energy: true }, charges: { energyPrinted: 0 } }), false,
    'a net exporter must not be shown a slab rate');
});

/* MP prorates slab WIDTHS by the meter-reading span on some bills and
   not on others. Rather than hardcode which (the split tracks DISCOM
   and date, but that is an observed pattern, not a published rule, and
   a wrong cutoff would fail silently) the engine tries both and keeps
   whichever reproduces the printed charge. */
test('picks the slab-width schedule the bill itself was billed on', () => {
  const { slabScaleMP, slabScalesMP, energyOfMP } = require('../src/engine/tariff-mp.js');

  /* Widths really do scale. A 31-day 604-unit bill prints 4050.24 and a
     32-day 159-unit bill prints 850.65; fixed widths give 4060.96 and
     865.95, so they are out by Rs 10.72 and Rs 15.30, while prorating
     by the reading span closes all but Rs 0.32 of each.

     That leftover Rs 0.32 is the same on both and is NOT yet explained
     -- days/30 is very close to, but not exactly, the base MP uses
     (solving per bill gives 31.03 days where the meter span says 31).
     It sits inside the Rs 0.50 closure tolerance, so these bills now
     reconcile, but they reconcile to about a third of a rupee rather
     than to the paisa the fixed-width bills manage. Worth revisiting. */
  assert.equal(energyOfMP(604, 1), 4060.96);
  assert.ok(Math.abs(energyOfMP(604, 31 / 30) - 4050.24) < 0.4, '31-day span: within Rs 0.40');
  assert.equal(energyOfMP(159, 1), 865.95);
  assert.ok(Math.abs(energyOfMP(159, 32 / 30) - 850.65) < 0.4, '32-day span: within Rs 0.40');
  /* and the prorated figure must be much closer than the fixed one */
  assert.ok(Math.abs(energyOfMP(604, 31 / 30) - 4050.24) < Math.abs(4060.96 - 4050.24) / 10);

  /* only two candidates are ever tried -- this is not a free parameter */
  assert.deepStrictEqual(slabScalesMP({ days: 30 }), [1]);
  assert.deepStrictEqual(slabScalesMP({ days: 31 }), [1, Math.round((31 / 30) * 1e6) / 1e6]);
  assert.deepStrictEqual(slabScalesMP({ days: 0 }), [1], 'a missing span offers no second guess');
  assert.deepStrictEqual(slabScalesMP({ days: 900 }), [1], 'an absurd span offers no second guess');

  /* a real 31-day November bill: 604 units printed at 4050.24, which is
     the prorated schedule, not the fixed one */
  const prorated = { totalUnits: 604, days: 31, charges: { energyPrinted: 4050.24 } };
  assert.equal(slabScaleMP(prorated), Math.round((31 / 30) * 1e6) / 1e6);

  /* a real 31-day August bill reconciles on fixed widths and must NOT
     be dragged onto the prorated schedule */
  const fixed = { totalUnits: 1496.4, days: 31, charges: { energyPrinted: 10521.94 } };
  assert.equal(slabScaleMP(fixed), 1);

  /* when neither schedule reproduces the bill we fall back to the
     standard one and let the closure fail, rather than hunting for a
     scale that happens to fit */
  const neither = { totalUnits: 604, days: 31, charges: { energyPrinted: 9999 } };
  assert.equal(slabScaleMP(neither), 1);
  assert.equal(slabScaleMP({ totalUnits: 100, days: 31, charges: {} }), 1);
});

/* The generation window shown to the customer must END THE DAY BEFORE
   the closing reading. A reading is an instant: 01/10 to 01/11 covers
   1-31 October, and showing "01-10 to 01-11 -- 31 days" invites 32 days
   of generation against a 31-day bill. MP prints no generation figure,
   so this label is the only thing telling the customer which days to
   add up, and the error is systematic -- always an overstatement. */
test('ends the generation window the day before the closing reading', () => {
  const read = o => parseMP(mpBill(o)).terms;

  /* the ordinary case: 27 of 33 real bills read on the 1st */
  const t = read({ readDate: '01/11/2026' });
  assert.equal(t.readDate, '01/11/2026', 'the reading date itself is untouched');
  assert.equal(t.periodTo, '31-10-2026', 'window ends 31 Oct, not 1 Nov');

  /* month lengths and year ends need real date arithmetic, not a
     decremented day number */
  assert.equal(read({ readDate: '01/12/2026' }).periodTo, '30-11-2026', '30-day month');
  assert.equal(read({ readDate: '01/03/2026' }).periodTo, '28-02-2026', 'February');
  assert.equal(read({ readDate: '01/01/2027' }).periodTo, '31-12-2026', 'year rollover');

  /* and a mid-month reader, which 6 of 33 real bills are */
  assert.equal(read({ readDate: '13/11/2026' }).periodTo, '12-11-2026', 'mid-month');

  /* the window and the day count must agree: periodFrom..periodTo
     inclusive should be exactly `days` long */
  const b = parseMP(mpBill({ readDate: '01/11/2026' }));
  const dmy = s => { const p = s.split('-'); return new Date(+p[2], +p[1] - 1, +p[0]); };
  if (b.terms.periodFrom && b.terms.periodTo) {
    const span = Math.round((dmy(b.terms.periodTo) - dmy(b.terms.periodFrom)) / 864e5) + 1;
    assert.equal(span, b.days, 'the dates shown must span exactly `days`');
  }
});

/* MP's printed BILL MONTH is the month the bill was RAISED, not the
   month that was consumed: a bill read on the 1st covers the whole of
   the previous month while naming this one. It is not even self
   consistent -- two real Paschim bills read on 01/12/2026, both
   covering 1-30 November, print DEC-2026 and NOV-2026. So the cycle is
   named from its dates, matching MSEDCL, which already names the month
   it consumed. */
test('names a cycle after the month it consumed, not the month billed', () => {
  /* The default synthetic bill already is the reported case: it prints
     BILL MONTH AUG-2026 while its readings cover 1-31 July. */
  const b = parseMP(mpBill());
  assert.equal(b.terms.periodFrom, '01-07-2026');
  assert.equal(b.terms.periodTo, '31-07-2026');
  assert.equal(b.month, 'Jul 2026', 'a 1-31 July bill is a July bill, not August');

  /* The history column has to move with it. Left alone it would have
     read "Jul" beside a current column also reading "Jul" -- which is
     worse than the original off-by-one, not better. */
  assert.ok(b.hist.length > 1);
  assert.equal(b.hist[0].m, '2026-06', 'the previous column is June');
  assert.notEqual(b.hist[0].m, '2026-07');

  /* history still runs newest first, one month apart */
  for (let i = 1; i < b.hist.length; i++) {
    assert.ok(b.hist[i].m < b.hist[i - 1].m, 'history runs newest first');
  }

  /* majority of days, not the month the period ends in: 4 July to
     4 August is 28 days of July against 4 of August */
  const { dominantMonth } = require('../src/parsers/mp.js');
  assert.deepStrictEqual(dominantMonth(new Date(2026, 6, 4), new Date(2026, 7, 4)), { y: 2026, mo: 6 });
  /* a clean month is unambiguous */
  assert.deepStrictEqual(dominantMonth(new Date(2026, 10, 1), new Date(2026, 10, 30)), { y: 2026, mo: 10 });
  /* and a period we cannot bound yields nothing rather than a guess */
  assert.equal(dominantMonth(null, new Date(2026, 10, 30)), null);
  assert.equal(dominantMonth(new Date(2026, 10, 30), new Date(2026, 10, 1)), null);
});
