/*
 * Remark-payload tests. Agent remarks are stored so they can be acted on
 * later; what makes that safe is that they carry the bill's FIGURES and
 * nothing identifying the customer. The moment a name or consumer number
 * gets in, a feedback log becomes a store of customer data — so the
 * exclusion is pinned here rather than left to reviewer memory.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { analyse } = require('../src/engine/analyse.js');
const { remarkContext } = require('../src/engine/remark.js');

/* Obviously-synthetic stand-ins. The point of this file is that these
   never reach stored remarks, so using a real consumer number here would
   put one in the repo to prove we keep them out of the repo. */
const NAME = 'REAL CUSTOMER NAME';
const CNO = '999900001111';
const AGREEMENT = 'AGR-99887766';

function bill(overrides){
  return {
    id:'TEST', name:NAME, cno:CNO, agreement:AGREEMENT, city:'Nagpur',
    kw:5, month:'Aug 2026', bp:1.0, days:30,
    /* 200 units at bp 1.00 on FAC-A reconstructs to exactly 2315.36, and
       import − export-offset equals the billed units, so this is a bill
       that reconciles cleanly — the baseline a remark is compared against. */
    imp:200, exp:150, gen:300, exportOffset:0, bankOpening:0,
    billedUnits:200, adjusted:0, totalUnits:200,
    payable:2315, facVintage:'A', continuity:true, yoy:{p:0,c:200,label:'Aug'},
    charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:0, adj:0 },
    slabs:null, facTable:null, terms:{ dueDate:'01-09-2026', afterDue:1030, lateFee:30 },
    hist:[{m:'2026-07',i:100,e:450,g:750},{m:'2026-06',i:100,e:450,g:750}],
    ...overrides,
  };
}

test('carries nothing that identifies the customer', () => {
  const ctx = remarkContext(analyse(bill()));
  const json = JSON.stringify(ctx);
  for (const secret of [NAME, CNO, AGREEMENT]) {
    assert.ok(!json.includes(secret), `"${secret}" must never reach stored remarks — that is what turns a bug report into a customer-data store`);
  }
  assert.equal(ctx.name, undefined);
  assert.equal(ctx.cno, undefined);
  assert.equal(ctx.agreement, undefined);
});

test('a field added to the bill later cannot leak in by default', () => {
  const ctx = remarkContext(analyse(bill({ customerEmail:'someone@example.com', phone:'9999999999' })));
  const json = JSON.stringify(ctx);
  assert.ok(!json.includes('example.com') && !json.includes('9999999999'),
    'the payload is an allowlist — anything new on the bill object stays out until deliberately added');
});

test('carries what is actually needed to diagnose a bad result', () => {
  const ctx = remarkContext(analyse(bill()));
  for (const field of ['month','kw','days','bp','imp','exp','gen','totalUnits','payable','charges','hist','delta','confidence','headline','diagnoses']) {
    assert.ok(field in ctx, `"${field}" is needed to work out why the tool got something wrong`);
  }
  assert.equal(ctx.headline, analyse(bill()).dx[0].id);
  assert.ok(Array.isArray(ctx.diagnoses) && ctx.diagnoses.length);
});

test('keeps the reconciliation result, which is the first thing to check on a complaint', () => {
  const ctx = remarkContext(analyse(bill()));
  assert.equal(ctx.delta, 0);
  assert.equal(ctx.confidence, 'HIGH');
});

test('survives a bill with no charge page and no payment terms', () => {
  const ctx = remarkContext(analyse(bill({ charges:null, terms:{} })));
  assert.equal(ctx.charges, null);
  assert.equal(ctx.dueDate, null);
  assert.equal(ctx.lateFee, null);
  assert.ok(JSON.stringify(ctx).length > 0, 'a partial read is exactly when a remark matters most — it must still serialise');
});
