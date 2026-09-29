/*
 * Closure-writeup tests. This text gets sent to real customers, so the
 * rules being protected are as much about what it must NOT say as what
 * it must: no markup leaking through, no figure the bill didn't support,
 * no blaming the customer, no asserting MSEDCL made an error, and never
 * quietly dropping the DISCOM complaint route.
 *
 * Constructed bill objects only — no PDF, no PII.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { analyse } = require('../src/engine/analyse.js');
const { writeup } = require('../src/engine/writeup.js');

function bill(overrides){
  return {
    id:'TEST', name:'Test', cno:'000000000000', city:'Test', kw:5, month:'Aug 2026', bp:1.0, days:30,
    imp:250, exp:150, gen:300, exportOffset:150, bankOpening:0,
    billedUnits:100, adjusted:0, totalUnits:100,
    payable:1000, facVintage:'A', continuity:true, agreement:'-', yoy:{p:0,c:100,label:'Aug'},
    charges:null, slabs:null, facTable:null, terms:{},
    hist:[{m:'2026-07',i:100,e:450,g:750},{m:'2026-06',i:100,e:450,g:750},{m:'2026-05',i:100,e:450,g:750}],
    ...overrides,
  };
}
const gen = (o,lang) => writeup(analyse(bill(o)), lang||'en');

const full = {
  charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:-71.24, adj:0 },
  totalUnits:200, billedUnits:200, exportOffset:0, payable:2244,
  terms:{ billDate:'11-08-2026', dueDate:'01-09-2026', afterDue:2274, lateFee:30,
          promptDate:'21-08-2026', promptAmount:2224, rebate:20 },
};

test('no HTML markup survives into text that gets pasted into WhatsApp', () => {
  const t = gen(full);
  assert.ok(!/<[a-z/][^>]*>/i.test(t), 'a stray <b> would arrive at the customer as literal angle brackets');
});

test('always carries the DISCOM responsibility statement and the complaint route', () => {
  for (const lang of ['en','hi']) {
    const t = gen(full, lang);
    assert.match(t, lang==='en' ? /handled by MSEDCL, not by SolarSquare/ : /MSEDCL करती है, SolarSquare नहीं/);
    assert.match(t, lang==='en' ? /formal complaint with MSEDCL/ : /औपचारिक शिकायत/);
  }
});

test('never blames the customer or asserts the DISCOM got it wrong', () => {
  const t = gen(full).toLowerCase();
  for (const phrase of ['your fault','you failed','you did not','msedcl is wrong','billing error','overcharged','mistake by']) {
    assert.ok(!t.includes(phrase), `"${phrase}" either blames the customer or asserts an error we have not established`);
  }
});

test('signs an adjustment so it cannot be read as the opposite', () => {
  const credit = gen(full);
  assert.match(credit, /Less: credit adjusted on your account: − ₹71\.24/,
    'an unsigned credit sitting between a charge and a total reads as though it were being added');
  const due = gen({ ...full, charges:{ ...full.charges, arrears:4307.10 }, payable:6622 });
  assert.match(due, /Add: other charges on your account: \+ ₹4,307\.10/);
});

test('describes a few rupees as rounding, not as money owed', () => {
  const t = gen({ ...full, charges:{ ...full.charges, arrears:3.78 }, payable:2319 });
  assert.match(t, /Rounding to the nearest ₹10/);
  assert.ok(!/other charges on your account/i.test(t),
    'calling ₹3.78 "other charges on your account" invents a story about the customer’s account');
});

test('states the net-metering adjustment in the customer’s own numbers', () => {
  const t = gen(full);
  assert.match(t, /sets those units off against what you drew from the grid/);
  assert.match(t, /you were billed for 200 units/);
});

test('separates household usage from billed units, which are different figures', () => {
  const t = gen(full);
  assert.match(t, /different figure from the units you were billed for/,
    'customers read the billed-units box as their consumption — the writeup has to head that off');
});

test('omits the charge breakdown rather than guessing when the charge page is missing', () => {
  const t = gen({ charges:null });
  assert.ok(!/HOW THE CHARGES ADD UP/.test(t), 'no charge page means no breakdown — not an estimated one');
  assert.match(t, /WHAT YOUR BILL RECORDS/, 'but what was readable is still explained');
});

test('omits payment terms rather than inventing a due date', () => {
  const t = gen({ terms:{} });
  assert.ok(!/WHEN TO PAY/.test(t));
  assert.ok(!/due by/.test(t), 'a due date we never read must not appear anywhere');
});

test('carries unresolved items through as things for MSEDCL to confirm', () => {
  const t = gen({ ...full, continuity:false, adjusted:900 });
  assert.match(t, /WHAT WE COULD NOT CONFIRM FROM THE BILL ALONE/);
  assert.match(t, /meter is replaced/);
});

test('says nothing about plant health when the bill carries no generation reading', () => {
  const t = gen({ ...full, gen:null });
  assert.ok(!/units your solar generated/i.test(t),
    'a generation figure the bill does not carry must not appear');
  assert.match(t, /does not carry a generation reading/);
});

test('each reason keeps its heading so different comparisons cannot look contradictory', () => {
  const t = gen({
    ...full, gen:700, imp:200, exp:400, totalUnits:200, billedUnits:200,
  });
  const why = t.split('WHY YOUR BILL IS THIS AMOUNT')[1];
  if (why && why.trim()) {
    const first = why.trim().split('\n')[0];
    assert.ok(/\. /.test(first), 'a reason must lead with its heading sentence, not open mid-explanation');
  }
});

test('reads end to end in Hindi, not half-translated', () => {
  const t = gen(full,'hi');
  assert.match(t, /प्रिय ग्राहक/);
  assert.match(t, /सादर/);
  assert.ok(!/Dear Customer|Warm regards|WHAT YOUR BILL RECORDS/.test(t),
    'an agent sending the Hindi note must not find English headings inside it');
});
