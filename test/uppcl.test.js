const test = require('node:test');
const assert = require('node:assert/strict');
const { parseUP, detectUP } = require('../src/parsers/uppcl.js');
const { detectAndParse } = require('../src/parsers/index.js');
const { analyse } = require('../src/engine/analyse.js');
const { engineOf } = require('../src/engine/engines.js');
const { writeup } = require('../src/engine/writeup.js');
const { remarkContext } = require('../src/engine/remark.js');
const { upChargeRows, upGlossary, upQuestions } = require('../src/copy/up.js');
const { energyOfUP, upWholeUnits, marginalRateUP, upR2, upSum } = require('../src/engine/tariff-up.js');

/* ============================================================
   Synthetic KESCO bills. Every figure, name and number is invented;
   real bills are gitignored customer PII. Positions mirror the real
   page, because the parser is positional.
   ============================================================ */
const W = 3.4;
const at = (p, y, x, s) => ({ s: String(s), x, x1: x + String(s).length * W, y, p, h: 842 });
const words = (p, y, x, str) => { let cx = x; return str.split(' ').map(w => { const i = at(p, y, cx, w); cx = i.x1 + 2; return i; }); };
const right = (p, y, end, n) => at(p, y, end - String(n).length * W, n);
const f2 = v => v.toFixed(2);

