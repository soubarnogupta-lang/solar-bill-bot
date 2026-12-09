/* ============================================================
   OCR → ITEMS

   A second source for the token array extract.js produces, so a
   photographed or scanned bill can go through the same parser as a
   real PDF. Nothing downstream changes: the parser, the tariff
   engine and the diagnosis rules never learn where the tokens
   came from.

   THE WHOLE JOB HERE IS THE COORDINATE SPACE.

   msedcl.js is full of absolute positions — i.x>480, i.y>138 &&
   i.y<246, Math.abs(i.x-h.x)<40 — and every one of them is in PDF
   points at scale 1, which is what extract.js emits. OCR reports
   pixels of whatever bitmap it was handed. Hand those through
   unconverted and nothing throws: the anchors simply stop matching,
   rows come back empty, and the bill fails as NO_METER_TABLE as
   though the template were unfamiliar. So the conversion back to
   points is the contract, and it is what the tests here pin.

   What this deliberately does NOT do is repair text. No digit
   substitution, no "0 looks like O so it is probably a zero", no
   spell-correcting a label back onto an anchor. A repaired digit is
   an invented reading, and this tool's whole claim is that every
   figure traces to something printed. The guard against a misread
   is downstream and already exists: reconstruct() has to land on
   the bill's own printed total to ₹0.00, so a wrong digit fails to
   close and the bill goes to a human instead of producing a
   confident wrong answer.
   ============================================================ */

/* A4 at 72dpi, the page MSEDCL's own PDFs are drawn on. Used only to
   scale a loose photo, where there is no render scale to undo. */
const PAGE_W_PT = 595.28;

/* Tesseract reports 0-100 per word. The floor is deliberately low: the
   aim is to drop frame edges, thumbs and table rules that came back as
   punctuation, not to second-guess a digit. A genuinely uncertain
   figure should reach the parser and fail the closure check, which is
   a real check, rather than be silently dropped here, which would
   leave a row looking absent instead of wrong. */
const CONF_FLOOR = 40;

/* Tesseract nests word boxes under blocks/paragraphs/lines; different
   versions expose `words` at the top level or only inside the tree.
   Walk whatever shape arrived rather than depend on one. */
function collectWords(page){
  if(!page) return [];
  if(Array.isArray(page.words) && page.words.length) return page.words;
  const out=[];
  (function walk(n){
    if(!n || typeof n!=='object') return;
    if(Array.isArray(n.words)) out.push(...n.words);
    for(const k of ['blocks','paragraphs','lines','symbols']){
      if(Array.isArray(n[k])) n[k].forEach(walk);
    }
  })(page);
  return out;
}

/* pdf.js maps PDF points to pixels by exactly `scale`, and renders to a
   canvas whose origin is top-left. extract.js flips PDF's bottom-left
   origin to top-left too (y = vp.height - transform[5]), so an OCR y is
   already measured the same way round and only needs dividing. Getting
   this wrong is invisible: the page still parses, just upside down.  */
function fromRenderedPdf(page, { pageNo, scale, viewportHeight }){
  if(!(scale>0)) throw {code:'OCR_BAD_SCALE', diag:{scale}};
  return toItems(collectWords(page), 1/scale, 0, 0, pageNo, viewportHeight);
}

/* A photo has no render scale to undo: the bill is some unknown number
   of pixels wide, cropped and held at whatever angle. So the caller
   has to say where the page itself is in the image, in pixels, and
   this maps that rectangle onto the page.

   TWO SHORTCUTS WERE TRIED HERE AND BOTH ARE WRONG. Measured across
   the 25 PDF fixtures, which is why they are written down rather than
   left for someone to try again:

   1. Map the text's own bounding box onto the page. The left edge of
      the printed text is stable (3.5-5.1pt), but the right edge runs
      529.9-577.0 — 47pt of spread, because how far right a bill
      reaches is content, not geometry. Normalising on that span
      misplaces a token by up to 8%, against row and column windows of
      ±5pt. Everything would miss.

   2. Solve scale from two printed labels. Import.x is stable to 0.7pt
      across every fixture, but PAID.x spreads 30.8pt and the gap
      Consumption.x - Import.x spreads 9.8pt on a 163pt baseline. The
      spread grows with x: these templates are drawn at slightly
      different horizontal scales, so no pair of anchors fixes one.

   What is actually stable is the page, and in a photo the page edges
   are the thing that has to be found. Until there is a detection step
   in front of this, a loose photo is refused rather than guessed at —
   a wrong mapping does not announce itself, it just reads the bill as
   an unfamiliar template.

   Note this still only corrects scale and translation. A bill shot at
   an angle has no single scale factor; rectification has to happen on
   the image, before OCR. */
function fromPhoto(page, { pageNo, imageWidth, imageHeight, pageRect }){
  const words=collectWords(page).filter(usable);
  if(!words.length) throw {code:'OCR_NO_TEXT', diag:{imageWidth, imageHeight}};
  if(!pageRect || !(pageRect.width>0) || !(pageRect.height>0)){
    throw {code:'OCR_NEEDS_RECTIFY', diag:{imageWidth, imageHeight, words:words.length}};
  }
  /* The page's own aspect ratio decides its height in points; these
     bills are not all A4 (792, 822 and 841pt tall all appear in the
     fixtures), so it is derived rather than assumed. */
  const k = PAGE_W_PT / pageRect.width;
  const pageHeightPt = pageRect.height * k;
  return toItems(words, k, -pageRect.x*k, -pageRect.y*k, pageNo, pageHeightPt);
}

function usable(w){
  return w && w.bbox && typeof w.text==='string' && w.text.trim() &&
         (w.confidence==null || w.confidence>=CONF_FLOOR);
}

function toItems(words, k, offsetX, offsetY, pageNo, h){
  const items=[];
  for(const w of words){
    if(!usable(w)) continue;
    const b=w.bbox;
    const x=b.x0*k+offsetX, x1=b.x1*k+offsetX;
    /* Match extract.js: y is the token's own top edge in points. */
    const y=b.y0*k+offsetY;
    /* A word box can still contain spaces in some builds; split so
       column anchoring sees the same granularity the PDF path gives,
       apportioning the box by character count exactly as extract.js
       apportions a pdf.js run. */
    const raw=w.text;
    const parts=raw.split(/(\s+)/);
    if(parts.length===1){
      items.push({s:raw.trim(), x, x1, y, p:pageNo, h, conf:w.confidence});
      continue;
    }
    let off=0;
    const width=x1-x;
    for(const tok of parts){
      if(tok.trim()){
        const sx=x+(off/raw.length)*width, sw=(tok.length/raw.length)*width;
        items.push({s:tok, x:sx, x1:sx+sw, y, p:pageNo, h, conf:w.confidence});
      }
      off+=tok.length;
    }
  }
  return items;
}

/* What the UI needs to say honestly that this reading came off a
   picture, and how sure the character recognition was about it. Kept
   separate from the items so nothing in the parser can start making
   decisions on a confidence score. */
function ocrQuality(items){
  const confs=items.map(i=>i.conf).filter(c=>typeof c==='number');
  if(!confs.length) return {words:items.length, mean:null, weak:0};
  const mean=confs.reduce((a,b)=>a+b,0)/confs.length;
  return {
    words:items.length,
    mean:Math.round(mean*10)/10,
    weak:confs.filter(c=>c<70).length,
  };
}

module.exports = { fromRenderedPdf, fromPhoto, ocrQuality, collectWords, PAGE_W_PT, CONF_FLOOR };
