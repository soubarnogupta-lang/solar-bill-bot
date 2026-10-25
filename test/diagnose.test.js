/*
 * Diagnosis-rule tests using constructed bill objects directly (no PDF,
 * no PII) — these exercise the causal-attribution logic in diagnose.js
 * that the fixture harness doesn't reach on its own.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { analyse } = require('../src/engine/analyse.js');

/* kw=5, days=30 → yieldOf(g)=g/150. Baseline months: g=750 (yield 5.0),
   i=100, e=450 → consumption 400 each. Current cycle: same consumption
   (400) but generation collapses to 300 (yield 2.0, 60% below the
   750-unit baseline) and import rises to 250 to cover the shortfall. */
function baseBill(overrides){
  return {
    id:'TEST', name:'Test', cno:'000', city:'Test', kw:5, month:'Aug 2026', bp:1.0, days:30,
    imp:250, exp:150, gen:300, exportOffset:150, bankOpening:0,
    billedUnits:100, adjusted:0, totalUnits:100,
    payable:1000, facVintage:'A', continuity:true, agreement:'-', yoy:{p:0,c:100,label:'Aug'},
    charges:null,
    hist:[{m:'2026-07',i:100,e:450,g:750},{m:'2026-06',i:100,e:450,g:750},{m:'2026-05',i:100,e:450,g:750}],
    ...overrides,
  };
}

test('leads with generation shortfall, not "you used more", when usage is flat but generation dropped', () => {
  const a = analyse(baseBill());
  assert.equal(a.dx[0].id, 'GEN_DRIVES_IMPORT', 'stable usage + lower generation must attribute the import rise to generation, as the headline');
  assert.ok(!a.dx.some(d=>d.id==='CONSUMPTION_GROWTH'), 'must not also claim usage grew — it did not (400 both cycles)');
});

test('a severe generation shortfall still separately flags a plant check', () => {
  const a = analyse(baseBill());
  assert.ok(a.dx.some(d=>d.id==='GEN_BELOW_BASELINE'), 'GEN_DRIVES_IMPORT explains the bill; GEN_BELOW_BASELINE (a real health concern at 60% below baseline) should still appear alongside it');
});

test('does not attribute an import rise to generation when usage itself grew instead', () => {
  // same generation shortfall, but home usage also genuinely grew (600 vs 400 baseline)
  const a = analyse(baseBill({ imp:450, exp:150, totalUnits:300, billedUnits:300 }));
  assert.ok(!a.dx.some(d=>d.id==='GEN_DRIVES_IMPORT'), 'a real consumption increase must not be misattributed to generation');
  assert.equal(a.dx[0].id, 'CONSUMPTION_GROWTH');
});

test('suppresses growth-comparison rules for a bill still catching up on a missed reading', () => {
  const bill = baseBill({
    hist:[{m:'2026-07',i:0,e:0,g:0}, ...baseBill().hist],
  });
  const a = analyse(bill);
  const missingRead = a.dx.find(d=>d.id==='MISSING_READ');
  assert.ok(missingRead, 'a zero-read month must still be flagged');
  assert.match(missingRead.en, /simply wasn't visited/, 'the immediately-preceding zero month must use the "still catching up" phrasing, not the generic one');
  assert.ok(!a.dx.some(d=>d.id==='GEN_DRIVES_IMPORT'), 'import/generation comparisons are unreliable right after a missed reading and must not fire');
  assert.ok(!a.dx.some(d=>d.id==='CONSUMPTION_GROWTH'), 'same for the consumption-growth comparison');
});

/*
 * Regression test for a real bill: solar generation and export read
 * exactly flat (current == previous reading) for a whole cycle while
 * import moved normally — a genuine zero-production month is implausible
 * for an operational plant, so this is almost always the site visit
 * reading the import meter but skipping the solar sub-meter. A real
 * SolarSquare support response to this exact pattern (blank generation
 * column, recurring over several cycles) recommended raising it with
 * MSEDCL — GEN_NOT_RECORDED models that response.
 */
test('flags a likely meter-reading problem when generation reads exactly 0 but import moved normally', () => {
  const a = analyse(baseBill({
    gen: 0, exp: 0,
    hist: [{m:'2026-07',i:120,e:60,g:0}, {m:'2026-06',i:100,e:450,g:750}, {m:'2026-05',i:100,e:450,g:750}],
  }));
  assert.equal(a.dx[0].id, 'GEN_NOT_RECORDED', 'a flat/zero generation reading with normal import must headline as a likely meter-reading issue, ahead of routine notes like a small arrears carryover');
  assert.match(a.dx[0].en, /Jul 26/, 'must name the recent month that shows the same pattern, matching how the real support response referenced it recurring');
});

test('does not flag a meter-reading problem when generation is simply unavailable, not misread', () => {
  const a = analyse(baseBill({ gen: null, exp: 0 }));
  assert.ok(!a.dx.some(d=>d.id==='GEN_NOT_RECORDED'), 'no generation column at all (bill genuinely does not report it) is a different, already-handled case — not a reading error to raise with MSEDCL');
});

/* gen=700 keeps yield (4.67) close enough to the 5.0 baseline that
   GEN_DRIVES_IMPORT doesn't preempt CONSUMPTION_GROWTH; imp/exp are
   chosen so consumption (700+200-400=500) is a genuine 25% jump over
   the 400-unit baseline. totalUnits=200 reconciles exactly (fixed 140,
   energy 1476, wheeling 320, fuel 60, duty 319.36, total 2315.36 —
   hand-verified via reconstruct()) so this doesn't also trip RECON_FAIL. */
function growthBillWithArrears(arrears){
  return baseBill({
    gen:700, imp:200, exp:400, exportOffset:0, bankOpening:0,
    billedUnits:200, adjusted:0, totalUnits:200,
    charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears, adj:0 },
  });
}