function bill(o = {}) {
  const v = { company: 'Kanpur Electricity Supply Company', div: '501999', category: 'LMV1 KE Residential', type: 'SMART POSTPAID', basis: 'Metered Unit',
    from: '01-MAY-2026', to: '31-MAY-2026', fromD: '01-05-2026', toD: '31-05-2026', month: 'MAY-2026', imp: 700, exp: 200, kw: 5, peak: 3, pct: 10,
    other: {}, lpsc: 0, subsidy: 0, arrear: 0, prevLpsc: 0, rebate: 25.5, opening: 0, closing: 0, old: false, solar: true, meters: 1, offPayable: 0, noDemand: false,
    slabUnits: null, slabNet: null, hist: [['APR-2026', 2.5, 400], ['MAR-2026', 2.4, 390]], paid: ['10-APR-2026', 1234], ...o };
  const net = Math.max(0, v.imp - v.exp - v.opening), units = upWholeUnits(net, v.fromD, v.toD).reduce((s, u) => s + u, 0);
  const energy = v.energy != null ? v.energy : energyOfUP(units, v.fromD, v.toD), billed = Math.max(v.peak, 0.75 * v.kw);
  const fixed = upR2(billed * 110), penalty = upR2(Math.max(0, v.peak - v.kw) * 110), base = energy + fixed + penalty;
  const fuel = upR2(base * v.pct / 100), duty = upR2((base + fuel) * 0.05);
  const T3 = { credit: 0, debit: 0, depositInterest: 0, deposit: 0, dueRebate: 0, ...v.other };
  const other = upSum([-T3.credit, T3.debit, -T3.depositInterest, T3.deposit, -T3.dueRebate]);
  const current = upSum([energy, fixed, penalty, fuel, duty, other, v.lpsc, -v.subsidy]);
  const payable = Math.round(current + v.arrear + v.prevLpsc) + v.offPayable;
  const I = [...words(1, 41, 166, v.company), at(1, 101, 124, '1234-567-890'), at(1, 101, 516, '(DIV' + v.div + ')'), at(1, 104, 51, 'Account'), at(1, 104, 81, 'No.'),
    at(1, 114, 122, 'T*S*'), at(1, 114, 154, 'P*R*O*'), at(1, 117, 33, '/'), at(1, 117, 37, 'Name'),
    ...words(1, 127, 352, 'Sanction Load'), at(1, 129, 446, v.kw), at(1, 129, 456, 'kW'),
    ...words(1, 140, 352, 'Billed Demand'), ...(v.noDemand ? [] : [at(1, 143, 446, f2(billed)), at(1, 143, 466, 'KW')]),
    at(1, 156, 330, '/'), at(1, 156, 334, 'Category'), ...words(1, 158, 446, v.category),
    ...words(1, 199, 355, 'Connection Type'), ...words(1, 199, 446, v.type),
    ...words(1, 259, 257, 'Bill Duration'), at(1, 259, 324, ':'), at(1, 259, 328, v.from), at(1, 259, 375, 'To'), at(1, 259, 389, v.to),
    ...words(1, 292, 65, 'Bill N o'), at(1, 292, 134, '111-222-333-444'), ...words(1, 292, 284, 'Net Billed Unit'), at(1, 292, 391, f2(v.units != null ? v.units : units)), at(1, 292, 421, 'KWH'),
    ...words(1, 321, 60, 'Bill Month'), at(1, 321, 132, v.month), at(1, 59, 420, '/'), ...words(1, 59, 426, 'Due Date'), at(1, 59, 496, '20-JUN-2026'),
    ...words(1, 350, 59, 'Bill Date'), at(1, 350, 132, '05-JUN-2026'), ...words(1, 350, 273, 'Bill Basis'), ...words(1, 350, 390, v.basis),
    ...words(1, 486, 73, 'Due Date Rebate'), at(1, 498, 451, '99.00'), at(1, 510, 92, f2(v.rebate)), at(1, 510, 279, f2(payable - v.rebate)),
    ...words(1, 771, 400, 'www.uppcl.org')];
  const head = (p, y, x, n, t) => v.old ? [] : words(p, y, x, 'Table ' + n + ' : ' + t);
  const L = (y, label, n) => [...words(2, y + 2, 57, label), right(2, y, 298, n)], R = (y, label, n) => [...words(2, y + 2, 368, label), right(2, y, 580, n)];
  I.push(...head(2, 18, 235, 1, 'Bill Details'),
    ...L(49, '/ Energy Charges', f2(energy)), ...L(67, '/ Demand Charges', f2(fixed)), ...L(86, '/ Minimum Charges', '0.00'), ...L(105, '/ Electricity Duty', f2(duty)),
    ...L(123, '/ Excess Demand Penalty', f2(penalty)), ...L(142, '/Low PF Surcharge', '0.00'), ...L(160, '/ FPPA Surcharge', f2(fuel)), ...L(179, '/ Other Charges (As per Table 3)', f2(other)),
    ...R(49, '/ Current LPSC', f2(v.lpsc)), ...R(67, '/ Current Bill Amount', f2(current)), ...R(86, '/ Subsidy by Govt. (-)', f2(v.subsidy)), ...R(105, '/ Subsidized Bill', '0.00'),
    ...R(123, '/ Arrear Amount', f2(v.arrear)), ...R(142, '/ Previous LPSC', f2(v.prevLpsc)), ...R(160, '/ Payable Amount', payable),
    ...head(2, 215, 233, 2, 'Calculation Details'));
  (v.slabNet || [[units, 5.5, energy]]).forEach(([u, r, n], k) => I.push(at(2, 258 + k * 26, 257, 'Rate'), at(2, 258 + k * 26, 352, f2(r + 1.35)), at(2, 258 + k * 26, 416, '1.35'), at(2, 258 + k * 26, 486, '0.00'),
    at(2, 264 + k * 26, 140, 'Above'), at(2, 264 + k * 26, 163, '300'), at(2, 264 + k * 26, 214, f2(u)), at(2, 271 + k * 26, 257, 'Amount'), at(2, 271 + k * 26, 560, f2(n))));
  I.push(...words(2, 652, 82, 'FPPA Surcharge rate for month of MAY-2026 is'), at(2, 652, 260, v.pct), at(2, 652, 285, '%'),
    ...head(2, 724, 190, 3, 'Details of Other Charges'));
  [['Green Energy Charges', 0, '/Dishonor Cheque Charge', 0], ['/Credit (-)', T3.credit, '/Interest on Security (-)', T3.depositInterest], ['/Debit', T3.debit, '/Due Security', T3.deposit],
    ['/Rebate (-)', 0, '/TDS Amount (-)', 0], ['Meter Charges', 0, '/ Due Date rebate adjustment (-)', T3.dueRebate]
  ].forEach(([a, x, b, y], k) => I.push(...words(2, 749 + k * 12, 33, a), right(2, 748 + k * 12, 290, f2(x)), ...words(2, 749 + k * 12, 340, b), right(2, 748 + k * 12, 578, f2(y))));
  I.push(...head(4, 66, 193, 5, 'Last Payment Details'), at(4, 88, 65, v.paid[0]), at(4, 88, 218, f2(v.paid[1])),
    ...head(4, 103, 171, 6, 'Last Six Consumption'));
  v.hist.forEach(([m, kw, i], k) => I.push(at(4, 125 + k * 9, 67, k + 1), at(4, 125 + k * 9, 159, m), at(4, 125 + k * 9, 323, f2(kw)), at(4, 125 + k * 9, 496, f2(i))));
  if (!v.old) I.push(at(4, 389, 242, 'Table'), at(4, 389, 269, '7:'), ...words(4, 389, 282, 'Meter Reading'));
  I.push(at(4, 436, 19, 'M1'), at(4, 436, 95, 'KW'), at(4, 436, 446, 1), at(4, 436, 490, f2(v.peak)));
  for (let m = 0; m < v.meters; m++) {
    const i = v.imp / v.meters, e = v.exp / v.meters, y = 454 + m * 30;
    I.push(at(4, y, 93, 'KWH'), at(4, y, 227, '1000.00'), at(4, y, 364, f2(1000 + i)), at(4, y, 405, f2(i)), at(4, y, 446, 1), at(4, y, 473, f2(i)));
    if (v.solar) I.push(at(4, y + 18, 90, 'KWHE'), at(4, y + 18, 227, '500.00'), at(4, y + 18, 364, f2(500 + e)), at(4, y + 18, 405, f2(e)), at(4, y + 18, 446, 1), at(4, y + 18, 473, f2(e)));
  }
  I.push(at(4, 540, 305, f2(v.opening)), at(4, 540, 539, f2(v.closing)), ...words(4, 545, 158, 'Opening Surplus Solar Units'), ...words(4, 545, 382, 'Closing Surplus Solar Units'));
  return I;
}
const code = o => { try { parseUP(bill(o)); return null; } catch (e) { return e.code || e; } };
const read = (o, gen) => { const b = parseUP(bill(o)); if (gen != null) b.genManual = gen; return analyse(b); };
const ids = a => a.dx.map(d => d.id);
const dx = (a, id) => a.dx.find(d => d.id === id);

