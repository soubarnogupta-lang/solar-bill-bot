const { parseMSEDCL } = require('./msedcl.js');

/* ============================================================
   DISCOM REGISTRY — detect DISCOM, hand off to its parser.
   Only MSEDCL exists today; parseMSEDCL still does its own
   "is this even an MSEDCL bill" check and throws NOT_MSEDCL,
   so behaviour with a single entry is unchanged. Adding a new
   DISCOM means adding another {name, parse} entry here.
   ============================================================ */
const PARSERS = [
  { name:'MSEDCL', parse:parseMSEDCL },
];

function detectAndParse(items){
  let lastErr=null;
  for(const p of PARSERS){
    try{ return p.parse(items); }
    catch(e){ lastErr=e; }
  }
  throw lastErr || {code:'NOT_MSEDCL',diag:{}};
}

/* Full "read a bill" pipeline from extracted PDF items: reject a
   near-empty text layer (scanned PDFs) before handing off to a parser. */
function parseFromItems(items){
  if(items.length<40) throw {code:'NO_TEXT',diag:{textItems:items.length}};
  return detectAndParse(items);
}

module.exports = { PARSERS, detectAndParse, parseFromItems };
