/* ============================================================
   TARIFF ENGINE — Madhya Pradesh LV1.2 Residential
   (MPPKVVCL Paschim / MPMKVVCL Madhya / MPPKVVCL Poorv)

   MP is a different problem from MSEDCL. An MSEDCL bill prints a
   total and leaves you to prove you understand it; closure there
   means rebuilding every component from a tariff schedule until
   the rebuild lands on the printed figure.

   An MP bill prints its own arithmetic, and even prints the
   formula: "E) Current Month Bill (E = A + B + C + D)". Of the
   components, only the energy charge is actually computable —
   electricity duty is not a flat percentage here (2.6%-9.0% of A
   across the sample, unlike MSEDCL's clean 16%) and the fuel
   surcharge rate moves monthly. Both are printed, so they are
   read rather than modelled — the same rule that governs
   facOf()/fixedOf() on the MSEDCL side.

   The fixed charge looked like a third such figure (Rs 810 at
   3kW but Rs 1740 at 6kW, and Rs 6300 seen) until the tariff
   showed why: above 150 units MP does not charge on sanctioned
   load at all. It derives a load from consumption and bills
   Rs 30 per 0.1 kW — see fixedOfMP(). That turns a figure we
   were copying off the page into one we can check, and it is
   now exact on every sampled bill.

   So reconstruction here models the one computable component and
   takes the rest from the page, then checks the bill's own
   printed identities. That is still a real check, not a
   tautology: it is what caught a bill whose page 1 "Consumption"
   (380.93) was not the figure the energy charge was computed on
   (306.93, after Residual Units Adjusted).
   ============================================================ */
const { telescopic } = require('./tariff.js');

/* MPERC tariff for LV1.2 domestic, as solved from 13 real bills across
   all three DISCOMs (Jul-Nov 2026). Widths, not boundaries: the slab
   edges are 50 / 150 / 300 units. Reproduces the printed energy charge
   to <= Rs 0.16 on 11 of 13, and to Rs 0.01 on nine of them.

   The rates are identical across MPCZ, MPEZ and MPWZ, which is expected
   — MP has one tariff order from MPERC covering all three DISCOMs — but
   it is worth stating that it was measured, not assumed.

   Two sampled bills do not fit: +Rs 8.82 and -Rs 10.72 on the energy
   line. Both were investigated and neither is a fault in this table.
   On both, every printed identity closes and fixedOfMP() reproduces
   the fixed charge exactly from the import reading, which confines the
   discrepancy to the DISCOM's own energy figure; the gaps have
   opposite signs, which a wrong rate could not produce; and on one of
   them the fuel surcharge is also out of step with its own printed
   energy, so that bill carries adjustments in two lines. The
   conclusion is that these bills fold an unitemised prior-period
   adjustment into the current month's charge lines. It cannot be
   reconstructed from the bill, because the bill never prints it.

   A caveat on the first two rates specifically: every sampled bill
   consumes more than 150 units, so each pays the first two slabs in
   full and only their SUM is pinned (50*r1 + 100*r2 = 802.50). Any
   split satisfying that is indistinguishable on this sample. A
   published third-party schedule gives 4.71/5.67, which sums to the
   same 802.50; the one sampled bill under 150 units favours the split
   here (off by Rs 0.16, against Rs 1.92 for 4.71/5.67), so it is kept
   — but a second sub-150-unit bill should settle it properly.

   MP_RATES_CONFIRMED still gates marginal-rate advice: the cost ladder
   additionally needs MP's own slab boundaries (it currently draws
   MSEDCL's 100/300/500 bands) and a duty model, and MP's duty runs
   9.8%-12.1% of the energy charge rather than a fixed rate. */
/* Slab 1 and 2 were originally fitted as 4.55/5.75. That was wrong, and
   the way it was wrong is worth recording: every bill in the first
   sample used more than 150 units, so each paid slabs 1 and 2 in full
   and only their SUM was observable (50*r1 + 100*r2 = 802.50). Both
   splits reproduce that sum exactly, so 13 of 14 bills could not tell
   them apart. The tie was broken on the single sub-150 bill available
   -- which turns out to carry an adjustment of its own (its FPPAS ratio
   is 2.1909% against July's 1.8821%), so it was the worst possible
   witness.

   A later 45.33-unit bill settles it: 213.49 printed against 213.50 at
   4.71 and 206.25 at 4.55. That matches MPERC's published LV-1.2
   schedule. Nothing above 150 units changes, because the sum is the
   same -- so every closure that held before still holds. */