/* ---------- rates, worked out by hand ---------- */
test('a 30-day month is priced on 150 / 150 / rest', () => {
  assert.equal(energyOfUP(150, '01-05-2026', '31-05-2026'), 825);
  assert.equal(energyOfUP(300, '01-05-2026', '31-05-2026'), 1725);
  assert.equal(energyOfUP(500, '01-05-2026', '31-05-2026'), 3025);
});
test('a 15-day bill has half-width slabs', () => {
  assert.equal(energyOfUP(400, '24-07-2026', '08-08-2026'), 2487.5);
});
test('a cycle across 11 July 2026 is split into 10 and 21 days, each rounded to whole units', () => {
  assert.deepEqual(upWholeUnits(811.36, '01-07-2026', '01-08-2026'), [262, 550]);
  assert.equal(energyOfUP(812, '01-07-2026', '01-08-2026'), 5045.5);
});
test('a 31-day month moves the steps to 155 and 310', () => {
  assert.equal(energyOfUP(500, '01-05-2026', '01-06-2026'), 3017.5);
});

/* ---------- reading ---------- */
test('reads a normal bill and rebuilds it to the paisa', () => {
  const a = read(), b = a.bill;
  assert.equal(a.delta, 0); assert.equal(a.confidence, 'HIGH');
  assert.deepEqual([b.imp, b.exp, b.totalUnits, b.kw, b.billedKw, b.peakKw, b.days], [700, 200, 500, 5, 3.75, 3, 30]);
  assert.equal(b.charges.energy, 3025); assert.equal(b.charges.fixed, 412.5); assert.equal(b.charges.fuel, 343.75); assert.equal(b.charges.duty, 189.06);
  assert.equal(b.payable, 3970); assert.equal(b.terms.promptAmount, 3944.5); assert.equal(b.terms.promptDate, '20-06-2026');
  assert.equal(b.gen, null); assert.deepEqual(b.payments, [{ amount: 1234, date: '10-04-2026' }]);
  for (const [k, v] of Object.entries(b.closures)) assert.equal(v, true, k);
});
test('a closing reading on the 1st names the month before it, and history moves with it', () => {
  const b = read({ from: '01-MAY-2026', to: '01-JUN-2026', toD: '01-06-2026', month: 'JUN-2026', hist: [['MAY-2026', 2.5, 400]] }).bill;
  assert.equal(b.month, 'May 2026'); assert.equal(b.terms.periodTo, '31-05-2026'); assert.equal(b.hist[0].m, '2026-04');
});
test('a catch-up bill keeps its own month, and history still moves back one month', () => {
  const b = read({ from: '14-MAY-2026', to: '02-DEC-2026', fromD: '14-05-2026', toD: '02-12-2026', month: 'DEC-2026', hist: [['FEB-2026', 3.06, 298]] }).bill;
  assert.equal(b.days, 202); assert.equal(b.month, 'Dec 2026'); assert.equal(b.hist[0].m, '2026-01');
});
test('past export and generation are unread, not zero', () => {
  const a = read(), h = a.bill.hist[0];
  assert.equal(h.e, null); assert.equal(h.g, null); assert.deepEqual(a.zeroMonths, []);
  const p = engineOf(a.bill).prevRow(a.prev, a.bill);
  assert.deepEqual([p.g, p.e, p.billed, p.charge], [null, null, null, null]);
});
test('a meter replaced mid-cycle adds both sets of rows', () => {
  const b = read({ meters: 2 }).bill;
  assert.equal(b.imp, 700); assert.equal(b.exp, 200); assert.equal(b.impPrev, null);
});
test('the words "As per Table 3" inside Table 1 do not end Table 1', () => {
  assert.equal(read({ other: { deposit: 600 } }).bill.charges.other, 600);
});
test('a masked customer name is not shown', () => assert.equal(read().bill.name, 'Your bill'));

