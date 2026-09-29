/*
 * Provenance tests. The distinction these protect is the point of the
 * feature: an agent must never tell a customer "your bill says X" about a
 * figure we derived, and must never present something unverifiable as
 * settled. A figure drifting between buckets is a correctness bug, not a
 * cosmetic one, so each rule is pinned here.
 *
 * Constructed bill objects only — no PDF, no PII.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { analyse } = require('../src/engine/analyse.js');

function bill(overrides){
  return {
    id:'TEST', name:'Test', cno:'000', city:'Test', kw:5, month:'Aug 2026', bp:1.0, days:30,
    imp:250, exp:150, gen:300, exportOffset:150, bankOpening:0,
    billedUnits:100, adjusted:0, totalUnits:100,
    payable:1000, facVintage:'A', continuity:true, agreement:'-', yoy:{p:0,c:100,label:'Aug'},
    charges:null, slabs:null, facTable:null, terms:{},
    hist:[{m:'2026-07',i:100,e:450,g:750},{m:'2026-06',i:100,e:450,g:750},{m:'2026-05',i:100,e:450,g:750}],
    ...overrides,
  };
}
const labels = list => list.map(x => x.en);
const has = (list, re) => list.some(x => re.test(x.en));

test('meter readings are attributed to the bill, never to us', () => {
  const p = analyse(bill()).prov;
  assert.ok(has(p.bill, /Import/), 'import is read off the bill');
  assert.ok(has(p.bill, /Export/), 'export is read off the bill');
  assert.ok(!has(p.ours, /Import|Export/), 'and must never appear as our calculation');
});

test('figures we derive are attributed to us, never to the bill', () => {
  const p = analyse(bill()).prov;
  assert.ok(has(p.ours, /Self-consumption/), 'self-consumption is generation minus export — our arithmetic');
  assert.ok(has(p.ours, /home used in total/), 'total household usage is derived, and is not a figure the bill states');
  assert.ok(!has(p.bill, /Self-consumption|home used in total/),
    'claiming the bill states these would let an agent attribute our arithmetic to MSEDCL');
});

test('every derived figure shows the arithmetic behind it', () => {
  const p = analyse(bill()).prov;
  for (const row of p.ours) {
    assert.ok(row.from && row.from.length, `"${row.en}" must show how it was worked out, so the customer can check it`);
  }
});

test('assumed tariff rates are flagged for verification, not presented as read', () => {
  const p = analyse(bill()).prov;   // slabs:null — the rate row was not readable
  assert.ok(!has(p.bill, /Energy rates/), 'rates we fell back to must not be shown as printed on the bill');
  assert.ok(has(p.verify, /standard MSEDCL residential rates were assumed/),
    'falling back to reference rates is an assumption and has to be declared as one');
});

test('tariff rates actually read off the bill are attributed to the bill', () => {
  const p = analyse(bill({ slabs:[[100,3.96],[200,10.80],[200,15.03],[500,17.53],[Infinity,17.53]] })).prov;
  assert.ok(has(p.bill, /Energy rates/), 'a rate row we genuinely read belongs in the bill bucket');
  assert.ok(!has(p.verify, /rates were assumed/), 'and must not also be declared an assumption');
});

test('a missing generation reading is declared rather than worked around', () => {
  const p = analyse(bill({ gen:null })).prov;
  assert.ok(has(p.verify, /does not carry a generation reading/));
  assert.ok(!has(p.ours, /home used in total/),
    'without generation the household total is unknowable — it must not be derived anyway');
});

test('an implausible generation reading is qualified where it is listed', () => {
  // 3000 units from a 5 kW plant in 30 days is not physically possible
  const a = analyse(bill({ gen:3000 }));
  assert.ok(has(a.prov.bill, /not usable/),
    'the figure is genuinely printed on the bill, but listing it unqualified contradicts the verification note');
  assert.ok(has(a.prov.verify, /not usable/));
});

test('a meter change and retro-adjusted units are both raised for MSEDCL', () => {
  const p = analyse(bill({ continuity:false, adjusted:2234 })).prov;
  assert.ok(has(p.verify, /meter is replaced/), 'a zero previous reading needs reconciling with the DISCOM');
  assert.ok(has(p.verify, /earlier periods/), 'units billed for earlier periods need their period confirmed');
});

test('a gap we cannot itemise is declared as unitemised, not as arrears', () => {
  const p = analyse(bill({
    charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:4307.10, adj:0 },
  })).prov;
  assert.ok(has(p.verify, /not what it is made up of/),
    'we can prove the size of the gap but not its composition — saying otherwise invents a story about the customer’s account');
});

test('a bill with nothing unresolved raises nothing for MSEDCL', () => {
  const p = analyse(bill({
    slabs:[[100,3.96],[200,10.80],[200,15.03],[500,17.53],[Infinity,17.53]],
    charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:0, adj:0 },
    totalUnits:200, billedUnits:200, exportOffset:0, payable:2315,
  })).prov;
  assert.equal(p.verify.length, 0, 'a clean bill must not manufacture doubts — that would erode the signal when there is a real one');
});