const MP_SLABS = [[50, 4.71], [100, 5.67], [150, 7.05], [Infinity, 7.24]];

/* The four slab rates now each have direct evidence, which they did not
   before:

     4.71  a 9-unit October bill, entirely inside slab 1: 42.39 printed,
           9 x 4.71 = 42.39
     5.67  a 124.9-unit November bill, slab 1 full and slab 2 part:
           50 x 4.71 + 74.9 x 5.67 = 660.18 printed
     7.05  closes exactly on every bill that lands in the 150-300 band
           and reconciles
     7.24  the same customer billed 604 and 1169 units one month apart
           differs by exactly (1169 - 604) x 7.24

   Both of the first two are POST-August bills, so slabs 1 and 2 did not
   change when something else did.

   Thirteen of thirty-three bills still do not reproduce on the energy
   line, and the residuals do not reduce to any consistent alternative
   rate -- they look like unitemised per-bill adjustments. But twenty
   close to the paisa, and a wrong table does not land on 0.00 twenty
   times. So the switch below is no longer the right gate: the honest
   test is per bill, not per state. renderLadder additionally requires
   THIS bill's energy closure to hold, which is self-evidencing -- if we
   reproduced the printed energy charge exactly then we know the
   schedule that produced it and can price one more unit under it, and
   if we did not, no figure is shown at all. */
const MP_RATES_CONFIRMED = true;

/* MSEDCL scales slab widths by the bill-period factor. Every MP bill in
   the sample covers a single monthly cycle, so whether MP does the same
   is untested — using bp would be modelling an effect we have never
   observed. Passing 1 keeps the slab edges at their printed values; a
   bill spanning an unusual number of days is flagged by the parser
   instead of being silently rescaled. */
const MP_BP = 1;

const r2 = v => Math.round(v * 100) / 100;

/* MP's fixed charge above 150 units is Rs 30 per 0.1 kW of *derived*
   load, where the load is derived from consumption at 0.1 kW per 15
   units — not from the sanctioned load on page 1. That is why a 3 kW
   connection can pay Rs 810 one month and Rs 1200 the next, and why
   a 4 kW connection can pay less than a 3 kW one.

   The units it derives from are IMPORT, not the net figure the energy
   charge uses. That is not an assumption: billing on net would miss
   every bill in the sample, and billing on import reproduces all
   fourteen to the rupee, including both bills whose energy charge
   does not fit. The block count rounds up — a part block is a block. */
const MP_FIXED_PER_BLOCK = 30;   /* Rs per 0.1 kW block */
const MP_UNITS_PER_BLOCK = 15;   /* units of import per 0.1 kW block */
/* The per-0.1kW rule is the *above 150 units* band. Below it the tariff
   charges a flat amount per connection instead, and no sampled bill is
   down there — the lowest import seen is 280. So the model returns null
   rather than extrapolating a formula outside the range it was checked
   in; a low-consumption bill falls back to the printed figure and the
   closure simply does not run. */
const MP_FIXED_MIN_UNITS = 150;

function fixedOfMP(importUnits) {
  if (!(importUnits > MP_FIXED_MIN_UNITS)) return null;
  return MP_FIXED_PER_BLOCK * Math.ceil(importUnits / MP_UNITS_PER_BLOCK);
}

/* The fuel surcharge is a flat percentage of the energy charge, revised
   monthly and uniform across all three DISCOMs — 1.8821% on every
   Jul/Aug 2026 bill in the sample, 4.2724% on every Oct/Nov one. We do
   not model the rate (it changes monthly and we would be guessing next
   month's), but the ratio is worth exposing: when a bill's energy
   charge is disputed, whether its FPPAS still matches its own printed
   energy says whether the DISCOM's charge block is internally
   consistent or whether more than one line carries an adjustment. */
function fppasRatioMP(b) {
  const c = (b && b.charges) || {};
  if (!(c.energyPrinted > 0) || c.fppas == null) return null;
  return Math.round((c.fppas / c.energyPrinted) * 1e6) / 1e6;
}

function energyOfMP(units, scale) {
  if (!(units > 0)) return 0;
  return telescopic(units, MP_SLABS, scale > 0 ? scale : MP_BP);
}

