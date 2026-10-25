/*
 * Payment-history tests. A bill can read as unexplainably high purely
 * because earlier bills went unpaid, which this cycle's own figures
 * cannot show. These pin both halves: that the gap is reported when the
 * bill's own dates support it, and — more importantly — that it is NOT
 * asserted when they don't.
 *
 * Constructed bill objects only — no PDF, no PII.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { analyse } = require('../src/engine/analyse.js');
const { writeup } = require('../src/engine/writeup.js');

/* 200 units at bp 1.00 on FAC-A reconstructs to exactly 2315.36. */
function bill(overrides){
  return {
    id:'TEST', name:'Test', cno:'000000000000', city:'Nagpur', kw:5, month:'Aug 2026', bp:1.0, days:30,
    imp:200, exp:150, gen:300, exportOffset:0, bankOpening:0,
    billedUnits:200, adjusted:0, totalUnits:200,
    payable:2315, facVintage:'A', continuity:true, agreement:'-', yoy:{p:0,c:200,label:'Aug'},
    charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:0, adj:0 },
    slabs:null, facTable:null,
    terms:{ billDate:'11-08-2026', dueDate:'01-09-2026' },
    payments:[],
    hist:[{m:'2026-07',i:200,e:400,g:700},{m:'2026-06',i:200,e:400,g:700},{m:'2026-05',i:200,e:400,g:700}],
    ...overrides,
  };
}
// arrears of +4307 on a 2315.36 cycle charge — comfortably material
const owing = { charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:4307.10, adj:0 }, payable:6622 };

test('reads the payment rows and measures the gap against the bill, not today', () => {
  const a = analyse(bill({ payments:[
    { date:'18-02-2025', amount:5160 }, { date:'15-12-2024', amount:6860 },
  ]}));
  assert.equal(a.pay.available, true);
  assert.equal(a.pay.count, 2);
  assert.equal(a.pay.last.date, '18-02-2025', 'the most recent payment, regardless of row order');
  // 18 Feb 2025 -> 11 Aug 2026 is ~18 months
  assert.ok(a.pay.monthsSince >= 17 && a.pay.monthsSince <= 18,
    `expected ~18 months, got ${a.pay.monthsSince} — measuring against today instead of the bill date would drift as the bill ages`);
});

test('the gap is stable over time, because it is measured from the bill date', () => {
  const b = bill({ payments:[{ date:'18-02-2025', amount:5160 }] });
  const first = analyse(b).pay.monthsSince;
  const second = analyse(b).pay.monthsSince;
  assert.equal(first, second);
  assert.ok(Number.isFinite(first), 'a bill opened next year must still explain itself the same way');
});

test('rows out of order still yield the true most recent payment', () => {
  const a = analyse(bill({ payments:[
    { date:'15-12-2024', amount:6860 }, { date:'18-02-2025', amount:5160 }, { date:'20-07-2024', amount:6270 },
  ]}));
  assert.equal(a.pay.last.date, '18-02-2025');
});

test('explains a material arrears by naming when payment actually stopped', () => {
  const a = analyse(bill({ ...owing, payments:[{ date:'18-02-2025', amount:5160 }] }));
  assert.equal(a.dx[0].id, 'PAYMENTS_LAPSED',
    'when money is owed and nothing has come in for months, that is the reason the bill is high');
  assert.match(a.dx[0].en, /18 Feb 2025/, 'the date is printed on the bill, so it can be stated outright');
  assert.match(a.dx[0].en, /₹5,160/);
});

test('does not claim a lapse when payments are current', () => {
  const a = analyse(bill({ ...owing, payments:[{ date:'05-08-2026', amount:2000 }] }));
  assert.ok(!a.dx.some(d => d.id === 'PAYMENTS_LAPSED'),
    'a payment made days before the bill cannot explain carried-forward arrears');
  assert.equal(a.dx[0].id, 'ARREARS_DUE', 'it falls back to the honest "we cannot prove the composition" wording');
});

test('does not claim a lapse when nothing is owed', () => {
  const a = analyse(bill({ payments:[{ date:'18-02-2025', amount:5160 }],
    charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:-900, adj:0 } }));
  assert.ok(!a.dx.some(d => d.id === 'PAYMENTS_LAPSED'),
    'an old last payment alongside a credit balance is not an unpaid-bills story — saying so would be wrong');
});

test('a bill with no payment rows says nothing about payments at all', () => {
  const a = analyse(bill({ ...owing, payments:[] }));
  assert.equal(a.pay.available, false);
  assert.ok(!a.dx.some(d => d.id === 'PAYMENTS_LAPSED'));
  assert.equal(a.dx[0].id, 'ARREARS_DUE');
  assert.ok(!/PAYMENTS RECORDED/.test(writeup(a,'en')), 'the writeup omits the section rather than printing an empty one');
});

test('an unparseable date is dropped rather than guessed at', () => {
  const a = analyse(bill({ payments:[{ date:'not-a-date', amount:500 }, { date:'18-02-2025', amount:5160 }] }));
  assert.equal(a.pay.count, 1, 'only rows with a real date count');
  assert.equal(a.pay.last.date, '18-02-2025');
});

test('the customer writeup carries the payment rows and the lapse explanation', () => {
  const t = analyse(bill({ ...owing, payments:[
    { date:'18-02-2025', amount:5160 }, { date:'15-12-2024', amount:6860 },
  ]}));
  const en = writeup(t,'en');
  assert.match(en, /PAYMENTS RECORDED ON THIS BILL/);
  assert.match(en, /18 Feb 2025: ₹5,160/, 'dates are spelled out — DD-MM-YYYY is ambiguous to many readers');
  assert.match(en, /common reason a bill looks higher than expected/);
  const hi = writeup(t,'hi');
  assert.match(hi, /इस बिल पर दर्ज भुगतान/);
  assert.ok(!/PAYMENTS RECORDED/.test(hi), 'the Hindi note must not carry English headings');
});

test('payment facts are attributed to the bill, the elapsed time to us', () => {
  const p = analyse(bill({ payments:[{ date:'18-02-2025', amount:5160 }] })).prov;
  assert.ok(p.bill.some(x => /Last payment recorded/.test(x.en)), 'the receipt row is printed on the bill');
  assert.ok(p.ours.some(x => /Time since last payment/.test(x.en)), 'the months elapsed is our subtraction, not a figure the bill states');
});
