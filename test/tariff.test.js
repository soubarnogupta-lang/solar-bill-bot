/*
 * Direct unit tests on the tariff engine, independent of any PDF.
 * The fixture harness exercises slab scaling indirectly (7 of 8 fixture
 * bills have bp != 1.00), but a bug here would be easy to miss in a
 * ₹-total diff, so it gets its own explicit assertion.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { SLABS, telescopic, reconstruct } = require('../src/engine/tariff.js');

test('slab boundaries scale by the bill-period factor', () => {
  // First slab is 100 units at bp=1.00, so unit 100 is still in slab 1 (₹3.96)
  // and unit 101 has crossed into slab 2 (₹10.80).
  const at100_bp1 = telescopic(100, SLABS, 1.00);
  const at101_bp1 = telescopic(101, SLABS, 1.00);
  assert.ok(at101_bp1 - at100_bp1 > 3.96, 'unit 101 should already be at the slab-2 rate when bp=1.00');

  // At bp=1.07 the first slab boundary moves to 107 units, so unit 101
  // must still be priced inside slab 1 — this is the case that silently
  // breaks reconstruction by 2-5% if the scaling is missed.
  const at100_bp107 = telescopic(100, SLABS, 1.07);
  const at101_bp107 = telescopic(101, SLABS, 1.07);
  const marginalAt101 = at101_bp107 - at100_bp107;
  assert.ok(
    Math.abs(marginalAt101 - SLABS[0][1]) < 1e-9,
    `unit 101 must still be priced at the slab-1 rate (₹${SLABS[0][1]}) when bp=1.07, got ₹${marginalAt101}`
  );
});

test('reconstruct() is exact and deterministic for a known bill shape', () => {
  const bill = { totalUnits: 482, bp: 1.07, facVintage: 'A' };
  const r1 = reconstruct(bill);
  const r2 = reconstruct(bill);
  assert.deepEqual(r1, r2, 'reconstruct() must be a pure function of its input');
  assert.equal(r1.fixed, 140);
  assert.equal(Math.round((r1.fixed + r1.energy + r1.wheeling + r1.fuel + r1.duty) * 100) / 100, r1.total);
});
