/* ============================================================
   MADHYA PRADESH BILL PARSER — MPCZ / MPEZ / MPWZ
   Turns positioned PDF text items into a structured bill object.

   All three MP DISCOMs print the same bill, label for label: the
   same wkhtmltopdf-rendered template, same footer build string.
   So this is one parser with a DISCOM label attached, not three.

   Two things about this template drive the whole design.

   1. The charge block's section letters are NOT fixed. Most bills
      print "E) Current Month Bill (E = A + B + C + D)", but a
      second, equally common variant prints
      "F) Current Month Bill (F = A + B + C + D - E)" and rebinds
      every letter under it: there B) *is* the electricity duty
      rather than a subtotal, the rebate block becomes D), and the
      government subsidy becomes E) and is SUBTRACTED rather than
      added. Hardcoding "E)" reads the wrong row on half the
      sample, and hardcoding "+ D" gets the subsidy's sign wrong.
      So the letters are not assumed at all: every "X) label value"
      definition is collected, the bill's own printed formula is
      parsed, and the formula is evaluated against those
      definitions. The bill states its arithmetic; we execute it.

   2. The reading table is full-width and right-aligned, so its
      values sit far past the charge block's gutter. Its columns
      are located from the bill's own "Particulars … Final
      Consumption" header and matched nearest-edge within a
      tolerance well under half the column spacing — the same
      discipline the MSEDCL parser needed after a wide tolerance
      let a neighbouring column win.
   ============================================================ */
const { closuresMP, energyOfMP } = require('../engine/tariff-mp.js');

const MP_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON3 = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

/* The gutter between the two charge columns. Left-column values are
   right-aligned by x=291 and right-column labels begin at x=304. */
const GUTTER = 300;

const mpIsNum = s => /^-?[\d,]+(\.\d{1,3})?$/.test(s) && /\d/.test(s);
const mpToNum = s => parseFloat(String(s).replace(/,/g, ''));
const mpR2 = v => Math.round(v * 100) / 100;

/* ---------- row grouping ----------
   Items arrive word-level, not line-level ("Energy charges" is two
   items), so everything works on rows: items sharing a y, left to right. */
function rowsOf(items, page) {
  const list = items.filter(i => i.p === page).slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const i of list) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(i.y - last.y) < 3.2) last.items.push(i);
    else rows.push({ y: i.y, items: [i] });
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x);
  return rows;
}
const textOf = (row, xmin, xmax) => !row ? '' : row.items
  .filter(i => i.x >= (xmin == null ? -1e9 : xmin) && i.x < (xmax == null ? 1e9 : xmax))
  .map(i => i.s).join(' ');

function rowWith(rows, label, xmin, xmax) {
  for (const r of rows) if (textOf(r, xmin, xmax).indexOf(label) === 0) return r;
  for (const r of rows) if (textOf(r, xmin, xmax).indexOf(label) >= 0) return r;
  return null;
}
/* The value for a label in the charge block: the last numeric token on
   that label's own side of the gutter. Charge labels never end in a
   number, so "last numeric on this side" is unambiguous. */
function valueOn(row, side) {
  if (!row) return null;
  const band = row.items.filter(i => side === 'L' ? i.x < GUTTER : i.x >= GUTTER);
  for (let k = band.length - 1; k >= 0; k--) if (mpIsNum(band[k].s)) return mpToNum(band[k].s);
  return null;
}
const numsOf = row => !row ? [] : row.items.filter(i => mpIsNum(i.s)).map(i => mpToNum(i.s));

function charge(rows, label, side) {
  return valueOn(rowWith(rows, label, side === 'L' ? null : GUTTER, side === 'L' ? GUTTER : null), side);
}

/* ---------- full-width table columns ----------
   Group a header row's words into columns on the x gaps between them,
   and return each column's right edge. Data cells in this template are
   right-aligned, so the right edge is the thing to match against. */
function columnEdges(headerRow) {
  if (!headerRow) return [];
  const its = headerRow.items;
  const edges = []; let cur = null;
  for (const i of its) {
    if (cur && i.x - cur.x1 <= 15) { cur.x1 = Math.max(cur.x1, i.x1); }
    else { cur = { x1: i.x1 }; edges.push(cur); }
  }
  return edges.map(e => e.x1);
}
/* Nearest numeric whose right edge matches a column, within a tolerance
   kept well under half the smallest column spacing (~100pt here), so a
   neighbouring column can never win. */
