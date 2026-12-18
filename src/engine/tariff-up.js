/* ============================================================
   TARIFF ENGINE — Uttar Pradesh domestic, urban (Kanpur and Lucknow)

   Solved from 8 real KESCO bills (May - Sep 2026) and checked on 10
   Lucknow (MVVNL) bills of the same template: every energy charge
   reproduces to the paisa, as does each fixed charge, penalty and
   total, and every duty to within a paisa of rounding.

   The bill prints a gross rate and a cross subsidy taken off it. What
   the customer pays is the difference, and that has not moved: on
   11 July 2026 the gross rates rose by Rs 0.50 and so did the subsidy.
   A cycle that spans that date prints every slab twice, once per part.
   ============================================================ */
const UP_SLABS = [[100, 5.50], [50, 5.50], [150, 6.00], [Infinity, 6.50]];
/* The first two slabs cost the same, so they are one step. That also means
   no amount can prove how their widths are rounded; the whole-unit widths
   are the ones printed in the bill's own slab table (103 and 52 for 31 days). */
const UP_BANDS = [[0, 150], [150, 300], [300, Infinity]];
const UP_REVISED = '11-07-2026';
const UP_FIXED_PER_KW = 110, UP_DUTY = 0.05, UP_MIN_DEMAND = 0.75;

const upR2 = v => { const r = Math.round((v + (v < 0 ? -1e-7 : 1e-7)) * 100) / 100; return r === 0 ? 0 : r; };
const upSum = a => upR2(a.reduce((s, v) => s + (v || 0), 0));
const upDate = s => { const p = (s || '').split('-'); return p.length === 3 ? new Date(+p[2], +p[1] - 1, +p[0]) : null; };
const upDays = (a, b) => Math.round((upDate(b) - upDate(a)) / 86400000);

/* Days either side of the revision; one entry when the cycle does not
   span it. `to` is the closing reading, so it is not itself a billed day. */
function upParts(from, to) {
  const days = upDays(from, to), before = Math.max(0, Math.min(days, upDays(from, UP_REVISED)));
  return [before, days - before].filter(d => d > 0);
}
/* Each part is rounded to whole units before it is priced: 811.36 net
   units over 10 + 21 days is 262 + 550 = 812, which is what is billed. */
function upWholeUnits(net, from, to) {
  const parts = upParts(from, to), days = parts.reduce((s, d) => s + d, 0);
  return parts.map(d => Math.round(net * d / days));
}
/* Slab widths follow the days in the cycle, rounded to whole units. */
function upPrice(units, days) {
  let rem = units, tot = 0;
  for (const [w, r] of UP_SLABS) {
    const q = Math.min(rem, w === Infinity ? rem : Math.round(w * days / 30));
    tot += q * r; rem -= q;
    if (!(rem > 0)) break;
  }
  return tot;
}
function energyOfUP(units, from, to) {
  if (!(units > 0)) return 0;
  const parts = upParts(from, to), whole = upWholeUnits(units, from, to);
  whole[whole.length - 1] += units - whole.reduce((s, u) => s + u, 0);
  return upR2(parts.reduce((s, d, i) => s + upPrice(whole[i], d), 0));
}
const upEnergy = (b, units) => energyOfUP(units, b.terms.periodFrom, b.terms.readDate);

/* How this bill's energy charge was confirmed. 'rates': the rates above
   reproduce it. 'table': they do not, but the bill's own slab table adds
   up to it, so the charge is sound and our rates are not its rates. */
function upBasis(b) {
  const printed = b.charges.energyPrinted;
  if (Math.abs(upEnergy(b, b.totalUnits) - printed) <= 0.02) return 'rates';
  const t = b.slabTable;
  return t && t.length && Math.abs(upSum(t.map(r => r.net)) - printed) <= 0.02 ? 'table' : null;
}

