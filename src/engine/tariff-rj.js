/* ============================================================
   TARIFF ENGINE — Rajasthan domestic (JVVNL, Jaipur)

   Solved from 21 real JVVNL bills (Dec 2024 - Aug 2026), not taken
   from a tariff order: all 17 that carry an energy charge reproduce
   to the paisa, as does every duty, cess and total.

   How JVVNL prices a cycle that is not one month long matters. It
   does NOT widen the slabs. It converts the units to a monthly
   average rounded to two decimals, prices that average, and
   multiplies back by the printed billing period:
       677 units over 3.00 -> 225.67 -> Rs 1,443.67 -> x 3 = 4,331.02
   Widening the slabs instead gives 4,330.95, a few paise out on every
   cycle that is not exactly one month.
   ============================================================ */
const RJ_SCHEDULES = [
  /* every bill from Dec 2024 to Jun 2025 */
  { id: 'rj-2024', slabs: [[50, 4.75], [100, 6.50], [150, 7.35], [200, 7.65], [Infinity, 7.95]], bands: [[0, 50], [50, 150], [150, 300], [300, 500], [500, Infinity]] },
  /* the Jun and Aug 2026 bills. 150-300 and 300-500 share one rate, so
     they are one step on the ladder. */
  { id: 'rj-2025', slabs: [[50, 4.75], [100, 6.00], [150, 7.00], [200, 7.00], [Infinity, 7.50]], bands: [[0, 50], [50, 150], [150, 500], [500, Infinity]] }
];
/* Duty falls on everything the home used, including solar used directly
   in the house; the bill prints that unit figure. Urban cess falls on
   gross import and is absent on rural connections. */
const RJ_DUTY_PER_UNIT = 0.40, RJ_CESS_PER_UNIT = 0.15;

const rjR2 = v => { const r = Math.round((v + (v < 0 ? -1e-7 : 1e-7)) * 100) / 100; return r === 0 ? 0 : r; };
const rjSum = a => rjR2(a.reduce((s, v) => s + (v || 0), 0));

function energyOfRJ(units, period, schedule) {
  if (!(units > 0)) return 0;
  let rem = rjR2(units / period), tot = 0;
  for (const [w, r] of schedule.slabs) {
    const q = Math.min(rem, w);
    tot += q * r; rem -= q;
    if (!(rem > 0)) break;
  }
  return rjR2(tot * period);
}

/* Which rate table this bill was priced on, decided by which one
   reproduces its printed energy charge -- never by date, because no
   bill seen falls in the months when the rates changed. Null when
   neither fits, and also when both do (50 units a month or fewer, where
   the tables are identical): such a bill does not reveal its rates. */
function scheduleOfRJ(b) {
  const printed = b.charges && b.charges.energyPrinted;
  if (!(printed > 0)) return null;
  const fit = RJ_SCHEDULES.filter(s => Math.abs(energyOfRJ(b.totalUnits, b.bp, s) - printed) <= 0.02);
  return fit.length === 1 ? fit[0] : null;
}

/* The chief minister's free-electricity scheme, by average monthly net
   units: up to 100 the whole bill is waived; up to 200 everything is
   waived except the energy charge beyond the first 100 units; above
   that only the energy charge on the first 100 units. */
function schemeTierRJ(units, period) {
  const avg = units / period;
  return avg <= 100 ? 'full' : avg <= 200 ? 'mid' : 'first100';
}
function schemeOfRJ(units, period, energy, total, schedule) {
  const tier = schemeTierRJ(units, period);
  if (tier === 'full') return total;
  const first100 = energyOfRJ(Math.min(units, 100 * period), period, schedule);
  return tier === 'mid' ? rjR2(total - energy + first100) : first100;
}

function reconstructRJ(b) {
  const c = b.charges || {};
  const s = scheduleOfRJ(b) || RJ_SCHEDULES[1];
  const energy = energyOfRJ(b.totalUnits, b.bp, s);
  const fixed = c.fixed || 0, fuel = c.fuel || 0, duty = c.duty || 0, cess = c.urbanCess || 0;
  const other = rjSum([c.otherNigam, c.wcc, c.otherDebit, c.tcs, c.lock]);
  const subsidy = c.subsidy || 0, solarCredit = c.solarCredit || 0;
  return { energy, fixed, fuel, duty, cess, other, subsidy, solarCredit,
    total: rjSum([energy, fixed, fuel, duty, cess, other, -subsidy, -solarCredit]) };
}

