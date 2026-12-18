/* ============================================================
   UTTAR PRADESH BILL PARSER — KESCO (Kanpur), MVVNL (Lucknow)

   All of Uttar Pradesh's DISCOMs print one UPPCL template. The page
   numbers its own tables, so each figure is looked for only inside the
   table that should hold it: "Energy Charges" appears in three of them.
   Tables run across page breaks, hence the single running height Y.

   Labels are matched on their English half. The Hindi half comes out of
   the PDF with its letters rearranged.
   ============================================================ */
const { closuresUP, upR2, upSum, upDays, upDate } = require('../engine/tariff-up.js');
const { dominantMonth } = require('./mp.js');

const UP_MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const UP_MON_NAME = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const upIsNum = s => /^-?[\d,]+(\.\d+)?$/.test(s);
const upIsDec = s => /^-?[\d,]+\.\d+$/.test(s);
const upNum = s => { const v = parseFloat(String(s).replace(/,/g, '')); return v === 0 ? 0 : v; };
/* 01-AUG-2026 -> 01-08-2026 */
const upDMY = s => { const m = /^(\d{2})-([A-Z]{3})-(\d{4})$/.exec(s || ''), k = m ? UP_MON.indexOf(m[2]) : -1; return k < 0 ? null : m[1] + '-' + String(k + 1).padStart(2, '0') + '-' + m[3]; };
const upPrevDay = s => { const d = upDate(s); d.setDate(d.getDate() - 1); return String(d.getDate()).padStart(2, '0') + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + d.getFullYear(); };
const UP_CITY = { KESCO: 'Kanpur', MVVNL: 'Lucknow' };
const UP_DATE = '(\\d{2}-[A-Z]{3}-\\d{4})';

/* On some layouts the company's name is a picture, so the division code
   is what identifies it: KESCO's all begin 501, and Lucknow's begin 302 or
   372 on every bill seen. MVVNL also serves other districts, with no bill
   to prove them on, so those stay with the DISCOMs we do not read. */
function detectUP(text) {
  if (!/uppcl/i.test(text)) return null;
  if (/Kanpur\s+Electricity\s+Supply/i.test(text) || /\(DIV501\d+\)/.test(text)) return 'KESCO';
  if (/\(DIV(302|372)\d+\)/.test(text)) return 'MVVNL';
  return 'OTHER';
}

/* `proved` exists so the sister DISCOMs' bills can be used as evidence
   by tests and tools; the app never passes it. */