/* ---------- refusing ---------- */
test('each kind of bill we cannot read gets its own code', () => {
  assert.equal(code(), null);
  assert.equal(code({ company: 'Paschimanchal Vidyut Vitran Nigam Ltd', div: '401999' }), 'UP_SISTER_DISCOM');
  assert.equal(code({ old: true }), 'UP_OLD_LAYOUT');
  assert.equal(code({ category: 'LMV2 Non Domestic' }), 'UP_NOT_DOMESTIC');
  assert.equal(code({ type: 'SMART PREPAID' }), 'UP_PREPAID');
  assert.equal(code({ basis: 'IDF' }), 'UP_NOT_METERED');
  /* a real Lucknow provisional bill leaves Billed Demand blank: say provisional, not unreadable */
  assert.equal(code({ basis: 'Provisional', noDemand: true }), 'UP_NOT_METERED');
  assert.equal(code({ noDemand: true }), 'UP_NO_HEADER');
  assert.equal(code({ solar: false }), 'UP_NOT_SOLAR');
  assert.equal(code({ from: 'X' }), 'UP_NO_HEADER');
});
test('a bill whose own figures disagree is refused', () => {
  assert.equal(code({ offPayable: 5 }), 'UP_NO_CLOSURE');
  assert.equal(code({ units: 520 }), 'UP_NO_CLOSURE');
  assert.equal(code({ energy: 3100, slabNet: [[500, 5.5, 2750]] }), 'UP_NO_CLOSURE');
});
test('KESCO is recognised by its division code when its name is a picture', () => {
  assert.equal(detectUP('UPPCL (DIV501031)'), 'KESCO'); assert.equal(detectUP('UPPCL (DIV302001)'), 'MVVNL'); assert.equal(detectUP('UPPCL (DIV372001)'), 'MVVNL'); assert.equal(detectUP('UPPCL (DIV401001)'), 'OTHER'); assert.equal(detectUP('MSEDCL'), null);
  assert.equal(read({ company: 'x' }).bill.discom, 'KESCO');
});
test('the registry sends an Uttar Pradesh bill here and keeps its own error', () => {
  assert.equal(detectAndParse(bill()).engine, 'up');
  assert.throws(() => detectAndParse(bill({ company: 'Paschimanchal Vidyut Vitran Nigam Ltd', div: '401999' })), e => e.code === 'UP_SISTER_DISCOM');
});