/* MP prorates the slab WIDTHS by the meter-reading span on some bills
   and not on others, and we cannot yet tell which from the bill alone.

   The evidence it happens at all: two bills are reproduced exactly by a
   slab 1 of 52 and 48 units rather than 50 (1.92 = 2 x (5.67 - 4.71)),
   and five 31-day bills all solve to the same width scale ~31/30. The
   split tracks DISCOM and date -- Poorv bills and everything before
   September 2026 reconcile at fixed widths, Madhya and Paschim bills
   from September onward want prorated ones -- but that is a pattern
   observed across 27 bills, not a rule anybody published, and a
   hardcoded cutoff would fail silently the moment it is wrong.

   So instead of guessing, try both and let the bill decide. A schedule
   that lands on the printed paisa is the schedule that produced the
   bill. This is deliberately only TWO candidates, not a free parameter:
   7 of 27 bills still match neither, so closure keeps its meaning. The
   chosen scale is recorded on the reconstruction so it is visible in
   the ground truth rather than silently absorbed. */
function slabScalesMP(b) {
  const d = b && b.days;
  if (!(d > 0 && d < 100)) return [MP_BP];
  const s = Math.round((d / 30) * 1e6) / 1e6;
  return Math.abs(s - MP_BP) < 1e-9 ? [MP_BP] : [MP_BP, s];
}

function slabScaleMP(b) {
  const c = b && b.charges;
  if (!c || !(c.energyPrinted > 0)) return MP_BP;
  for (const s of slabScalesMP(b)) {
    if (Math.abs(energyOfMP(b.totalUnits, s) - c.energyPrinted) < 0.5) return s;
  }
  return MP_BP;
}

/* Whether this particular bill may carry a per-unit figure. Kept here
   rather than inline in the view so it can be tested without a DOM, and
   so both gates live next to the rates they guard.

   Three conditions, each for its own reason:
     - the state-wide kill switch is on;
     - THIS bill's printed energy charge was reproduced exactly, so we
       know the schedule that produced it rather than assuming it;
     - there IS an energy charge. A net exporter's is nought, and their
       next unit does not cost a slab rate at all -- it comes out of the
       banked balance. Pricing it would be wrong, not merely unknown. */
function ladderAllowedMP(b) {
  if (!MP_RATES_CONFIRMED) return false;
  if (!b || !b.closures || b.closures.energy !== true) return false;
  return !!(b.charges && b.charges.energyPrinted > 0);
}

/* The slab bands the ladder draws for MP. MSEDCL's are 100/300/500;
   using those here would label the rungs with boundaries MP does not
   have. */
const MP_BANDS = [[0, 50], [50, 150], [150, 300], [300, Infinity]];

/* What one more unit taken from the grid actually costs, all in.
   Four components, and three of them scale with the energy charge:

     energy   the slab rate at that consumption
     FPPAS    a flat monthly percentage OF the energy charge
     duty     also proportional to the energy charge
     fixed    Rs 30 per 15 units of import — see fixedOfMP()

   The FPPAS and duty shares are taken from the bill in hand rather
   than from a remembered rate, because both are revised periodically:
   the sampled Jul/Aug bills run 1.8821% and ~12.2%, the Oct/Nov ones
   4.2724% and higher. A rate memorised today would quietly go wrong on
   next quarter's bills, whereas the customer's own bill is always
   current. Duty is very slightly understated this way — it fits
   duty = -15.7 + 12.22% x energy on the Jul/Aug sample, so the bill's
   average share sits a little under its marginal one, by about 2.4
   points on a small bill and 0.15 on a large one. Erring low means we
   never overstate what a customer stands to save.

   The fixed component is the surprise: in MP the "fixed" charge is not
   fixed. It steps up Rs 30 for every 15 units of import, which is Rs 2
   on every unit — a quarter again on top of a Rs 7.24 slab rate, and
   the single most counter-intuitive number on an MP bill. */
function marginalRateMP(units, b) {
  if (!MP_RATES_CONFIRMED) return null;
  const c = b && b.charges;
  if (!c || !(c.energyPrinted > 0)) return null;
  /* On the same width scale that reproduced this bill -- the slab
     boundary a customer is actually standing next to moves with it. */
  const sc = slabScaleMP(b);
  const step = energyOfMP(units + 1, sc) - energyOfMP(units, sc);
  if (!(step > 0)) return null;
  const fppasShare = c.fppas != null ? c.fppas / c.energyPrinted : 0;
  const dutyShare = c.duty != null ? c.duty / c.energyPrinted : 0;
  /* Only add the fixed step where the per-block rule is the one in
     force; below 150 units MP charges a flat amount per connection and
     an extra unit adds nothing. */
  const fixedStep = fixedOfMP(b && b.imp) != null
    ? MP_FIXED_PER_BLOCK / MP_UNITS_PER_BLOCK : 0;
  return r2(step * (1 + fppasShare + dutyShare) + fixedStep);
}

