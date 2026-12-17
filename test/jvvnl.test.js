const test = require('node:test');
const assert = require('node:assert');
const { parseJVVNL, detectRajasthan } = require('../src/parsers/jvvnl.js');
const { detectAndParse } = require('../src/parsers/index.js');
const { analyse } = require('../src/engine/analyse.js');
const { engineOf, ENGINES } = require('../src/engine/engines.js');
const { writeup } = require('../src/engine/writeup.js');
const { RJ_SCHEDULES, energyOfRJ, scheduleOfRJ, schemeOfRJ, marginalRateRJ, rjR2 } = require('../src/engine/tariff-rj.js');

/* ============================================================
   Synthetic JVVNL bills. Every figure, name and number is invented;
   real bills are gitignored customer PII. Positions mirror the real
   page, because the parser is positional.
   ============================================================ */
const W = 4;
const at = (y, x, s) => ({ s: String(s), x, x1: x + String(s).length * W, y, p: 1, h: 842 });
const mid = (y, c, s) => at(y, c - String(s).length * W / 2, s);
const words = (y, x, str) => { let cx = x; return str.split(' ').map(w => { const i = at(y, cx, w); cx = i.x1 + 2; return i; }); };
const NEW = RJ_SCHEDULES[1];

function bill(o = {}) {
  const v = { company: 'JAIPUR', category: 'DS', imp: 500, exp: 200, gen: 400, bp: '1.00', fixed: 400, fuel: 100,
    arrears: 0, rate: 2.71, reg: true, solar: true, schedule: NEW, netOff: 0, hist: null, ...o };
  const units = Math.max(0, v.imp - v.exp), bp = +v.bp;
  const energy = energyOfRJ(units, bp, v.schedule), nigam = rjR2(energy + v.fixed + v.fuel);
  const dutyUnits = v.gen + v.imp - v.exp, duty = rjR2(dutyUnits * 0.4), cess = rjR2(v.imp * 0.15);
  const total = rjR2(nigam + duty + cess);
  const scheme = v.reg ? schemeOfRJ(units, bp, energy, total, v.schedule) : 0;
  const credit = rjR2(Math.max(0, v.exp - v.imp) * v.rate);
  const net = Math.round(total + v.arrears - credit - scheme) + v.netOff;
  const I = [...words(20, 100, v.company + ' VIDYUT VITRAN NIGAM LTD'),
    ...words(60, 10, 'BASIC DETAILS'), ...words(75, 10, 'Category'), at(75, 70, v.category),
    ...words(75, 150, 'Sanctioned Load'), at(75, 230, '5.00(KW)'),
    ...words(87, 10, 'Urban / Rural'), at(87, 80, 'U'),
    ...words(24, 205, 'Net Billed'), at(32, 240, units),
    ...words(36, 205, 'Due Date'), at(43, 240, '20-06-2026'),
    ...words(47, 205, 'Bill Month'), at(54, 240, '202606'),
    ...words(150, 10, 'Reading'), at(160, 108, '01-06-2026'), at(160, 248, '01-05-2026'),
    ...words(60, 305, 'Billing Period'), at(60, 400, v.bp),
    ...words(72, 305, 'Bill Issue Date'), at(72, 400, '05-06-2026')];
  if (v.solar) I.push(at(200, 170, 'Export'), at(200, 240, 'Import'),
    ...words(215, 10, 'Current (i) KWH'), mid(215, 182, 1000 + v.exp), mid(215, 252, 2000 + v.imp),
    ...words(230, 10, 'Previous (i) KWH'), mid(230, 182, 1000), mid(230, 252, 2000),
    ...words(245, 10, 'Difference (i) KWH'),
    ...words(260, 10, 'Multiplying Factor'), at(260, 200, 1),
    ...words(275, 10, 'Total Import/Export'), mid(275, 182, v.exp), mid(275, 252, v.imp),
    ...words(290, 10, 'Net Generation KWH'), at(290, 200, v.gen),
    ...words(305, 10, 'Installed Capacity'), at(305, 200, 5),
    ...words(320, 10, 'Total Consumption for ED'), at(320, 200, dutyUnits));
  I.push(at(100, 540, 'BILL'), at(100, 558, 'AMOUNT'));
  [['Energy Charges', energy], ['Fixed Charges', v.fixed], ['Fuel Surcharge', v.fuel], ['Demand surcharge', 0], ['Power factor', 0],
    ['Unathourized', 0], ['CT/PT', 0], ['Transformer', 0], ['Others if any', 0], ['TOD Surcharge', 0], ['Voltage Rebate', 0],
    ['TOD Rebate/Prompt', 0], ['Total Nigam Dues', nigam], ['Electricity Duty', duty], ['Water Conservation', 0], ['Urban Cess', cess],
    ['Other Debit/Credit', 0], ['Amount Adjusted', 0], ['Total Amount (S.No', total], ['Outstanding Amount', v.arrears],
    ['Amount of Solar Power', credit], ['Nishulk', scheme], ['Kisan Mitra', 0], ['Net Payable Amount', net],
    ['LPS/DPS', 10], ['Total Payable After', net + 10]
  ].forEach(([l, n], k) => I.push(...words(112 + k * 13, 305, l), mid(112 + k * 13, 561, n)));
  if (v.reg) I.push(...words(500, 305, 'Mehngai Rahat Reg. No.'), at(500, 450, 'MRC/2023/000000'));
  if (v.hist) {
    v.hist.forEach((h, k) => h.forEach((s, r) => I.push(mid(520 + r * 15, 100 + k * 40, s))));
    I.push(...words(535, 10, 'Total Solar'), ...words(550, 10, 'Total Import'), ...words(565, 10, 'Total Export'));
  }
  return I;
}
const code = f => { try { f(); } catch (e) { return e.code || String(e); } return null; };