/* ---------- rates we do not know ---------- */
test('with rates that are not ours, the charge is kept and per-unit claims are withheld', () => {
  const a = read({ energy: 3100, slabNet: [[500, 6.2, 3100]] }, 400), E = engineOf(a.bill);
  assert.equal(a.delta, 0); assert.equal(E.ladderAllowed(a.bill), false); assert.equal(E.withoutSolar(a.bill, 900), null);
});
test('one more unit costs the slab rate, fuel adjustment and duty', () => {
  const b = read().bill;
  assert.equal(marginalRateUP(10, b), 6.35); assert.equal(marginalRateUP(301, b), 7.51);
});

/* ---------- explaining ---------- */
test('charge rows add up to the cycle charge and name every Table 3 item', () => {
  const a = read({ peak: 6.5, other: { deposit: 600, depositInterest: 130.78, dueRebate: 75.65 }, lpsc: 12.3, subsidy: 20 }), rows = upChargeRows(a);
  assert.equal(upSum(rows.map(r => r[3])), a.recon.total); assert.equal(a.delta, 0);
  const names = rows.map(r => r[0]);
  ['Security deposit due', 'Interest on your security deposit', 'Excess demand penalty', 'Late payment surcharge', 'Government subsidy'].forEach(n => assert.ok(names.includes(n), n));
  rows.forEach(r => [0, 1, 2, 4, 5, 6].forEach(i => assert.ok(r[i] && !/undefined|NaN|null/.test(r[i]), r.join('|'))));
});
test('going over the sanctioned load is explained, with how often it happened', () => {
  const t = dx(read({ peak: 6.5, hist: [['APR-2026', 5.2, 400], ['MAR-2026', 2.4, 390], ['FEB-2026', 6, 380]] }), 'UP_DEMAND_PENALTY');
  assert.match(t.en_t, /165\.00/); assert.match(t.en, /<b>2<\/b> of the <b>3<\/b>/);
  assert.ok(!ids(read()).includes('UP_DEMAND_PENALTY'));
});
test('arrears that are only last bill’s rebate are not called unpaid dues', () => {
  const wash = ids(read({ arrear: 76.12, other: { dueRebate: 75.65 } }));
  assert.ok(wash.includes('UP_REBATE_ADJUSTED') && !wash.includes('ARREARS_DUE'));
  assert.ok(ids(read({ arrear: 760, other: { dueRebate: 75.65 } })).includes('ARREARS_DUE'));
});
test('an export register that did not move is raised first', () => {
  const a = read({ exp: 0 }); assert.equal(a.dx[0].id, 'UP_EXPORT_NOT_READ'); assert.equal(a.delta, 0);
});
test('a month with more export than import has no energy charge and shows the surplus', () => {
  const a = read({ imp: 200, exp: 320, closing: 120, slabNet: [] });
  assert.equal(a.totalUnits, 0); assert.equal(a.delta, 0); assert.equal(a.confidence, 'HIGH');
  assert.match(dx(a, 'UP_NO_NET_UNITS').en, /120<\/b> surplus/);
});
test('a bill in credit says nothing is payable', () => {
  const a = read({ arrear: -5000 }); assert.equal(a.dx[0].id, 'UP_ACCOUNT_CREDIT'); assert.ok(!ids(a).includes('ARREARS_CREDIT'));
});
test('a short bill says the demand charge was not reduced', () => {
  const a = read({ to: '16-MAY-2026', toD: '16-05-2026' }); assert.match(dx(a, 'UP_SHORT_PERIOD').en, /412\.50/);
});
test('a slab table that contradicts the energy charge is pointed out, not used', () => {
  const a = read({ slabNet: [[500, 7.35, 3675]] });
  assert.equal(a.recon.energy, 3025); assert.match(dx(a, 'UP_SLAB_TABLE').en, /3,675\.00/); assert.ok(a.prov.verify.some(v => /Table 2/.test(v.en)));
});
test('import growth is reported even when generation is typed in', () => {
  const a = read({}, 500); assert.ok(a.genPlausible && ids(a).includes('IMPORT_GROWTH'));
});
test('gross import in the history is never priced as last month’s net units', () => {
  assert.ok(!ids(read({ slabNet: [], other: { credit: 1500 } })).includes('SLAB_ESCALATION'));
});
test('typed generation is not listed as printed on the bill', () => {
  assert.ok(!read({}, 500).prov.bill.some(r => /solar generated/.test(r.en)));
});
test('generation below export is rejected', () => assert.equal(read({}, 150).gen.rejected, 'below-export'));
test('decimal units do not leave float noise', () => {
  const a = read({ imp: 1296.49, exp: 485.13, kw: 12 }, 1200); assert.equal(a.consumption, 2011.36); assert.equal(a.selfUse, 714.87);
});

