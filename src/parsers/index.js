const { parseMSEDCL } = require('./msedcl.js');
const { parseMP, detectDiscom } = require('./mp.js');
const { parseJVVNL, detectRajasthan } = require('./jvvnl.js');
const { parseUP, detectUP } = require('./uppcl.js');

/* ============================================================
   DISCOM REGISTRY — identify the issuer, hand off to its parser.

   Each entry carries a cheap `claims` test alongside its parser.
   That matters more than it looks: a bill that is unmistakably
   MSEDCL but fails deep in parsing (NO_CLOSURE, say) produces a
   genuinely useful diagnosis, and a bare try-each loop would
   throw that away and report the LAST parser's "this isn't my
   bill" error instead. So when exactly one parser claims a bill,
   its error is the one that propagates.

   Adding a DISCOM means adding one {name, claims, parse} entry.
   ============================================================ */
const PARSERS = [
  {
    name: 'MSEDCL',
    claims: text => /MSEDCL|mahadiscom|MAHAVITARAN/i.test(text),
    parse: parseMSEDCL
  },
  {
    name: 'MP',
    claims: text => detectDiscom(text) != null,
    parse: parseMP
  },
  {
    /* Claims all three Rajasthan DISCOMs so an Ajmer or Jodhpur bill is
       named as such, rather than called unrecognisable. */
    name: 'JVVNL',
    claims: text => detectRajasthan(text) != null,
    parse: parseJVVNL
  },
  {
    /* Claims every Uttar Pradesh bill, for the same reason. */
    name: 'UP',
    claims: text => detectUP(text) != null,
    parse: items => parseUP(items)
  }
];

function detectAndParse(items) {
  const text = items.map(i => i.s).join(' ');
  const claimed = PARSERS.filter(p => p.claims(text));

  /* Exactly one issuer recognised: run only that parser and let its error
     through unchanged, so a real parse failure keeps its own diagnosis. */
  if (claimed.length === 1) return claimed[0].parse(items);

  /* Ambiguous or unrecognised: try everything, and report the most
     informative failure rather than whichever happened to come last.
     A parser that got far enough to reject the bill on its merits
     ("not residential", "no closure") tells us more than one that never
     recognised it at all. */
  const order = claimed.length ? claimed : PARSERS;
  const errs = [];
  for (const p of order) {
    try { return p.parse(items); }
    catch (e) { errs.push(e); }
  }
  const GENERIC = ['NOT_MSEDCL', 'NOT_MP', 'NOT_JVVNL', 'NOT_UP'];
  const specific = errs.find(e => e && e.code && GENERIC.indexOf(e.code) < 0);
  throw specific || errs[errs.length - 1] || { code: 'NOT_MSEDCL', diag: {} };
}

/* Full "read a bill" pipeline from extracted PDF items: reject a
   near-empty text layer (scanned PDFs) before handing off to a parser. */
function parseFromItems(items) {
  if (items.length < 40) throw { code: 'NO_TEXT', diag: { textItems: items.length } };
  return detectAndParse(items);
}

module.exports = { PARSERS, detectAndParse, parseFromItems };