test('reads a net-importing bill and rebuilds it to the paisa', () => {
  const b = detectAndParse(bill()), a = analyse(b);
  assert.deepStrictEqual([b.engine, b.month, b.days, b.imp, b.exp, b.gen, b.totalUnits], ['rj', 'May 2026', 31, 500, 200, 400, 300]);
  assert.strictEqual(a.delta, 0);
  assert.strictEqual(a.consumption, 700);
  assert.strictEqual(b.charges.urbanCess, 75, 'cess is on gross import, not net units');
  assert.ok(!Object.values(b.closures).includes(false));
});

test('a cycle that is not one month is averaged, priced, then scaled back', () => {
  /* widening the slabs instead would give 4,330.95 */
  assert.strictEqual(energyOfRJ(677, 3, RJ_SCHEDULES[0]), 4331.02);
  assert.strictEqual(energyOfRJ(0, 1, NEW), 0);
});

test('the rate table is the one that reproduces the bill, and unknown when it cannot be told', () => {
  const b = (units, energyPrinted) => ({ totalUnits: units, bp: 1, charges: { energyPrinted, urbanCess: 1 } });
  assert.strictEqual(scheduleOfRJ(b(300, energyOfRJ(300, 1, RJ_SCHEDULES[0]))).id, 'rj-2024');
  assert.strictEqual(scheduleOfRJ(b(300, energyOfRJ(300, 1, NEW))).id, 'rj-2025');
  assert.strictEqual(scheduleOfRJ(b(40, 190)), null, 'both tables give 190 for 40 units');
  assert.strictEqual(scheduleOfRJ(b(300, 1)), null);
  assert.strictEqual(marginalRateRJ(40, b(40, 190)), null, 'no rate is quoted off an unknown table');
  assert.strictEqual(marginalRateRJ(300, b(300, energyOfRJ(300, 1, NEW))), 7.55);
});

test('the free-electricity scheme steps at 100 and 200 units a month', () => {
  const waived = u => schemeOfRJ(u, 1, energyOfRJ(u, 1, NEW), 5000, NEW);
  assert.strictEqual(waived(100), 5000);
  assert.strictEqual(waived(101), 5000 - 6);
  assert.strictEqual(waived(200), rjR2(5000 - energyOfRJ(200, 1, NEW) + 537.5));
  assert.strictEqual(waived(201), 537.5);
  /* it is the monthly average that counts, not the bill's total */
  assert.strictEqual(schemeOfRJ(300, 3, energyOfRJ(300, 3, NEW), 5000, NEW), 5000);
});

test('surplus export is paid in money, and a credit bill is not shown as dues', () => {
  const b = parseJVVNL(bill({ imp: 200, exp: 500 })), a = analyse(b);
  assert.strictEqual(b.surplus, 300);
  assert.strictEqual(b.payable, -813);
  assert.strictEqual(a.dx[0].id, 'RJ_ACCOUNT_CREDIT');
  assert.strictEqual(b.closures.surplusRate, 2.71);
  assert.strictEqual(b.terms.afterDue, null, 'no late fee on money owed to the customer');
  assert.strictEqual(a.delta, 0);
});