test('does not let a small credit outrank a real cost-driver explanation (the reported ₹8-credit case)', () => {
  const a = analyse(growthBillWithArrears(-8));
  assert.equal(a.dx[0].id, 'CONSUMPTION_GROWTH', 'a tiny credit must not headline over the actual reason the bill is what it is');
  assert.ok(a.dx.some(d=>d.id==='ARREARS_CREDIT'), 'the credit must still be shown, just not as the headline');
});

test('a genuinely large credit still headlines', () => {
  const a = analyse(growthBillWithArrears(-2000));
  assert.equal(a.dx[0].id, 'ARREARS_CREDIT', 'a credit large enough to be the dominant story should still headline');
});

/*
 * Reported from the MH pilot: a newly commissioned plant's bill compared
 * 486 units against a "recent average of 15" and reported up 3140%, with
 * the change table showing +41100% for generation. The baseline was a
 * single prior month recording 1 unit of generation — a plant not yet
 * running, or a meter not yet read. The plausibility check only guarded
 * the upper bound, so a yield of 0.01 counted as a usable baseline.
 */
test('does not build a baseline out of a month the plant was not running', () => {
  const a = analyse(baseBill({
    gen:412, imp:236, exp:162, exportOffset:162, billedUnits:74, totalUnits:74,
    hist:[{m:'2026-08',i:61,e:47,g:1}],      // yield 0.01 — a non-reading
  }));
  assert.equal(a.consMean3, null,
    'a month with effectively no generation cannot stand in for a normal one');
  assert.ok(!a.dx.some(d=>d.id==='CONSUMPTION_GROWTH'),
    'with no usable baseline there is no growth to report — "up 3140%" is noise, not a finding');
});

test('still uses a genuinely low but real month as a baseline', () => {
  const a = analyse(baseBill({
    gen:700, imp:200, exp:400, exportOffset:0, billedUnits:200, totalUnits:200,
    // yield 1.0 — low for a 5 kW plant but a real reading, not a blank
    hist:[{m:'2026-07',i:100,e:60,g:150},{m:'2026-06',i:100,e:60,g:150},{m:'2026-05',i:100,e:60,g:150}],
  }));
  assert.ok(a.consMean3 != null, 'a weak month is still a month — only non-readings are excluded');
});

test('will not state a percentage against a baseline too small to carry one', () => {
  const a = analyse(baseBill({
    gen:300, imp:250, exp:150, exportOffset:150, billedUnits:100, totalUnits:100,
    // real readings, but a tiny household: a 20-unit base cannot support a percentage
    hist:[{m:'2026-07',i:12,e:4,g:12},{m:'2026-06',i:12,e:4,g:12},{m:'2026-05',i:12,e:4,g:12}],
  }));
  assert.ok(!a.dx.some(d=>d.id==='CONSUMPTION_GROWTH'||d.id==='IMPORT_GROWTH'),
    'percentages off a very small base are unstable and read as a defect');
});

/*
 * MSEDCL rounds the final payable to the nearest ₹10, so a gap of a few
 * rupees between the payable and this cycle's charge is the rounding
 * itself. A real bill (00_09_26_Mahavitaran) was headlining "Part of this
 * bill is not this cycle's usage" over a ₹3.78 rounding difference.
 */
test('does not invent an arrears story out of what is only rounding', () => {
  const a = analyse(growthBillWithArrears(3.78));
  assert.ok(!a.dx.some(d => d.id === 'ARREARS_DUE' || d.id === 'ARREARS_CREDIT'),
    'a few rupees is the nearest-₹10 rounding, not dues — it must not be described as money owed at all');
});

/*
 * Ordering alone wasn't enough to keep a trivial arrears out of the
 * headline: on a quiet bill where no cost-driver rule fires, "last in the
 * list" was still position 0. CHARGE_FLOOR always fires, so anything
 * pushed after it can never headline.
 */
test('a small arrears can never become the headline, even when nothing else fires', () => {
  const quiet = baseBill({
    gen: 700, imp: 200, exp: 400, exportOffset: 0, bankOpening: 0,
    billedUnits: 200, adjusted: 0, totalUnits: 200,
    hist: [{m:'2026-07',i:200,e:400,g:700},{m:'2026-06',i:200,e:400,g:700},{m:'2026-05',i:200,e:400,g:700}],
    charges: { fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:-22.42, adj:0 },
  });
  const a = analyse(quiet);
  assert.notEqual(a.dx[0].id, 'ARREARS_CREDIT', 'a ₹22 credit is not the reason a bill is what it is');
  assert.ok(a.dx.some(d => d.id === 'ARREARS_CREDIT'), 'but it must still be shown further down');
});