test('the email gives both amounts around the one due date, in every language', () => {
  for (const l of ['en', 'hi', 'mr']) {
    const t = writeup(read({ peak: 6.5 }, 500), l), lines = t.split('\n').filter(x => x.includes('20/06/2026'));
    assert.equal(lines.length, 2, l); assert.notEqual(lines[0], lines[1]); assert.match(lines[1], /after|के बाद|नंतर/);
    assert.ok(!/undefined|NaN|null|MSEDCL|JVVNL|1\.60|16%|१६%|₹10\b/.test(t), l + ': ' + t);
  }
  assert.match(writeup(read({ rebate: 0 }), 'en'), /Amount due by 20\/06\/2026/);
});
test('nothing said about a Kanpur bill mentions another DISCOM or leaves a hole', () => {
  for (const o of [{}, { exp: 0 }, { peak: 7, arrear: 900, other: { credit: 80 } }, { imp: 100, exp: 300 }, { arrear: -9000 }, { to: '13-MAY-2026', toD: '13-05-2026' }]) {
    const a = read(o);
    for (const d of a.dx) for (const k of ['en', 'hi', 'mr', 'en_t', 'hi_t', 'mr_t']) assert.ok(d[k] && !/undefined|NaN|null|MSEDCL|JVVNL|Infinity|\$\{|\{[DR]\}/.test(d[k]), d.id + ' ' + k);
    for (const r of [...a.prov.bill, ...a.prov.ours, ...a.prov.verify]) assert.ok(r.en && r.hi && r.mr && !/MSEDCL|JVVNL|undefined/.test(JSON.stringify(r)), r.en);
  }
  assert.deepEqual(['en', 'hi', 'mr'].map(l => upGlossary(read(), l).length), [9, 9, 9]);
});
test('a remark carries no customer identifiers', () => {
  const s = JSON.stringify(remarkContext(read()));
  assert.ok(!/1234567890|111222333444|"name"|"cno"|"billNo"/.test(s)); assert.match(s, /"engine":"up"/);
});

/* ---------- Lucknow ---------- */
const LKO = { company: 'Madhyanchal Vidyut Vitran Nigam Ltd.', div: '372999', category: 'LMV1 MV Residential' };
test('a Lucknow bill is read on the same engine and never called Kanpur', () => {
  assert.equal(detectAndParse(bill(LKO)).discomName, 'MVVNL');
  for (const o of [{}, { imp: 700.4, peak: 7, hist: [['APR-2026', 6, 400], ['MAR-2026', 6, 390]], other: { deposit: 600 } }, { exp: 0 }, { slabNet: [[500, 7.35, 3675]] }]) {
    const a = read({ ...LKO, ...o }, 500); assert.equal(a.bill.city, 'Lucknow'); assert.equal(a.delta, 0);
    const said = JSON.stringify([a.dx, a.prov, upQuestions(a), ...['en', 'hi', 'mr'].flatMap(l => [upGlossary(a, l), writeup(a, l)])]);
    assert.match(said, /MVVNL/); assert.doesNotMatch(said, /KESCO|Kanpur|\$\{|\{[DR]\}/);
  }
});
test('Madhyanchal outside Lucknow is still refused', () => assert.equal(code({ ...LKO, div: '312999' }), 'UP_SISTER_DISCOM'));
test('last bill’s rebate is not called unpaid bills even after months without a payment', () => {
  const d = ids(read({ arrear: 76.12, other: { dueRebate: 75.65 }, paid: ['10-DEC-2025', 1234] }));
  assert.ok(d.includes('UP_REBATE_ADJUSTED') && !d.includes('PAYMENTS_LAPSED'));
});
test('a cycle in credit with older arrears is put in words, not as a negative charge', () => {
  const a = read({ arrear: 8000, other: { credit: 6000 }, paid: ['10-DEC-2025', 1234] }), d = dx(a, 'ARREARS_DUE');
  assert.equal(a.delta, 0); assert.match(d.en, /comes to a credit/); assert.doesNotMatch(d.en, /₹-/);
});
test('a peak printed as 0.00 is unread, not zero', () => {
  const b = read({ peak: 0 }).bill; assert.equal(b.peakKw, null); assert.equal(b.closures.demand, null);
});
test('a bill of several months is not compared with single months', () => {
  assert.ok(!ids(read({ imp: 3000, from: '01-JAN-2026', fromD: '01-01-2026' })).includes('IMPORT_GROWTH'));
});
test('rates are not quoted when they did not reproduce the bill', () => {
  const a = read({ energy: 3100, slabNet: [[500, 6.2, 3100]] });
  assert.doesNotMatch(JSON.stringify([upQuestions(a), upGlossary(a, 'en'), upGlossary(a, 'hi'), upGlossary(a, 'mr')]), /5\.50/);
  assert.match(JSON.stringify(upQuestions(read())), /5\.50/);
});
test('generation is not split into home use when the export meter was not read', () => {
  const a = read({ exp: 0 }, 900);
  assert.ok(ids(a).includes('UP_EXPORT_NOT_READ')); assert.equal(a.gen.available, false); assert.equal(a.selfUse, undefined);
  assert.ok(read({}, 900).genPlausible);
});
test('a repeated load penalty says the load can be raised online, a one-off does not', () => {
  const hist = kw => [['APR-2026', kw, 400], ['MAR-2026', kw, 390]];
  const often = dx(read({ peak: 6.5, hist: hist(6) }), 'UP_DEMAND_PENALTY'), once = dx(read({ peak: 6.5, hist: hist(3) }), 'UP_DEMAND_PENALTY');
  for (const l of ['en', 'hi', 'mr']) { assert.match(often[l], /www\.uppcl\.org.*UPPCL Consumer App/); assert.doesNotMatch(once[l], /uppcl\.org/); }
});
