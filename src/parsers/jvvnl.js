/* ============================================================
   RAJASTHAN BILL PARSER — JVVNL (Jaipur)

   Two layouts are in circulation, 2025 and 2026. They differ in page
   size, row order and date separators but print the same 24 numbered
   lines, so there is one parser with every distance expressed relative
   to the page width.

   Labels and values are separate cells whose baselines differ by a few
   points, so a value is the number nearest its label's height within
   that column. The tolerance is kept under half the row spacing, so a
   neighbouring row cannot win.
   ============================================================ */
const { closuresRJ, rjR2, rjSum } = require('../engine/tariff-rj.js');
const { dominantMonth } = require('./mp.js');

const RJ_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const rjIsNum = s => /^-?[\d,]+(\.\d+)?$/.test(s);
const rjNum = s => { const v = parseFloat(String(s).replace(/,/g, '')); return v === 0 ? 0 : v; };
const rjMid = i => (i.x + i.x1) / 2;
const rjDMY = s => { const m = /^(\d{2})[-\/](\d{2})[-\/](\d{4})$/.exec(s || ''); return m ? m[1] + '-' + m[2] + '-' + m[3] : null; };
const rjDate = s => { const p = (s || '').split('-'); return p.length === 3 ? new Date(+p[2], +p[1] - 1, +p[0]) : null; };
const rjFmt = d => String(d.getDate()).padStart(2, '0') + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + d.getFullYear();
const rjShiftYM = (ym, n) => { const k = +ym.slice(0, 4) * 12 + (+ym.slice(4)) - 1 + n; return Math.floor(k / 12) + '-' + String(k % 12 + 1).padStart(2, '0'); };

function detectRajasthan(text) {
  const m = /\b(JAIPUR|AJMER|JODHPUR)\s+VIDYUT\s+VITRAN/i.exec(text);
  return m ? { JAIPUR: 'JVVNL', AJMER: 'AVVNL', JODHPUR: 'JdVVNL' }[m[1].toUpperCase()] : null;
}

function rjRows(items) {
  const rows = [];
  for (const i of items.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - i.y) < 1.6) last.items.push(i); else rows.push({ y: i.y, items: [i] });
  }
  rows.forEach(r => r.items.sort((a, b) => a.x - b.x));
  return rows;
}