test('the surplus rate is read from the bill, so a revision does not break it', () => {
  const b = parseJVVNL(bill({ imp: 200, exp: 500, rate: 3.26 }));
  assert.strictEqual(b.closures.surplusRate, 3.26);
  assert.strictEqual(analyse(b).delta, 0);
});

test('the write-up says surplus is bought, never that export is not paid for', () => {
  const text = lang => JSON.stringify(writeup(analyse(parseJVVNL(bill({ imp: 200, exp: 500 }))), lang));
  assert.match(text('en'), /bought the remaining 300 units/);
  assert.doesNotMatch(text('en'), /does not bill your solar export separately/);
  assert.doesNotMatch(text('hi'), /अलग भुगतान नहीं करती/);
  assert.doesNotMatch(text('mr'), /वेगळे पैसे देत नाही/);
});

test('no registration number means no scheme benefit, and the diagnosis says so', () => {
  const b = parseJVVNL(bill({ reg: false }));
  assert.strictEqual(b.schemeRegistered, false);
  assert.ok(analyse(b).dx.some(d => d.id === 'RJ_SCHEME_NOT_REGISTERED'));
  assert.ok(!JSON.stringify(parseJVVNL(bill())).includes('MRC/'), 'the number itself is never kept');
});

test('refuses what it has not been proved on', () => {
  assert.strictEqual(code(() => detectAndParse(bill({ company: 'AJMER' }))), 'RJ_SISTER_DISCOM');
  assert.strictEqual(code(() => detectAndParse(bill({ company: 'JODHPUR' }))), 'RJ_SISTER_DISCOM');
  assert.strictEqual(code(() => parseJVVNL(bill({ category: 'NDS' }))), 'RJ_NOT_DOMESTIC');
  assert.strictEqual(code(() => parseJVVNL(bill({ solar: false }))), 'RJ_NOT_SOLAR');
  assert.strictEqual(code(() => parseJVVNL(bill({ netOff: 5 }))), 'RJ_NO_CLOSURE');
  assert.strictEqual(code(() => parseJVVNL(bill().filter(i => i.s !== 'Fuel'))), 'RJ_NO_CHARGES', 'a missing line is unread, not zero');
  assert.strictEqual(detectRajasthan('MAHARASHTRA STATE ELECTRICITY'), null);
});

test("an unlisted engine throws instead of being priced at another state's rates", () => {
  assert.strictEqual(engineOf({}), ENGINES.msedcl);
  assert.throws(() => engineOf({ engine: 'gujarat' }), /No billing engine/);
});

test('last month shows only what the bill printed', () => {
  const mp = engineOf({ engine: 'mp' }).prevRow({ i: 300, e: 0, g: 0 });
  assert.deepStrictEqual(mp, { g: null, i: 300, e: null, billed: null, charge: null });
  const rj = engineOf({ engine: 'rj' });
  assert.strictEqual(rj.prevRow({ i: 0, e: 0, g: 0 }).i, null);
  assert.strictEqual(rj.prevRow({ i: 100, e: 300, g: 400 }).billed, 0);
});

const month = (ym, g) => [ym, g, 200, 150];
test('"in line with your own recent months" is said only when generation was', () => {
  const growth = g => analyse(parseJVVNL(bill({ hist: ['202605', '202604', '202603', '202602'].map(m => month(m, g)) })))
    .dx.find(d => d.id === 'CONSUMPTION_GROWTH');
  assert.match(growth(400).en, /in line with your own recent months/);
  const off = growth(250);
  assert.doesNotMatch(off.en, /in line with/);
  assert.doesNotMatch(off.hi, /पिछले महीनों जैसी/);
  assert.doesNotMatch(off.mr, /मागील महिन्यांप्रमाणे/);
});

test('history is shifted with the cycle name, and two-monthly billing is not a missed reading', () => {
  const b = parseJVVNL(bill({ hist: [month('202605', 400), ['202604', 0, 0, 0], month('202603', 400)] }));
  assert.deepStrictEqual(b.hist.map(h => h.m), ['2026-04', '2026-03', '2026-02']);
  assert.deepStrictEqual(b.unbilledMonths, ['2026-03']);
  assert.ok(!analyse(b).dx.some(d => d.id === 'MISSING_READ'));
});