function cellAt(row, edges, idx, tol) {
  if (!row || edges[idx] == null) return null;
  const want = edges[idx], t = tol == null ? 14 : tol;
  const c = row.items.filter(i => mpIsNum(i.s) && Math.abs(i.x1 - want) <= t);
  if (!c.length) return null;
  c.sort((a, b) => Math.abs(a.x1 - want) - Math.abs(b.x1 - want));
  return mpToNum(c[0].s);
}

/* ---------- DISCOM identity ----------
   Three independent markers, all present in both the current and the
   older template. The CIN never changes, but MPEZ prints theirs with
   five digits where the others use six — their own bill is inconsistent
   — so matching requires two of three rather than trusting any one. */
const DISCOMS = [
  { code: 'MPWZ', name: 'MP Paschim Kshetra', marks: [/PASCHIM\s+KSHETRA/i, /SGC015121/, /23AADCM7397N1ZU/], city: 'Indore' },
  { code: 'MPCZ', name: 'MP Madhya Kshetra', marks: [/MADHYA\s+KSHETRA/i, /SGC015119/, /23AADCM6799G2Z4/], city: 'Bhopal' },
  { code: 'MPEZ', name: 'MP Poorv Kshetra', marks: [/POORV\s+KSHETRA/i, /SGC0?15120/, /23AADCM6175E2ZM/], city: 'Jabalpur' }
];
function detectDiscom(text) {
  let best = null;
  for (const d of DISCOMS) {
    const hits = d.marks.filter(m => m.test(text)).length;
    if (hits >= 2 && (!best || hits > best.hits)) best = { code: d.code, name: d.name, city: d.city, hits };
  }
  return best;
}

/* ---------- the bill's own printed arithmetic ----------
   Collect every "X) label  value" definition from both charge columns,
   then read the formulas the bill prints for its own totals. */
function sectionLetters(rows) {
  const out = {};
  for (const r of rows) {
    for (const side of ['L', 'R']) {
      const t = textOf(r, side === 'L' ? null : GUTTER, side === 'L' ? GUTTER : null);
      const m = t.match(/^([A-H])\)\s+([A-Za-z][^()]*?)(?:\s*\(|\s+-?[\d,]|$)/);
      if (!m) continue;
      const v = valueOn(r, side);
      if (v == null) continue;
      /* A letter defined on both sides would be ambiguous; first wins,
         and the formula check below would fail loudly if that were wrong. */
      if (out[m[1]] == null) out[m[1]] = { value: v, label: m[2].trim() };
    }
  }
  return out;
}
/* "F) Current Month Bill (F = A + B + C + D - E)" -> {letter:'F', terms:[['+','A'],...]} */
function printedFormula(rows, labelRe) {
  for (const r of rows) {
    const t = textOf(r, null, null);
    const m = t.match(new RegExp('([A-H])\\)\\s*' + labelRe + '\\s*\\(\\s*\\1\\s*=\\s*([A-H+\\-\\s]+?)\\)'));
    if (!m) continue;
    const terms = [];
    const re = /([+-])?\s*([A-H])/g; let g, first = true;
    while ((g = re.exec(m[2]))) { terms.push([g[1] || (first ? '+' : '+'), g[2]]); first = false; }
    if (terms.length) return { letter: m[1], terms };
  }
  return null;
}
function evalFormula(f, letters) {
  if (!f) return null;
  let t = 0;
  for (const [op, L] of f.terms) {
    if (!letters[L]) return null;
    t += (op === '-' ? -1 : 1) * letters[L].value;
  }
  return mpR2(t);
}

/* ---------- dates ---------- */
const MP_DMY = /^(\d{2})\/(\d{2})\/(\d{4})$/;
function parseSlash(s) {
  const m = MP_DMY.exec(s || ''); if (!m) return null;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  return isNaN(d) ? null : d;
}
const toDMY = d => d ? String(d.getDate()).padStart(2, '0') + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + d.getFullYear() : null;
const fromDMY = s => { const p = (s || '').split('-'); const d = new Date(+p[2], +p[1] - 1, +p[0]); return isNaN(d) ? null : d; };

/* The month a billing period actually falls in, by day count.

   MP's printed "BILL MONTH" cannot be used for this. It is the month
   the bill was RAISED, not the month that was consumed, so a bill read
   on the 1st covers the whole of the previous month while naming this
   one -- which is how a November bill came to be headed "Dec". Worse,
   it is not even consistent: two Paschim bills read on the same day
   (01/12/2026), both covering 1-30 November, print DEC-2026 and
   NOV-2026 respectively. A field that disagrees with itself on
   identical bills cannot label anything.

   MSEDCL already names the consumed month -- a Nagpur bill read in
   July is headed "Jun 2026" -- so deriving it here also makes the two
   engines agree rather than inventing a third convention.

   Majority of days rather than the month the period ends in: a cycle
   running 4 July to 4 August is 28 days of July and 4 of August, and
   calling it August would be worse than what we started with. Ties go
   to the later month, which is what makes the 360-day catch-up bill
   report the month it ends in rather than an arbitrary one. */