function reconstructUP(b) {
  const c = b.charges, basis = upBasis(b);
  const energy = basis === 'table' ? upSum(b.slabTable.map(r => r.net)) : upEnergy(b, b.totalUnits);
  const { fixed, penalty, fuel, duty, minimum, lowPF, other, lpsc, subsidy } = c;
  return { energy, fixed, penalty, fuel, duty, minimum, lowPF, other, lpsc, subsidy,
    total: upSum([energy, fixed, penalty, fuel, duty, minimum, lowPF, other, lpsc, -subsidy]) };
}

/* The fuel adjustment actually charged, as a share of what it is charged
   on. Read from the bill's amounts because a cycle of several months
   mixes several monthly percentages and prints only the last. */
function upFuelShare(b) {
  const c = b.charges, base = c.energyPrinted + c.fixed + c.penalty;
  return base > 0 ? c.fuel / base : 0;
}

/* The same month with every unit taken from the grid. A floor: peak
   demand is held at this bill's figure and could only have been higher.
   One-off lines and late fees are left out. Null when our rates are not
   this bill's rates. */
function withoutSolarUP(b, consumption) {
  if (upBasis(b) !== 'rates') return null;
  const c = b.charges, base = upEnergy(b, Math.round(consumption)) + c.fixed + c.penalty;
  return { total: upR2(base * (1 + upFuelShare(b)) * (1 + UP_DUTY)), atLeast: true };
}

const ladderAllowedUP = b => upBasis(b) === 'rates';
/* Slab rate, then the fuel adjustment and duty that sit on top of it. */
function marginalRateUP(units, b) {
  let u = units, rate = UP_SLABS[UP_SLABS.length - 1][1];
  for (const [w, r] of UP_SLABS) { const cap = w * b.bp; if (u <= cap + 0.5) { rate = r; break; } u -= cap; }
  return upR2(rate * (1 + upFuelShare(b)) * (1 + UP_DUTY));
}

/* The bill's own arithmetic first, then our model against its lines.
   null means the bill gave nothing to test it on. */
function closuresUP(b) {
  const c = b.charges, near = (x, y, t) => x != null && y != null && Math.abs(x - y) <= t;
  const base = c.energyPrinted + c.fixed + c.penalty, t = b.slabTable || [];
  const net = Math.max(0, b.billedUnits), whole = upWholeUnits(net, b.terms.periodFrom, b.terms.readDate).reduce((s, u) => s + u, 0);
  return {
    current: near(c.current, upSum([c.energyPrinted, c.fixed, c.minimum, c.duty, c.penalty, c.lowPF, c.fuel, c.other, c.lpsc, -c.subsidy]), 0.02),
    payable: near(b.payable, upSum([c.current, c.arrears]), 0.51),
    units: b.totalUnits === whole || b.totalUnits === Math.round(net),
    energy: upBasis(b) !== null,
    slabTable: t.length ? near(upSum(t.map(r => r.net)), c.energyPrinted, 0.02) && near(upSum(t.map(r => r.units)), b.totalUnits, 0.02) : null,
    /* peak demand or 75% of the sanctioned load, whichever is higher */
    demand: b.peakKw != null ? near(b.billedKw, Math.max(b.peakKw, UP_MIN_DEMAND * b.kw), 0.006) : null,
    fixed: near(c.fixed, b.billedKw * UP_FIXED_PER_KW, 0.02),
    penalty: b.peakKw != null ? near(c.penalty, Math.max(0, b.peakKw - b.kw) * UP_FIXED_PER_KW, 0.02) : null,
    fuel: b.fuelPct != null ? near(c.fuel, base * b.fuelPct / 100, 0.02) : null,
    duty: near(c.duty, (base + c.fuel + c.minimum + c.lowPF) * UP_DUTY, 0.02),
    other: near(c.other, upSum(b.otherItems.map(i => i.amount)), 0.02)
  };
}

module.exports = { UP_SLABS, UP_BANDS, UP_FIXED_PER_KW, UP_DUTY, UP_MIN_DEMAND, upR2, upSum, upDate, upDays, upWholeUnits, energyOfUP, upBasis, upFuelShare, reconstructUP, withoutSolarUP, ladderAllowedUP, marginalRateUP, closuresUP };