/* What the same month would have cost with no solar. A floor, not an
   estimate: the fuel surcharge and fixed charge are held at this bill's
   figures although both would be higher with more units, and where the
   bill does not reveal its rate table the cheaper one is used. */
function withoutSolarRJ(b, consumption) {
  const c = b.charges || {}, known = scheduleOfRJ(b);
  const tot = (known ? [known] : RJ_SCHEDULES).map(s => {
    const energy = energyOfRJ(consumption, b.bp, s);
    const gross = rjSum([energy, c.fixed, c.fuel, c.duty, c.urbanCess > 0 ? consumption * RJ_CESS_PER_UNIT : 0]);
    return c.subsidy > 0 || b.schemeRegistered ? rjR2(gross - schemeOfRJ(consumption, b.bp, energy, gross, s)) : gross;
  });
  return { total: Math.min(...tot), atLeast: true };
}

const ladderAllowedRJ = b => scheduleOfRJ(b) != null;
const bandsOfRJ = b => (scheduleOfRJ(b) || RJ_SCHEDULES[1]).bands;
/* Slab rate plus the two per-unit levies. The fuel surcharge is left
   out: bills with no billed units still carry one, so it does not
   simply follow this month's units and cannot be quoted per unit. */
function marginalRateRJ(units, b) {
  const s = scheduleOfRJ(b);
  if (!s) return null;
  let avg = units / b.bp, rate = s.slabs[s.slabs.length - 1][1];
  for (const [w, r] of s.slabs) { if (avg <= w) { rate = r; break; } avg -= w; }
  return rjR2(rate + RJ_DUTY_PER_UNIT + (b.charges.urbanCess > 0 ? RJ_CESS_PER_UNIT : 0));
}

/* The bill's own printed identities, then our model against its lines. */
function closuresRJ(b) {
  const c = b.charges, near = (x, y, t) => x != null && y != null && Math.abs(x - y) <= t;
  const s = scheduleOfRJ(b);
  const surplus = rjR2(b.exp - b.imp);
  return {
    /* line 11 = lines 1 to 10 */
    nigam: near(c.nigam, rjSum([c.energyPrinted, c.fixed, c.fuel, c.otherNigam]), 0.02),
    /* line 18 = lines 11 to 17 */
    total18: near(c.total18, rjSum([c.nigam, c.duty, c.wcc, c.urbanCess, c.otherDebit, c.tcs, c.lock]), 0.02),
    /* line 22 = 18 + 19 - 20 - 21, rounded to a rupee */
    net: near(b.payable, rjSum([c.total18, c.arrears, -c.solarCredit, -c.subsidy]), 0.51),
    units: near(b.totalUnits, Math.max(0, rjR2(b.imp - b.exp)), 0.02),
    energy: b.totalUnits > 0 ? near(c.energyPrinted, energyOfRJ(b.totalUnits, b.bp, s || RJ_SCHEDULES[1]), 0.02) : c.energyPrinted === 0,
    duty: b.dutyUnits != null ? near(c.duty, b.dutyUnits * RJ_DUTY_PER_UNIT, 0.02) : null,
    cess: c.urbanCess > 0 ? near(c.urbanCess, b.imp * RJ_CESS_PER_UNIT, 0.02) : null,
    subsidy: c.subsidy > 0 ? near(c.subsidy, schemeOfRJ(b.totalUnits, b.bp, c.energyPrinted, c.total18, s || RJ_SCHEDULES[1]), 0.02) : null,
    /* Rs per surplus unit the bill actually paid; 2.71 on every bill so
       far, but read from the bill because JVVNL has revised it. */
    surplusRate: surplus > 0 && c.solarCredit > 0 ? rjR2(c.solarCredit / surplus) : null
  };
}

module.exports = { RJ_SCHEDULES, RJ_DUTY_PER_UNIT, RJ_CESS_PER_UNIT, rjR2, rjSum, energyOfRJ, scheduleOfRJ, schemeTierRJ, schemeOfRJ, reconstructRJ, withoutSolarRJ, ladderAllowedRJ, bandsOfRJ, marginalRateRJ, closuresRJ };
