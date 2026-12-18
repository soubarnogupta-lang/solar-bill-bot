const { reconstruct, marginalRate } = require('./tariff.js');
const { MP_BANDS, ladderAllowedMP, marginalRateMP, reconstructMP } = require('./tariff-mp.js');
const { reconstructRJ, withoutSolarRJ, ladderAllowedRJ, bandsOfRJ, marginalRateRJ } = require('./tariff-rj.js');
const { UP_BANDS, reconstructUP, withoutSolarUP, ladderAllowedUP, marginalRateUP } = require('./tariff-up.js');

/* ============================================================
   ENGINES — everything shared code needs to know about a state.

   Shared code used to ask "is this MP? otherwise MSEDCL", so any third
   state would have been priced at Maharashtra's rates with no error.
   It now asks engineOf(bill), and an engine that is not listed throws.

     withoutSolar  cost of the month if every unit came from the grid;
                   null when this bill's rates are not known
     bandScale     what ladder boundaries are multiplied by
     printsGen     false when the customer must be asked for generation
     prevRow       last month's figures AS THE BILL PRINTS THEM; null for
                   anything it does not print, never 0
     ratesPrinted  whether the slab rates appear on the bill
   ============================================================ */
const ENGINES = {
  msedcl: {
    key: 'msedcl', reconstruct, rate: marginalRate,
    withoutSolar: (b, units) => ({ total: reconstruct({ ...b, totalUnits: units }).total }),
    ladderAllowed: () => true, bands: () => [[0, 100], [100, 300], [300, 500], [500, 1000]], bandScale: b => b.bp,
    printsGen: true, ratesPrinted: true,
    prevRow: (p, b) => ({ g: p.g, i: p.i, e: p.e, billed: p.i - p.e,
      charge: p.i - p.e > 0 ? reconstruct({ ...b, totalUnits: p.i - p.e }).total : null })
  },
  mp: {
    key: 'mp', reconstruct: reconstructMP, rate: marginalRateMP,
    withoutSolar: (b, units) => ({ total: reconstructMP({ ...b, totalUnits: units }).total }),
    ladderAllowed: ladderAllowedMP, bands: () => MP_BANDS, bandScale: () => 1,
    printsGen: false, ratesPrinted: false,
    /* MP's history is gross import only. Net units, and so any charge
       for that month, cannot be known from the bill. */
    prevRow: p => ({ g: null, i: p.i, e: null, billed: null, charge: null })
  },
  rj: {
    key: 'rj', reconstruct: reconstructRJ, rate: marginalRateRJ,
    withoutSolar: withoutSolarRJ,
    ladderAllowed: ladderAllowedRJ, bands: bandsOfRJ, bandScale: b => b.bp,
    printsGen: true, ratesPrinted: false,
    /* No charge for the past month: its billing period is not printed,
       and the same units price differently over 0.77 and 1.00. */
    prevRow: p => p.i === 0 && p.e === 0 && p.g === 0
      ? { g: null, i: null, e: null, billed: null, charge: null }
      : { g: p.g, i: p.i, e: p.e, billed: Math.max(0, Math.round((p.i - p.e) * 100) / 100), charge: null }
  },
  up: {
    key: 'up', reconstruct: reconstructUP, rate: marginalRateUP,
    withoutSolar: withoutSolarUP,
    ladderAllowed: ladderAllowedUP, bands: () => UP_BANDS, bandScale: b => b.bp,
    printsGen: false, ratesPrinted: true,
    /* history is gross import and peak demand only */
    prevRow: p => ({ g: null, i: p.i, e: null, billed: null, charge: null })
  }
};

/* Bills from before there was a second state carry no engine: MSEDCL. */
function engineOf(b) {
  const e = ENGINES[b.engine || 'msedcl'];
  if (!e) throw new Error('No billing engine named "' + b.engine + '"');
  return e;
}

module.exports = { ENGINES, engineOf };