/* Rebuild the bill. Energy is modelled from the slab table; everything
   else is the figure the bill printed. `total` is then comparable with
   the bill's own printed E) Current Month Bill. */
function reconstructMP(b) {
  const c = b.charges || {};
  const slabScale = slabScaleMP(b);
  const energy = energyOfMP(b.totalUnits, slabScale);
  const fppas = c.fppas || 0, fixed = c.fixed || 0;
  const duty = c.duty || 0, ccb = c.ccb || 0;
  const rebates = c.rebates || 0, subsidy = c.subsidy || 0;
  const fixedModel = fixedOfMP(b.imp);
  const A = r2(energy + fppas + fixed);
  const B = r2(duty + ccb);
  return {
    energy, fppas, fixed, fixedModel, A, slabScale,
    duty, ccb, B,
    rebates, subsidy,
    /* MP rounds the current-month bill to whole rupees on the page, so
       the comparison in analyse() allows the half-rupee that costs. */
    total: r2(A + B + rebates + subsidy)
  };
}

/* The bill's own printed identities, each checked independently. A
   failure localises the misread: `A` means a component of the energy
   block was read wrong, `units` means the import/export/residual
   arithmetic does not close, and so on. */
function closuresMP(b) {
  const c = b.charges || {};
  const near = (x, y, t) => x != null && y != null && Math.abs(x - y) <= t;
  const sum = a => r2(a.reduce((s, v) => s + (v || 0), 0));
  return {
    /* A = Energy charges + FPPAS + Fixed charges */
    A: near(c.A, sum([c.energyPrinted, c.fppas, c.fixed]), 0.02),
    /* B = Electricity Duty + CCB Adjustment */
    B: near(c.B, sum([c.duty, c.ccb]), 0.02),
    /* E = A + B + C + D, printed as a formula on the bill itself */
    E: near(c.current, sum([c.A, c.B, c.rebates, c.subsidy]), 0.6),
    /* Net Bill = E + Principal arrear + Cumulative surcharge + ASD Arrear */
    netBill: near(c.netBill, sum([c.current, c.principalArrear, c.cumulativeSurcharge, c.asdArrear]), 0.6),
    /* Net units = Import - Export - Residual Units Adjusted */
    units: near(b.totalUnits, r2((b.imp || 0) - (b.exp || 0) - (b.residual || 0)), 0.02),
    /* Sum of the four TOD windows' net consumption = net units */
    tod: b.tod && b.tod.length === 4
      ? near(sum(b.tod.map(t => t.net)), b.totalUnits, 0.06)
      : null,
    /* The energy charge we modelled against the one the bill printed.
       Unlike the others this is not the bill agreeing with itself — it
       is the bill agreeing with us. */
    energy: near(c.energyPrinted, energyOfMP(b.totalUnits, slabScaleMP(b)), 0.5),
    /* Likewise for the fixed charge, from the import reading. This one
       is exact on every bill seen, including the two whose energy
       charge is not — which is what localises those to the energy
       line rather than to a misread elsewhere in the block. */
    fixed: (() => {
      const m = fixedOfMP(b.imp);
      return m != null && c.fixed != null ? c.fixed === m : null;
    })()
  };
}

/* Does the bill's own fuel surcharge match its own printed energy
   charge, at the ratio other bills of that month show? Used only to
   characterise a bill whose energy charge already failed closure: it
   separates "the DISCOM computed one odd energy figure and derived
   everything else from it" from "more than one line is off". */
function fppasAgreesMP(b, monthRatio) {
  const r = fppasRatioMP(b);
  if (r == null || !(monthRatio > 0)) return null;
  return Math.abs(r - monthRatio) <= 0.0002;
}

module.exports = { MP_SLABS, MP_BANDS, ladderAllowedMP, slabScaleMP, slabScalesMP, MP_RATES_CONFIRMED, MP_BP, MP_FIXED_PER_BLOCK, MP_UNITS_PER_BLOCK, MP_FIXED_MIN_UNITS, energyOfMP, fixedOfMP, fppasRatioMP, fppasAgreesMP, marginalRateMP, reconstructMP, closuresMP };