function parseJVVNL(items) {
  const diag = {};
  const which = detectRajasthan(items.map(i => i.s).join(' '));
  if (!which) throw { code: 'NOT_JVVNL', diag };
  /* Same state, but nothing here has been proved on their bills. */
  if (which !== 'JVVNL') throw { code: 'RJ_SISTER_DISCOM', diag: { discom: which } };

  const P1 = items.filter(i => i.p === 1), rows = rjRows(P1);
  const sc = Math.max(...P1.map(i => i.x1)) / 580;      // 1.0 on the 2026 page, ~1.67 on 2025
  const half = 300 * sc, near = 5.5 * Math.min(sc, 1.6);
  const text = (r, lo, hi) => r.items.filter(i => i.x >= lo && i.x < hi).map(i => i.s).join(' ');
  const rowOf = (label, lo, hi, after) => rows.find(r => r.y > (after || 0) && text(r, lo, hi).includes(label));
  const pick = (y, lo, hi, ok) => P1
    .filter(i => i.x >= lo && i.x < hi && Math.abs(i.y - y) <= near && ok(i.s))
    .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];

  /* ---------- is it ours to read? ---------- */
  const basics = rowOf('BASIC DETAILS', 0, half);
  const catRow = basics && rowOf('Category', 0, half, basics.y);
  const catItem = catRow && pick(catRow.y, 60 * sc, 146 * sc, s => /^[A-Z]/.test(s));
  const category = catItem ? catItem.s : null;
  diag.category = category;
  if (!category) throw { code: 'RJ_NO_CATEGORY', diag };
  if (!/^(DS|DOMESTIC)\b/i.test(category)) throw { code: 'RJ_NOT_DOMESTIC', diag };
  const meterHead = rows.find(r => { const t = text(r, 0, half); return /Export/.test(t) && /Import/.test(t) && !/Import\/Export/.test(t); });
  if (!meterHead) throw { code: 'RJ_NOT_SOLAR', diag };

  /* ---------- the 24 numbered lines ----------
     Values are centred under the "BILL AMOUNT" heading, which is one
     line in one layout and two in the other. */
  const amt = P1.filter(i => i.s === 'AMOUNT').sort((a, b) => b.x - a.x)[0];
  if (!amt) throw { code: 'RJ_NO_CHARGES', diag };
  const billWord = P1.find(i => i.s === 'BILL' && Math.abs(i.y - amt.y) < 2 && amt.x - i.x1 > 0 && amt.x - i.x1 < 12);
  const centre = ((billWord ? billWord.x : amt.x) + amt.x1) / 2;
  const line = label => {
    const r = rowOf(label, half, 1e9, amt.y - 1);
    if (!r) return null;
    const v = P1.filter(i => rjIsNum(i.s) && Math.abs(rjMid(i) - centre) <= 6 * sc && Math.abs(i.y - r.y) <= near)
      .sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y))[0];
    return v ? rjNum(v.s) : null;
  };
  const L24 = {
    energyPrinted: line('Energy Charges'), fixed: line('Fixed Charges'), fuel: line('Fuel Surcharge'),
    demand: line('Demand surcharge'), powerFactor: line('Power factor'), unauthorised: line('Unathourized'),
    ctpt: line('CT/PT'), transformer: line('Transformer'), others: line('Others if any'), tod: line('TOD Surcharge'),
    voltageRebate: line('Voltage Rebate'), promptRebate: line('TOD Rebate/Prompt'),
    nigam: line('Total Nigam Dues'), duty: line('Electricity Duty'), wcc: line('Water Conservation'),
    urbanCess: line('Urban Cess'), otherDebit: line('Other Debit/Credit'), lock: line('Amount Adjusted'),
    total18: line('Total Amount (S.No'), arrears: line('Outstanding Amount'), solar: line('Amount of Solar Power'),
    scheme: line('Nishulk'), kisan: line('Kisan Mitra'), net: line('Net Payable Amount'),
    lps: line('LPS/DPS'), after: line('Total Payable After')
  };
  const unread = Object.keys(L24).filter(k => L24[k] == null);
  diag.lines = L24;
  if (unread.length) throw { code: 'RJ_NO_CHARGES', diag: { ...diag, unread } };
  /* Line 16 prints two figures, both off the column centre. */
  const tcsRow = rowOf('Tax collected', half, 1e9);
  const tcsItem = tcsRow && pick(tcsRow.y, centre - 45 * sc, centre, rjIsNum);
  const tcs = tcsItem ? rjNum(tcsItem.s) : 0;

  /* ---------- bi-directional meter ---------- */
  const hExp = meterHead.items.find(i => /^Export$/.test(i.s)), hImp = meterHead.items.find(i => /^Import$/.test(i.s));
  const gap = Math.abs(rjMid(hImp) - rjMid(hExp)) * 0.35;
  const cell = (y, head) => {
    const v = P1.filter(i => rjIsNum(i.s) && Math.abs(rjMid(i) - rjMid(head)) <= gap && Math.abs(i.y - y) <= near)
      .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
    return v ? rjNum(v.s) : null;
  };
  const kwhRows = rows.filter(r => r.y > meterHead.y && /\(i\) KWH/.test(text(r, 0, half)));
  const totRow = rowOf('Total Import/Export', 0, half, meterHead.y);
  if (!totRow || kwhRows.length < 3) throw { code: 'RJ_NO_READINGS', diag };
  const imp = cell(totRow.y, hImp), exp = cell(totRow.y, hExp);
  const impCurr = cell(kwhRows[0].y, hImp), expCurr = cell(kwhRows[0].y, hExp);
  const impPrev = cell(kwhRows[1].y, hImp), expPrev = cell(kwhRows[1].y, hExp);
  const left = (label, after) => {
    const r = rowOf(label, 0, half, after); if (!r) return null;
    const v = pick(r.y, 170 * sc, half, rjIsNum);
    return v ? rjNum(v.s) : null;
  };
  const mf = left('Multiplying Factor', meterHead.y);
  const gen = left('Net Generation KWH'), capacity = left('Installed Capacity'), dutyUnits = left('Total Consumption for ED');
  Object.assign(diag, { imp, exp, gen });
  if (imp == null || exp == null) throw { code: 'RJ_NO_READINGS', diag };

  /* ---------- header ---------- */
  const below = (label, re) => {
    const r = rows.find(q => q.items.length && text(q, 200 * sc, half).includes(label)); if (!r) return null;
    const v = P1.filter(i => i.x >= 230 * sc && i.x < half && i.y > r.y && i.y - r.y < 18 * sc && re.test(i.s)).sort((a, b) => a.y - b.y)[0];
    return v ? v.s : null;
  };
  const after = (label, re) => { const r = rowOf(label, half - 10 * sc, 1e9); const v = r && r.items.find(i => i.x >= half && re.test(i.s)); return v ? v.s : null; };
  const unitsStr = below('Net Billed', /^-?[\d,]+(\.\d+)?$/), dueStr = below('Due Date', /^\d{2}[-\/]/), ymStr = below('Bill Month', /^20\d{4}$/);
  const bp = parseFloat(after('Billing Period', /^\d+(\.\d+)?$/));
  const billDate = rjDMY(after('Bill Issue Date', /^\d{2}[-\/]\d{2}[-\/]\d{4}$/));
  const dates = P1.filter(i => i.x < half && i.y > basics.y && rjDMY(i.s));
  const readS = dates.find(i => i.x < 146 * sc), prevS = dates.find(i => i.x >= 146 * sc);
  Object.assign(diag, { units: unitsStr, billMonth: ymStr, period: bp });
  if (unitsStr == null || !ymStr || !(bp > 0) || !readS || !prevS) throw { code: 'RJ_NO_HEADER', diag };

  const readDate = rjDMY(readS.s), periodFrom = rjDMY(prevS.s);
  const days = Math.round((rjDate(readDate) - rjDate(periodFrom)) / 86400000);
  if (!(days > 0)) throw { code: 'RJ_NO_HEADER', diag };
  /* A reading is an instant: 01-05 to 01-06 is the 31 days of May. */
  const rd = rjDate(readDate), periodTo = rjFmt(new Date(rd.getFullYear(), rd.getMonth(), rd.getDate() - 1));
  /* The cycle is named for the month it consumed, as MP's is. JVVNL's
     "202606" is May's electricity, so history moves by the same amount. */
  const dm = dominantMonth(rjDate(periodFrom), rjDate(periodTo));
  const shift = dm.y * 12 + dm.mo - (+ymStr.slice(0, 4) * 12 + (+ymStr.slice(4)) - 1);

  const loadRow = rowOf('Sanctioned Load', 0, half);
  const loadItem = loadRow && pick(loadRow.y, 200 * sc, half, s => /^[\d.]+\(KW\)$/i.test(s));
  if (!loadItem) throw { code: 'RJ_NO_HEADER', diag };
  const areaRow = rowOf('Urban / Rural', 0, half), area = areaRow && pick(areaRow.y, 60 * sc, 146 * sc, s => /^[UR]$/.test(s));
  const offRow = rows.find(r => r.items.some(i => /^AEN/.test(i.s)));
  const aen = offRow && offRow.items.find(i => /^AEN/.test(i.s)), toll = offRow && offRow.items.find(i => i.s === 'TollFree');
  const office = aen ? text(offRow, aen.x, toll ? toll.x : half).replace(/^AEN[^_]*_([^_]*_)?/, '').replace(/_/g, ' ').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).trim() : '';
  /* The name runs straight into the address, and a relation marker is
     the only reliable place to cut. Without one, no name is shown. */
  const nameRow = rows.find(r => /Name & Address of.*(consumer:-|:)/.test(text(r, 0, 245 * sc)) && !/Office/.test(text(r, 0, 245 * sc)) && !/AEN/.test(text(r, 0, half)));
  let name = null;
  if (nameRow) {
    const blk = rows.filter(r => r.y >= nameRow.y && r.y < nameRow.y + 13 * Math.min(sc, 1.1)).map(r => text(r, 0, 245 * sc)).join(' ');
    const m = /(?:consumer:-|:)\s*(.*?)\s+(?:consumer\s+)?(?:[WSDC]\/O)\b/i.exec(blk);
    if (m) name = m[1].replace(/\bconsumer\b/ig, '').replace(/\s+/g, ' ').trim();
  }
  const kno = rows.map(r => text(r, 0, half)).filter(t => /K\. No\./.test(t)).map(t => (/\b\d{12}\b/.exec(t) || [])[0])[0];

  /* ---------- twelve-month history ---------- */
  const histHead = rows.find(r => r.items.filter(i => /^20\d{4}$/.test(i.s)).length >= 3);
  let hist = [];
  if (histHead) {
    const cols = histHead.items.filter(i => /^20\d{4}$/.test(i.s));
    const tol = cols.length > 1 ? Math.abs(rjMid(cols[1]) - rjMid(cols[0])) * 0.4 : 15 * sc;
    const series = label => {
      const r = rowOf(label, 0, half, histHead.y);
      return cols.map(c => { const v = r && r.items.find(i => rjIsNum(i.s) && Math.abs(rjMid(i) - rjMid(c)) <= tol); return v ? rjNum(v.s) : null; });
    };
    const g = series('Total Solar'), i = series('Total Import'), e = series('Total Export');
    hist = cols.map((c, k) => ({ m: rjShiftYM(c.s, shift), i: i[k], e: e[k], g: g[k] })).filter(h => h.i != null && h.e != null && h.g != null);
  }
  const blank = h => h.i === 0 && h.e === 0 && h.g === 0;
  /* Zeros at the old end are months before the connection existed. */
  while (hist.length && blank(hist[hist.length - 1])) hist.pop();
  /* Zeros next to this cycle were rolled into it. Zeros further back are
     months JVVNL billed two at a time, not a missed reading. */
  let lead = 0; while (lead < hist.length && blank(hist[lead])) lead++;
  const unbilledMonths = hist.slice(lead).filter(blank).map(h => h.m);

  /* ---------- last payment ---------- */
  const payments = [], payHead = rowOf('Last Bill Amount', half, 1e9) || rowOf('Last bill amount', half, 1e9);
  const payRow = payHead && rows.find(r => r.y > payHead.y && r.y < payHead.y + 26 * sc && r.items.some(i => i.x >= half && rjDMY(i.s)));
  if (payRow) {
    const t = payRow.items.filter(i => i.x >= half).map(i => i.s);     // last bill, its due date, paid, paid on
    if (t.length === 4 && rjIsNum(t[2]) && rjNum(t[2]) > 0 && rjDMY(t[3])) payments.push({ amount: rjNum(t[2]), date: rjDMY(t[3]) });
  }

  /* ---------- assemble ----------
     Lines 20 and 21 are printed positive in one layout and negative in
     the other; both always reduce the bill, so they are held as positive
     reductions and line 22's closure proves the reading. */
  const totalUnits = rjNum(unitsStr);
  const subsidy = rjR2(Math.abs(L24.scheme) + Math.abs(L24.kisan)), solarCredit = Math.abs(L24.solar);
  const charges = {
    energyPrinted: L24.energyPrinted, energy: L24.energyPrinted, fixed: L24.fixed, fuel: L24.fuel,
    otherNigam: rjSum([L24.demand, L24.powerFactor, L24.unauthorised, L24.ctpt, L24.transformer, L24.others, L24.tod, L24.voltageRebate, L24.promptRebate]),
    nigam: L24.nigam, duty: L24.duty, wcc: L24.wcc, urbanCess: L24.urbanCess, otherDebit: L24.otherDebit, tcs, lock: L24.lock,
    total18: L24.total18, arrears: L24.arrears, solarCredit, subsidy,
    /* this cycle alone: line 18 less lines 20 and 21 */
    current: rjSum([L24.total18, -solarCredit, -subsidy])
  };
  const regRow = rowOf('Rahat', half, 1e9);
  const bill = {
    id: 'RJ' + Date.now(), engine: 'rj',
    discom: 'JVVNL', discomName: 'JVVNL', state: 'Rajasthan',
    name: name || 'Your bill', cno: kno || '—', billNo: after('Bill No', /^\d{6,}$/) || '—',
    city: office || 'Jaipur', category, area: area ? area.s : null,
    kw: parseFloat(loadItem.s), capacity: capacity > 0 ? capacity : null,
    month: RJ_MON[dm.mo] + ' ' + dm.y, days, bp,
    imp, exp, gen, mf, impCurr, impPrev, expCurr, expPrev, dutyUnits,
    /* Only as much export as there was import to set against; the rest
       is paid for in money, not banked as units. */
    exportOffset: Math.min(imp, exp), surplus: Math.max(0, rjR2(exp - imp)), bankOpening: 0,
    billedUnits: totalUnits, adjusted: 0, totalUnits,
    /* Import the printed readings do not account for, which is what a
       mid-cycle meter change leaves behind. */
    unseenImport: impCurr != null && impPrev != null ? Math.max(0, rjR2(imp - (impCurr - impPrev) * (mf || 1))) : 0,
    payable: L24.net,
    terms: { billDate, dueDate: rjDMY(dueStr), readDate, periodFrom, periodTo,
      afterDue: L24.net > 0 ? L24.after : null, lateFee: L24.net > 0 ? L24.lps : null },
    payments, hist, continuity: true, unbilledMonths,
    /* whether, not what: the number itself identifies the customer */
    schemeRegistered: !!regRow && P1.some(i => i.x >= half && Math.abs(i.y - regRow.y) <= 12 * sc && /^MRC\/\d{4}\/\d+$/.test(i.s)),
    agreement: '—', yoy: { p: 0, c: totalUnits, label: RJ_MON[dm.mo] },
    charges, _diag: diag
  };
  bill.closures = closuresRJ(bill);
  diag.closures = bill.closures;
  const failed = ['nigam', 'total18', 'net', 'units'].filter(k => bill.closures[k] !== true);
  if (failed.length) throw { code: 'RJ_NO_CLOSURE', diag: { ...diag, failed } };
  return bill;
}

module.exports = { parseJVVNL, detectRajasthan };