function dominantMonth(from, to) {
  if (!from || !to || to < from) return null;
  let y = from.getFullYear(), mo = from.getMonth(), best = null, bestN = -1;
  while (y < to.getFullYear() || (y === to.getFullYear() && mo <= to.getMonth())) {
    const lo = new Date(y, mo, 1) < from ? from : new Date(y, mo, 1);
    const hi = new Date(y, mo + 1, 0) > to ? to : new Date(y, mo + 1, 0);
    const n = Math.round((hi - lo) / 864e5) + 1;
    if (n > 0 && n >= bestN) { bestN = n; best = { y, mo }; }
    mo++; if (mo > 11) { mo = 0; y++; }
  }
  return best;
}
const ymOf = b => b ? b.y + '-' + String(b.mo + 1).padStart(2, '0') : null;

/* ============================================================ */
function parseMP(items) {
  const diag = {};
  const all = items.map(i => i.s).join(' ');

  const discom = detectDiscom(all);
  if (!discom) throw { code: 'NOT_MP', diag: { markers: 'no MP DISCOM identity found' } };
  diag.discom = discom.code;

  /* The older iText/Pentaho template ("… : Energy Bill") carries the same
     DISCOM identity but a completely different field layout, so every
     label below would miss. Reject it by name rather than failing field
     by field, so the message can name the format. */
  if (/:\s*Energy Bill/.test(all) || !/Billing Charges Information/.test(all)) {
    throw { code: 'MP_OLD_TEMPLATE', diag: { discom: discom.code, hint: 'pre-v19 Pentaho bill layout' } };
  }

  const pages = [...new Set(items.map(i => i.p))].sort((a, b) => a - b);
  const P1 = rowsOf(items, pages[0]);
  /* The charge block and reading table are normally on page 2, but a bill
     re-saved by another tool can repaginate. Find them by content. */
  const pageRows = pages.map(p => rowsOf(items, p));
  const chargePage = pageRows.find(rs => rowWith(rs, 'Billing Charges Information', null, null)) || pageRows[1] || P1;
  /* The reading table's header is not spelled the same on every bill: most
     print "Particulars | … | Final Consumption", but a re-saved variant
     drops the "Particulars" cell entirely and names the last column
     "Total Units". The three middle headers are common to all of them, so
     the table is located by those and its columns counted from the right
     — which lands on the same cells whether or not the leading cell
     exists. */
  const READ_HDR = /Current\s+Reading\s+Previous\s+Reading\s+M\.F\./;
  const readHeaderIn = rs => rs.find(r => READ_HDR.test(textOf(r, null, null)));
  const readPage = pageRows.find(rs => readHeaderIn(rs)) || chargePage;
  const histPage = pageRows.find(rs => rowWith(rs, 'CONSUMPTION HISTORY', null, null)) || [];

  /* ---------- identity & category ---------- */
  const catM = all.match(/\b(LV\d)\s*\(\s*(LV[\d.]+)\s*\)/);
  const cat = catM ? catM[2] : (all.match(/\b(LV\d|HV\d)\b/) || [])[1] || null;
  diag.category = cat;
  /* LV1 is MP's domestic light-and-fan category. LV2 non-domestic, LV5
     agricultural and any HV carry different duty and demand charges;
     rebuilding them with residential rates would produce a confident
     wrong answer. Same up-front rejection MSEDCL makes for LT-II. */
  if (!cat || !/^LV1/.test(cat)) throw { code: 'MP_NOT_RESIDENTIAL', diag };

  const cnoM = all.match(/CONSUMER NO[\s\S]{0,80}?\b(N?\d{9,10})\b/) || all.match(/\bN\d{9,10}\b/);
  const billNoM = all.match(/ELECTRICITY BILL NO:\s*(\d+)/);
  const monM = all.match(/BILL MONTH:\s*([A-Z]{3})-(\d{4})/);
  if (!monM) throw { code: 'MP_NO_MONTH', diag };
  /* The rest of the app treats bill.month as 'Aug 2026' and hist[].m as
     '2026-07' — util.js localises both by table lookup on exactly those
     shapes. Emitting MP's full month names instead silently produced
     "undefined ly 2026" in the history grid, so MP follows the shared
     contract rather than its own. */
  /* Provisional: the printed BILL MONTH. Replaced below by the month
     the period actually covers, once the reading dates are known. Kept
     as the starting value so a bill whose dates we cannot read still
     carries the DISCOM's own label rather than nothing. */
  let month = MP_MONTHS[MON3[monM[1]]].slice(0, 3) + ' ' + monM[2];

  const nameRow = rowWith(P1, 'CONSUMER NAME', null, null);
  const name = nameRow ? textOf(P1[P1.indexOf(nameRow) + 1], null, 250).trim() : '';

  /* Sanctioned load sits under a four-column header, not beside a label.
     Read it from the "N.NN KW" token so a neighbouring column (contract
     demand, also "KW") cannot be mistaken for it. */
  const loadHdr = rowWith(P1, 'SANCTIONED LOAD', null, null);
  let kw = null, netMeter = null;
  if (loadHdr) {
    const below = P1[P1.indexOf(loadHdr) + 1];
    const t = textOf(below, null, null);
    const kwM = t.match(/^\s*([\d.]+)\s*KW/);
    kw = kwM ? mpToNum(kwM[1]) : null;
    const tail = t.split(/KW/).pop();
    netMeter = /\bYes\b/.test(tail) ? true : /\bNo\b/.test(tail) ? false : null;
  }
  diag.kw = kw;

  const divRow = rowWith(P1, 'DIVISION NAME', null, null);
  const division = divRow ? textOf(P1[P1.indexOf(divRow) + 1], null, 150).trim() : '';

  /* ---------- reading block ----------
     Columns located from the bill's own header: Particulars, Current
     Reading, Previous Reading, M.F., Metered Units, Assessed Units,
     Final Consumption. */
  const hdr = readHeaderIn(readPage);
  const cols = columnEdges(hdr);
  /* Counted from the right so the optional leading "Particulars" cell
     cannot shift them: … Current, Previous, M.F., Metered, Assessed, Final. */
  const FINAL = cols.length - 1, METERED = cols.length - 3, MF = cols.length - 4, PREV = cols.length - 5, CURR = cols.length - 6;
  if (cols.length < 6) throw { code: 'MP_NO_READING_TABLE', diag: { ...diag, cols: cols.length } };

  /* Bound the register search to the reading table's own rows. The TOD
     block further down the page also has rows containing "IMPORT" and
     "EXPORT", and an unbounded label search finds those on any bill whose
     reading table lacks the pair — reporting a mangled reading table
     instead of "this connection is not solar". Exactly the unbounded
     "search in a direction" mistake the MSEDCL parser hit twice: the
     bound here is the bill's own next section heading. */
  const hdrIdx = readPage.indexOf(hdr);
  const tableRows = [];
  for (let k = hdrIdx + 1; k < readPage.length; k++) {
    if (/DETAILED BILL BREAKUP|Billing Charges Information|TOD DETAILS/.test(textOf(readPage[k], null, null))) break;
    tableRows.push(readPage[k]);
  }
  const impRow = rowWith(tableRows, 'IMPORT', null, GUTTER);
  const expRow = rowWith(tableRows, 'EXPORT', null, GUTTER);
  /* A bill with no IMPORT/EXPORT register pair is a plain single-register
     connection — not a net-metered solar one. That is not a parse failure
     and must not be reported as one: there is simply no solar on this
     account to explain. Seen on a real MPEZ bill in the sample. */
  if (!impRow && !expRow) {
    throw { code: 'MP_NOT_SOLAR', diag: { ...diag, hint: 'single-register meter, no import/export pair' } };
  }
  if (!impRow) throw { code: 'MP_NO_READING_TABLE', diag };
  const imp = cellAt(impRow, cols, FINAL);
  const exp = expRow ? (cellAt(expRow, cols, FINAL) || 0) : 0;
  const mf = cellAt(impRow, cols, MF);
  const impCurr = cellAt(impRow, cols, CURR), impPrev = cellAt(impRow, cols, PREV);
  const expCurr = expRow ? cellAt(expRow, cols, CURR) : null;
  const expPrev = expRow ? cellAt(expRow, cols, PREV) : null;
  /* An export register that did not move at all on a bill that has a solar
     plant means the customer was charged on their full import with no
     export credit whatsoever. On the one real bill showing this the read
     was "Manual" with P.F 0.00 and no TOD section at all, so the likeliest
     cause is the export side simply not being read — but that is a
     diagnosis to surface loudly, not a reason to reject the bill. */
  const exportStalled = expRow != null && expCurr != null && expPrev != null
    && expCurr === expPrev && exp === 0;
  diag.imp = imp; diag.exp = exp; diag.mf = mf;
  if (imp == null) throw { code: 'MP_NO_READING_TABLE', diag };

  const residRow = rowWith(tableRows, 'Residual Units Adjusted', null, null);
  const residual = residRow ? (cellAt(residRow, cols, FINAL) || 0) : 0;

  /* The Net row prints the figure twice when nothing was adjusted, and
     twice differently when it was: "Net 380.93 306.93". The one in the
     Final Consumption column is what the energy charge is computed on.
     Page 1's "Consumption" field shows the other, so anchoring there
     would overcharge every bill carrying a residual adjustment. */
  const netRow = rowWith(tableRows, 'Net', null, GUTTER);
  const totalUnits = netRow ? cellAt(netRow, cols, FINAL) : null;
  if (totalUnits == null) throw { code: 'MP_NO_NET_UNITS', diag };
  diag.totalUnits = totalUnits; diag.residual = residual;

  /* The plant block's header is wrapped over two printed lines --
     "CAPACITY UNITS" on one and "SOLAR PLANT CARRY FORWARD VNM / GNM"
     on the next -- so no single row ever contains "SOLAR PLANT
     CAPACITY". The old anchor matched nothing on any MP bill, which is
     why capacity silently fell back to sanctioned load and the banked
     balance always read as nought. It is not a visible failure: a bill
     printing 612.87 carried-forward units reported none.

     Anchor on CARRY FORWARD, which is unique to this block, and look
     both ways for the value row -- the value line sits above the header
     pair here, and assuming a direction is what broke it before. */
  const capRow = rowWith(readPage, 'CARRY FORWARD', null, null);
  let capacity = null, carryForward = null, vnmGnm = '';
  if (capRow) {
    const i = readPage.indexOf(capRow);
    for (const k of [-2, -1, 1, 2]) {
      const cand = readPage[i + k];
      if (!cand) continue;
      /* The value line is bare figures. The meter line one row further
         out also carries two plausible-looking numbers -- its power
         factor and demand -- and reading that one instead yields a
         "capacity" of 0.92 kW, so require the row to hold no words
         beyond the VNM/GNM marker before trusting it. */
      const t = textOf(cand, null, null).replace(/\b(VNM|GNM)\b|\//g, '').trim();
      if (/[A-Za-z]/.test(t)) continue;
      const n = numsOf(cand);
      /* A plausible rooftop capacity in kW and a non-negative balance. */
      if (n.length >= 2 && n[0] > 0 && n[0] < 1000 && n[1] >= 0) {
        capacity = n[0]; carryForward = n[1]; break;
      }
    }
    vnmGnm = (textOf(capRow, null, null).match(/\b(VNM|GNM)\b/) || [])[1] || '';
  }
  /* null means "not read" and never "none": a wrong nought here would
     tell a customer their banked units were gone. */
  diag.capacity = capacity; diag.carryForward = carryForward;

  const readRow = rowWith(readPage, 'METER S.NO.', null, null);
  const readDateStr = readRow ? (textOf(readPage[readPage.indexOf(readRow) + 1], null, null).match(/\d{2}\/\d{2}\/\d{4}/) || [])[0] : null;
  const readDate = parseSlash(readDateStr);

  /* ---------- charge block ---------- */
  const letters = sectionLetters(chargePage);
  const fCur = printedFormula(chargePage, 'Current Month Bill');
  const fNet = printedFormula(chargePage, 'Net Bill');
  diag.letters = Object.keys(letters).map(k => k + '=' + letters[k].value).join(',');
  diag.formula = fCur ? fCur.letter + '=' + fCur.terms.map(t => t[0] + t[1]).join('') : null;

  /* Named components, read by label — these keep their names whichever
     letter the bill happens to bind them to. */
  const energyPrinted = charge(chargePage, 'Energy charges', 'L');
  const fppas = charge(chargePage, 'Fuel & Power Purchase Adjustment Surcharge', 'L');
  const fixed = charge(chargePage, 'Fixed charges', 'L');
  const duty = charge(chargePage, 'Electricity Duty', 'L');
  const ccb = charge(chargePage, 'CCB Adjustment', 'L');
  const subsidyRow = rowWith(chargePage, 'Subsidy (M.P. Govt.)', GUTTER, null);
  const subsidyRaw = subsidyRow ? valueOn(subsidyRow, 'R') : 0;
  /* The subsidy is ADDED in the "E = A + B + C + D" variant and SUBTRACTED
     in the "F = A + B + C + D - E" one, so its sign comes from the bill's
     own formula, never from a constant. It is 0.00 on every bill sampled
     so far, which is exactly why a hardcoded sign would have gone
     unnoticed until the first bill that actually carries one. */
  const subsidyLetter = Object.keys(letters).find(k => /Subsidy/i.test(letters[k].label));
  const subsidyTerm = fCur && subsidyLetter ? fCur.terms.find(t => t[1] === subsidyLetter) : null;
  const subsidySign = subsidyTerm && subsidyTerm[0] === '-' ? -1 : 1;
  const subsidy = mpR2((subsidyRaw || 0) * subsidySign);

  /* Current month bill and net bill: whichever letter the bill's own
     formula names, falling back to the plain label when a variant
     prints "Net Bill" without a letter. */
  const current = fCur && letters[fCur.letter] ? letters[fCur.letter].value
    : charge(chargePage, 'Current Month Bill', 'R');
  const netBill = fNet && letters[fNet.letter] ? letters[fNet.letter].value
    : charge(chargePage, 'Net Bill', 'R');

  /* A) is the energy subtotal in both variants. The rebate subtotal is
     whichever letter is labelled "Sub Total" and sits after the duty. */
  const A = letters.A ? letters.A.value : charge(chargePage, 'A) Sub Total', 'L');
  const rebateLetter = Object.keys(letters).filter(k =>
    /Sub Total/i.test(letters[k].label) && k !== 'A' &&
    (!fNet || k !== fNet.terms.map(t => t[1]).slice(-1)[0])).pop();
  const rebates = letters.C && /Sub Total/i.test(letters.C.label) && !letters.D
    ? letters.C.value
    : (rebateLetter && letters[rebateLetter] ? letters[rebateLetter].value : charge(chargePage, 'C) Sub Total', 'L'));

  const principalArrear = charge(chargePage, 'Principal arrear', 'R');
  const cumulativeSurcharge = charge(chargePage, 'Cumulative surcharge', 'R');
  const asdArrear = charge(chargePage, 'ASD Arrear', 'R');
  const totalPayable = charge(chargePage, 'Total Amount Payable', 'R');
  const afterDue = charge(chargePage, 'Total Amount Payable After Due Date', 'R');

  /* Individual rebate/charge lines — they sum to the rebate subtotal, and
     they are what a customer actually asks about ("what is this ASD
     installment?"). */
  const reb = {
    penal: charge(chargePage, 'Penal Charge', 'L'),
    pfSurcharge: charge(chargePage, 'PF Surcharge / Incentive', 'L'),
    asdInstallment: charge(chargePage, 'ASD Installments', 'L'),
    todRebate: charge(chargePage, 'TOD Rebate / Surcharge', 'L'),
    sdInterest: charge(chargePage, 'Interest on Security Deposit', 'L'),
    loadFactor: charge(chargePage, 'Load Factor Incentive', 'L'),
    onlineRebate: charge(chargePage, 'Online Payment Rebate', 'L'),
    promptPayment: charge(chargePage, 'Prompt Payment Incentive', 'L'),
    wheeling: charge(chargePage, 'Wheeling Charge / Green Energy Charge', 'L')
  };

  if (current == null || A == null) {
    throw { code: 'MP_NO_CHARGE_BLOCK', diag: { ...diag, A, current } };
  }

  /* ---------- TOD windows ---------- */
  const TOD_LABEL = ['10 PM to 6 AM', '6 AM to 9 AM', '9 AM to 5 PM', '5 PM to 10 PM'];
  const tod = [];
  for (let k = 1; k <= 4; k++) {
    const row = rowWith(chargePage, 'TOD' + k + ' IMPORT', null, null);
    if (!row) continue;
    const n = numsOf(row);
    /* curr, prev, meterCons, assessed, final, net, amount */
    if (n.length < 6) continue;
    const t = { w: k, window: TOD_LABEL[k - 1], imp: n[4], net: n[5], amount: n.length > 6 ? n[6] : 0, exp: null };
    const idx = chargePage.indexOf(row);
    for (let j = idx + 1; j < Math.min(idx + 4, chargePage.length); j++) {
      if (/EXPORT/.test(textOf(chargePage[j], null, null))) {
        const e = numsOf(chargePage[j]);
        if (e.length >= 5) t.exp = e[4];
        break;
      }
    }
    if (t.exp == null) t.exp = mpR2((t.imp || 0) - (t.net || 0));
    tod.push(t);
  }

  /* ---------- payment history ---------- */
  const payments = [];
  for (const r of chargePage) {
    const m = textOf(r, null, null).match(/^([A-Z]{3}-\d{4})\s+([\d,]+)\s+(\S+)\s+(\d{2}\/\d{2}\/\d{4})\s+(\w+)/);
    if (m) payments.push({ month: m[1], amount: mpToNum(m[2]), ref: m[3], date: toDMY(parseSlash(m[4])), mode: m[5] });
  }

  /* ---------- consumption history ----------
     "Units" here is the difference of the IMPORT register, i.e. gross
     import for that month — not the net figure this bill is built on.
     Treating it as net would understate every past month and make this
     cycle look like a jump. Export and generation are not printed for
     past months at all, so historical consumption cannot be rebuilt. */
  const hist = [];
  for (const r of histPage) {
    const m = textOf(r, null, null).match(/^([A-Z]{3}-\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s+([\d,.]+)\s+([\d,.]+)\s+([\d,.]+)\s+([\d,.]+)/);
    if (!m) continue;
    hist.push({
      m: m[1].slice(4) + '-' + String(MON3[m[1].slice(0, 3)] + 1).padStart(2, '0'),
      i: mpToNum(m[4]), e: 0, g: 0,
      reading: mpToNum(m[3]), md: mpToNum(m[5]), pf: mpToNum(m[6]), date: toDMY(parseSlash(m[2]))
    });
  }
  /* Relabel each past row by the period it actually covers, for the
     same reason the current cycle is relabelled below. A row's period
     runs from the PREVIOUS reading to the day before its own, so the
     dates come from the row beneath it in the table (rows are newest
     first). The oldest row has nothing beneath it, so it falls back to
     the day before its own reading -- right for a monthly cycle, and
     the only row where we cannot do better.

     Both labels have to move together: relabelling just the current
     cycle would have left this bill's "Dec" column reading "Nov" while
     the column beside it still said "Nov" too. */
  for (let i = 0; i < hist.length; i++) {
    const own = fromDMY(hist[i].date);
    if (!own) continue;
    const end = new Date(own.getFullYear(), own.getMonth(), own.getDate() - 1);
    const start = (i + 1 < hist.length && fromDMY(hist[i + 1].date)) || end;
    const ym = ymOf(dominantMonth(start, end));
    if (ym) hist[i].m = ym;
    /* keep the dates too: the comparison table shows the period rather
       than leaning on the label */
    hist[i].from = toDMY(start); hist[i].to = toDMY(end);
  }

  /* Billing period. Naively this is "back to the previous bill's date",
     but MP does the same thing MSEDCL does: a month with no meter reading
     is still billed, at zero units, and the units then all land in
     whichever cycle the meter is finally read.

     One real bill in the sample shows the import register frozen at
     1433.82 across five consecutive months, then 3135 units arriving in a
     single August cycle. Taking that bill as a 31-day period put its
     implied generation at five times what the array can physically
     produce, which would have made every plausibility bound meaningless.

     So the period is measured back to the oldest consecutive unread
     month, and `continuity` records that this cycle is a catch-up —
     which is what suppresses month-on-month growth comparisons
     downstream. */
  const unread = [];
  for (const h of hist) { if (h.i === 0) unread.push(h); else break; }
  const periodStart = unread.length ? unread[unread.length - 1] : hist[0];
  let days = null;
  if (readDate && periodStart && periodStart.date) {
    const pd = fromDMY(periodStart.date);
    if (pd) days = Math.round((readDate - pd) / 86400000);
  }
  if (!(days > 0 && days < 800)) days = 30;

  /* The last day the meter actually measured, which is the day BEFORE
     the closing reading, not the reading date itself.

     A reading is an instant, not a day: a bill read on 01/10 and again
     on 01/11 covers the 31 days 1-31 October, and 1 November belongs to
     the next cycle. It falls that way round on a solar bill too -- a
     reading taken on the morning of the 1st is taken before most of
     that day's generation has happened.

     This matters because MP prints no generation figure, so we ask the
     customer for it, and showing them the closing reading date as the
     window end invites 32 days of generation against a 31-day bill --
     a systematic overstatement, always in the same direction, which
     then inflates the self-consumption figure built on it. */
  const periodTo = readDate
    ? toDMY(new Date(readDate.getFullYear(), readDate.getMonth(), readDate.getDate() - 1))
    : null;
  /* Now the dates are known, name the cycle after the month it
     consumed rather than the month the bill was raised. See
     dominantMonth. This is what stops a 1-30 November bill being
     headed "Dec", and it keeps MP consistent with MSEDCL. */
  const domMonth = dominantMonth(
    periodStart && periodStart.date ? fromDMY(periodStart.date) : null,
    periodTo ? fromDMY(periodTo) : null);
  if (domMonth) month = MP_MONTHS[domMonth.mo].slice(0, 3) + ' ' + domMonth.y;
  const continuity = unread.length === 0;
  diag.days = days; diag.unreadMonths = unread.map(h => h.m);

  const billDateRow = rowWith(P1, 'BILL DATE', null, null);
  const billDateStr = billDateRow
    ? (textOf(P1[P1.indexOf(billDateRow) + 1], null, null).match(/\d{2}\/\d{2}\/\d{4}/) || [])[0] : null;
  const dueRow = rowWith(P1, 'Due Date', null, null);
  const dueStr = dueRow
    ? (textOf(P1[P1.indexOf(dueRow) + 1], null, null).match(/\d{2}\/\d{2}\/\d{4}/) || [])[0] : null;

  const charges = {
    energyPrinted, fppas, fixed, A,
    duty, ccb, B: mpR2((duty || 0) + (ccb || 0)),
    rebates, subsidy, subsidyRaw, subsidySign,
    current, netBill, totalPayable, afterDue,
    principalArrear, cumulativeSurcharge, asdArrear,
    detail: reb,
    /* MSEDCL-shaped aliases the shared UI ledger reads. */
    energy: energyPrinted, other: 0,
    arrears: mpR2((principalArrear || 0) + (cumulativeSurcharge || 0) + (asdArrear || 0))
  };

  const bill = {
    id: 'MP' + Date.now(),
    /* Selects the MP reconstruction path in analyse(); bills without it
       take the original MSEDCL path unchanged. */
    engine: 'mp',
    discom: discom.code, discomName: discom.name, state: 'Madhya Pradesh',
    name: name || 'Your bill',
    cno: cnoM ? cnoM[1] || cnoM[0] : '—', billNo: billNoM ? billNoM[1] : '—',
    city: division || discom.city,
    category: cat, kw, netMeter, capacity, carryForward, vnmGnm,
    month, days, bp: 1,
    imp, exp, mf, residual, impCurr, impPrev, expCurr, expPrev, exportStalled,
    readType: readRow ? (textOf(readPage[readPage.indexOf(readRow) + 1], null, null).match(/\b(NORMAL|Manual|ASSESSED|LOCKED)\b/i) || [])[1] || null : null,
    /* No generation figure is printed anywhere on the current MP template.
       It is supplied separately (agent entry today, backend lookup later)
       and validated against the printed export before use — never guessed
       from capacity, which would invent the one number the diagnosis
       turns on. */
    gen: null,
    exportOffset: exp, bankOpening: carryForward,
    billedUnits: totalUnits, adjusted: residual, totalUnits,
    payable: Math.round(totalPayable != null ? totalPayable : (netBill != null ? netBill : current)),
    terms: { billDate: billDateStr ? toDMY(parseSlash(billDateStr)) : null, dueDate: dueStr ? toDMY(parseSlash(dueStr)) : null, readDate: readDateStr, periodFrom: periodStart && periodStart.date ? periodStart.date : null, periodTo },
    payments, tod, hist,
    continuity, unreadMonths: unread.map(h => h.m),
    agreement: '—',
    yoy: { p: 0, c: totalUnits, label: month.split(' ')[0] },
    charges,
    formula: diag.formula,
    _diag: diag
  };

  /* The bill's own formula, evaluated against its own section letters.
     This is the strongest check available here: it uses the arithmetic
     the bill states about itself rather than any assumption of ours. */
  const formulaTotal = evalFormula(fCur, letters);
  bill.formulaTotal = formulaTotal;

  /* Closure runs inside the parser, as it does for MSEDCL: a bill whose
     own printed identities do not hold has been misread somewhere, and
     must not reach the diagnosis engine wearing a confident face. */
  const cl = closuresMP(bill);
  if (formulaTotal != null) cl.formula = Math.abs(formulaTotal - current) <= 0.6;
  bill.closures = cl;
  bill._diag.closures = cl;
  const hard = ['A', 'E', 'units', 'formula'].filter(k => cl[k] === false);
  if (hard.length) {
    throw {
      code: 'MP_NO_CLOSURE',
      diag: { ...bill._diag, failed: hard, energyModelled: energyOfMP(totalUnits), current, A, rebates, subsidy }
    };
  }
  return bill;
}

module.exports = { parseMP, dominantMonth, detectDiscom, DISCOMS, MONTHS_EN: MP_MONTHS, columnEdges, cellAt, printedFormula, evalFormula, sectionLetters };