function parseUP(items, proved) {
  const diag = {};
  const which = detectUP(items.map(i => i.s).join(' '));
  if (!which) throw { code: 'NOT_UP', diag };
  if (!(proved || Object.keys(UP_CITY)).includes(which)) throw { code: 'UP_SISTER_DISCOM', diag };

  const I = items.filter(i => i.s !== ':').map(i => ({ ...i, Y: i.p * 10000 + i.y })), rows = [];
  for (const i of I.slice().sort((a, b) => a.Y - b.Y || a.x - b.x)) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.Y - i.Y) < 1.6) last.items.push(i); else rows.push({ Y: i.Y, items: [i] });
  }
  rows.forEach(r => { r.items.sort((a, b) => a.x - b.x); r.text = r.items.map(i => i.s).join(' '); });

  /* ---------- tables ---------- */
  const tableAt = {};
  for (const r of rows) { const m = /\bTable (\d)\b/.exec(r.text); if (m && r.items[0].s === 'Table' && !tableAt[m[1]]) tableAt[m[1]] = r.Y; }
  if (!tableAt[1] || !tableAt[2]) throw { code: 'UP_OLD_LAYOUT', diag };
  const span = n => { const lo = tableAt[n]; return lo == null ? null : [lo, Math.min(...Object.values(tableAt).filter(y => y > lo), Infinity)]; };
  const within = n => { const s = span(n); return s ? rows.filter(r => r.Y > s[0] && r.Y < s[1]) : []; };

  /* ---------- header ---------- */
  const head = rows.filter(r => r.Y < tableAt[1]);
  const find = re => { for (const r of head) { const m = re.exec(r.text); if (m) return m; } return null; };
  /* label and value sit a few points apart in height, in two columns */
  const beside = (re, right, reach = 4.5) => {
    const r = head.find(q => re.test(q.items.filter(i => right ? i.x >= 305 : i.x < 305).map(i => i.s).join(' ')));
    if (!r) return null;
    const lo = right ? 440 : 120, hi = right ? 1e9 : 305;
    const v = I.filter(i => i.x >= lo && i.x < hi && Math.abs(i.Y - r.Y) <= reach);
    return v.sort((a, b) => Math.abs(a.Y - r.Y) < 1.6 === Math.abs(b.Y - r.Y) < 1.6 ? a.x - b.x : a.Y - b.Y).map(i => i.s).join(' ') || null;
  };
  const category = beside(/\/ Category/, true, 7);
  diag.category = category;
  if (!category) throw { code: 'UP_NO_HEADER', diag };
  if (!/^LMV-?1\b/.test(category)) throw { code: 'UP_NOT_DOMESTIC', diag };
  if (/PREPAID/.test(beside(/Connection Type/, true) || '')) throw { code: 'UP_PREPAID', diag };

  const dur = find(new RegExp('Bill Duration ' + UP_DATE + ' To ' + UP_DATE)), unit = find(/Net Billed Unit (-?[\d,.]+)/);
  const mon = find(/Bill Month ([A-Z]{3})-(\d{4})/), load = /^[\d.]+/.exec(beside(/Sanction Load/, true) || '');
  const bdem = /^[\d.]+/.exec(beside(/Billed Demand/, true) || ''), basis = (find(/Bill Basis (.+)$/) || [])[1] || null;
  const bdate = find(new RegExp('Bill Date ' + UP_DATE)), due = find(new RegExp('/ Due Date ' + UP_DATE));
  Object.assign(diag, { duration: dur && [dur[1], dur[2]], units: unit && unit[1], basis });
  /* checked first: a provisional bill can leave Billed Demand blank */
  if (basis && !/^Metered/i.test(basis)) throw { code: 'UP_NOT_METERED', diag };
  if (!dur || !unit || !mon || !load || !bdem || !basis) throw { code: 'UP_NO_HEADER', diag };
  const periodFrom = upDMY(dur[1]), readDate = upDMY(dur[2]), days = upDays(periodFrom, readDate);
  if (!(days > 0)) throw { code: 'UP_NO_HEADER', diag };

  /* ---------- a labelled amount inside one table ---------- */
  const amount = (n, label, right, ok) => {
    const s = span(n), r = within(n).find(q => q.items.filter(i => right ? i.x >= 296 : i.x < 272).map(i => i.s).join(' ').includes(label));
    if (!r) return null;
    const v = I.filter(i => i.Y > s[0] && i.Y < s[1] && (right ? i.x >= 500 : i.x >= 240 && i.x1 <= 308) && (ok || upIsDec)(i.s) && Math.abs(i.Y - r.Y) <= 4.5)
      .sort((a, b) => Math.abs(a.Y - r.Y) - Math.abs(b.Y - r.Y))[0];
    return v ? upNum(v.s) : null;
  };

  /* ---------- table 1: the bill ---------- */
  const T1 = {
    energy: amount(1, 'Energy Charges'), fixed: amount(1, 'Demand Charges'), minimum: amount(1, 'Minimum Charges'),
    duty: amount(1, 'Electricity Duty'), penalty: amount(1, 'Excess Demand Penalty'), lowPF: amount(1, 'PF Surcharge'),
    fuel: amount(1, 'FPPA Surcharge'), other: amount(1, 'Other Charges'),
    lpsc: amount(1, 'Current LPSC', true), current: amount(1, 'Current Bill Amount', true), subsidy: amount(1, 'Subsidy by Govt', true),
    arrear: amount(1, 'Arrear Amount', true), prevLpsc: amount(1, 'Previous LPSC', true), payable: amount(1, 'Payable Amount', true, upIsNum)
  };
  diag.lines = T1;
  const unread = Object.keys(T1).filter(k => T1[k] == null);
  if (unread.length) throw { code: 'UP_NO_CHARGES', diag: { ...diag, unread } };

  /* ---------- table 2: units and amount in each slab ---------- */
  const slabTable = [], t2 = within(2), cellIn = (r, lo, hi) => { const v = r && r.items.find(i => i.x >= lo && i.x1 <= hi && upIsDec(i.s)); return v ? upNum(v.s) : null; };
  t2.forEach((r, k) => {
    const slab = r.items.filter(i => i.x >= 135 && i.x1 <= 200).map(i => i.s).join(' ');
    if (!/^(\d+-\d+|Above \d+)$/.test(slab)) return;
    const up = t2.slice(0, k).reverse().find(q => /\bRate\b/.test(q.text)), down = t2.slice(k).find(q => /\bAmount\b/.test(q.text));
    slabTable.push({ slab, units: cellIn(r, 205, 245), gross: cellIn(up, 340, 378), cross: cellIn(up, 405, 440), net: cellIn(down, 540, 595) });
  });
  const pct = t2.map(r => /FPPA Surcharge rate .* is (-?[\d.]+) ?%/.exec(r.text)).find(Boolean);

  /* ---------- table 3: what "other charges" is made of ----------
     The bill marks with (-) the lines it subtracts. */
  const otherItems = [
    ['green', 'Green Energy', 0, 1], ['provisional', '/Provisional', 0, 1], ['tariff', '/Tariff', 0, 1], ['credit', '/Credit', 0, -1],
    ['debit', '/Debit', 0, 1], ['rebate', '/Rebate', 0, -1], ['installment', '/Installment', 0, 1], ['cable', 'Cable Cost', 0, 1],
    ['meter', 'Meter Charges', 0, 1], ['ltMetering', 'LT Metering', 0, 1], ['compensation', 'Compensation Amt', 1, -1],
    ['chequeBounce', 'Dishonor Cheque', 1, 1], ['chequeFee', 'Cheque Charge', 1, 1], ['depositInterest', 'on Security', 1, -1],
    ['deposit', '/Due Security', 1, 1], ['tds', '/TDS', 1, -1], ['advanceInterest', 'Advance Payment', 1, -1],
    ['dueRebate', 'rebate adjustment', 1, -1], ['ac', '/Charges for AC', 1, 1]
  ].map(([key, label, right, sign]) => ({ key, amount: upR2(sign * (amount(3, label, !!right) || 0)) })).filter(i => i.amount);

  /* ---------- table 7: meter readings ----------
     A meter replaced mid-cycle prints a set of rows for each meter. */
  const t7 = within(7), kind = r => { const t = r.items.find(i => i.x >= 86 && i.x < 120 && /^[A-Z-]+$/.test(i.s)); return t ? t.s : null; };
  const used = r => cellOf(r, 455, 530), cellOf = (r, lo, hi) => { const v = r.items.find(i => i.x >= lo && i.x1 <= hi && upIsNum(i.s)); return v ? upNum(v.s) : null; };
  const meter = k => t7.filter(r => kind(r) === k);
  const M = { imp: meter('KWH'), exp: meter('KWHE'), kw: meter('KW') };
  if (!M.imp.length) throw { code: 'UP_NO_READINGS', diag };
  if (!M.exp.length) throw { code: 'UP_NOT_SOLAR', diag };
  if ([...M.imp, ...M.exp].some(r => used(r) == null)) throw { code: 'UP_NO_READINGS', diag };
  const imp = upSum(M.imp.map(used)), exp = upSum(M.exp.map(used));
  const peaks = M.kw.map(used).filter(v => v != null), top = Math.max(0, ...peaks);
  /* 0.00 on a home that drew power means the peak was not captured */
  const peakKw = top > 0 || (peaks.length && !imp) ? top : null;
  const one = (list, lo, hi) => list.length === 1 ? cellOf(list[0], lo, hi) : null;
  /* value sits just above its label */
  const sur = label => {
    const r = t7.find(q => q.text.includes(label)); if (!r) return null;
    const lo = label === 'Opening Surplus' ? 250 : 480, v = I.filter(i => i.x >= lo && i.x < lo + 100 && upIsDec(i.s) && Math.abs(i.Y - r.Y) <= 7)[0];
    return v ? upNum(v.s) : null;
  };
  const opening = sur('Opening Surplus'), closing = sur('Closing Surplus');
  Object.assign(diag, { imp, exp, opening, closing });

  /* ---------- paying on time ---------- */
  const payHead = head.find(r => /Due Date Rebate/.test(r.text));
  const payCell = (lo, hi) => { const v = payHead && I.filter(i => i.Y > payHead.Y + 3 && i.Y < payHead.Y + 34 && i.x >= lo && i.x1 <= hi && upIsDec(i.s))[0]; return v ? upNum(v.s) : null; };
  const rebate = payCell(60, 170), promptAmount = payCell(240, 360);

  /* ---------- tables 5 and 6: last payment, last six months ---------- */
  const payments = [];
  for (const r of within(5)) {
    const d = r.items.find(i => upDMY(i.s)), v = r.items.find(i => i.x >= 180 && i.x < 290 && upIsDec(i.s));
    if (d && v && upNum(v.s) > 0) payments.push({ amount: upNum(v.s), date: upDMY(d.s) });
  }
  const ym = (y, m0) => { const k = y * 12 + m0; return Math.floor(k / 12) + '-' + String(k % 12 + 1).padStart(2, '0'); };
  /* The cycle is named for the month it consumed, as in the other states:
     KESCO's AUG-2026 covers 1 to 31 July. A cycle too short or too long
     to belong to one month keeps the bill's own label: a 202-day Lucknow
     bill was otherwise named after October, one month in seven. History
     moves with the label; behind a catch-up bill its rows are earlier
     monthly bills, each issued the month after the one it consumed. */
  const issued = +mon[2] * 12 + UP_MON.indexOf(mon[1]), periodTo = upPrevDay(readDate);
  const dm = days < 25 || days > 45 ? null : dominantMonth(upDate(periodFrom), upDate(periodTo)), named = dm ? dm.y * 12 + dm.mo : issued;
  const hist = within(6).map(r => {
    const m = r.items.map(i => /^([A-Z]{3})-(\d{4})$/.exec(i.s)).find(Boolean), n = r.items.filter(i => i.x > 200 && upIsDec(i.s));
    /* gross import and peak demand; past export and generation are not printed */
    return m && n.length === 2 ? { m: ym(+m[2], UP_MON.indexOf(m[1]) + (days > 45 ? -1 : named - issued)), i: upNum(n[1].s), e: null, g: null, kw: upNum(n[0].s) } : null;
  }).filter(Boolean);

  /* ---------- assemble ---------- */
  const kw = parseFloat(load[0]), totalUnits = upNum(unit[1]), bank = opening || 0;
  const rawName = beside(/\/ Name/, false), masked = !rawName || /\*|[A-Za-z]x[A-Z]|[A-Z]x\b/.test(rawName);
  const digits = re => { const m = find(re); return m ? m[1].replace(/\D/g, '') : '—'; };
  const acct = (beside(/Account/, false) || '').replace(/\D/g, '');
  const bill = {
    id: 'UP' + Date.now(), engine: 'up', discom: which, discomName: which, state: 'Uttar Pradesh',
    name: masked ? 'Your bill' : rawName.replace(/^(Mr|Mrs|Ms)\.s?\s*/, ''), cno: acct || '—', billNo: digits(/Bill N ?o ([\d-]{8,})/),
    city: UP_CITY[which], category, kw, capacity: null, billedKw: parseFloat(bdem[0]), peakKw,
    month: UP_MON_NAME[named % 12] + ' ' + Math.floor(named / 12), days, bp: days / 30,
    imp, exp, gen: null,
    impPrev: one(M.imp, 200, 265), impCurr: one(M.imp, 350, 398), expPrev: one(M.exp, 200, 265), expCurr: one(M.exp, 350, 398),
    exportStalled: exp === 0 && imp > 0,
    /* units before they are rounded; totalUnits is the billed figure */
    exportOffset: upR2(Math.min(imp, exp + bank)), billedUnits: upR2(Math.max(0, imp - exp - bank)),
    openingSurplus: opening, closingSurplus: closing, bankOpening: closing === 0 && totalUnits > 0 ? bank : 0,
    adjusted: 0, totalUnits, payable: T1.payable,
    slabTable, fuelPct: pct ? parseFloat(pct[1]) : null, otherItems,
    terms: { billDate: bdate ? upDMY(bdate[1]) : null, dueDate: due ? upDMY(due[1]) : null, readDate, periodFrom, periodTo,
      promptDate: rebate > 0 && due ? upDMY(due[1]) : null, promptAmount: rebate > 0 ? promptAmount : null, rebate: rebate > 0 ? rebate : null },
    payments, hist, continuity: true, agreement: '—', yoy: { p: 0, c: totalUnits, label: UP_MON_NAME[named % 12] },
    charges: { energyPrinted: T1.energy, energy: T1.energy, fixed: T1.fixed, minimum: T1.minimum, duty: T1.duty, penalty: T1.penalty,
      lowPF: T1.lowPF, fuel: T1.fuel, other: T1.other, lpsc: T1.lpsc, subsidy: T1.subsidy, current: T1.current, arrears: upSum([T1.arrear, T1.prevLpsc]) },
    _diag: diag
  };
  bill.closures = closuresUP(bill);
  diag.closures = bill.closures;
  const failed = ['current', 'payable', 'units', 'energy'].filter(k => bill.closures[k] !== true);
  if (failed.length) throw { code: 'UP_NO_CLOSURE', diag: { ...diag, failed } };
  return bill;
}

module.exports = { parseUP, detectUP };
