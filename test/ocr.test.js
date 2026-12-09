/*
 * The OCR adapter, which exists to put recognised words into the same
 * coordinate space extract.js produces.
 *
 * This is worth testing hard because getting it wrong is silent.
 * msedcl.js anchors on absolute positions — i.x>480, i.y>138 &&
 * i.y<246 — so coordinates that arrive in bitmap pixels instead of PDF
 * points do not throw. Every window simply misses, rows come back
 * empty, and the bill is rejected as an unfamiliar template. The bug
 * would look like "OCR does not work on this bill" rather than
 * "someone forgot to divide by the render scale".
 *
 * All data here is synthetic. Real bills are gitignored.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { fromRenderedPdf, fromPhoto, ocrQuality, collectWords, PAGE_W_PT, CONF_FLOOR } = require('../src/parsers/ocr.js');

/* one Tesseract-shaped word */
const w = (text, x0, y0, x1, y1, confidence = 95) => ({ text, confidence, bbox: { x0, y0, x1, y1 } });

/* a page in the flat shape some builds return */
const flat = words => ({ words });
/* and in the nested shape others return */
const nested = words => ({ blocks: [{ paragraphs: [{ lines: [{ words }] }] }] });

test('word boxes are read from either shape Tesseract returns', () => {
  const words = [w('Import', 10, 20, 60, 32)];
  assert.equal(collectWords(flat(words)).length, 1);
  assert.equal(collectWords(nested(words)).length, 1, 'nested blocks/paragraphs/lines were not walked');
  assert.deepEqual(collectWords(null), []);
});

test('a rendered page comes back in PDF points, not bitmap pixels', () => {
  const scale = 4;
  /* a word the parser would look for at x 480, y 138 */
  const page = flat([w('1,234.00', 480*scale, 138*scale, 540*scale, 150*scale)]);
  const [it] = fromRenderedPdf(page, { pageNo: 2, scale, viewportHeight: 842 });
  assert.equal(Math.round(it.x), 480, 'x is still in pixels — every column window would miss');
  assert.equal(Math.round(it.y), 138, 'y is still in pixels — every row band would miss');
  assert.equal(Math.round(it.x1), 540);
  assert.equal(it.p, 2);
  assert.equal(it.h, 842, 'h must stay the unscaled page height: i.y<i.h*0.45 depends on it');
});

test('y is measured from the top, the way extract.js reports it', () => {
  /* extract.js does y = vp.height - transform[5], flipping PDF's
     bottom-left origin. A canvas is already top-left, so the adapter
     must NOT flip again. If it did, the page would parse upside down:
     the charge table would be found where the meter table should be. */
  const scale = 2;
  const top = fromRenderedPdf(flat([w('TOP', 0, 10*scale, 40*scale, 22*scale)]), { pageNo: 1, scale, viewportHeight: 842 })[0];
  const bottom = fromRenderedPdf(flat([w('BOTTOM', 0, 800*scale, 60*scale, 812*scale)]), { pageNo: 1, scale, viewportHeight: 842 })[0];
  assert.ok(top.y < bottom.y, 'the token printed higher up must have the smaller y');
  assert.equal(Math.round(top.y), 10);
});

test('the adapter is the exact inverse of the render scale, at any scale', () => {
  /* The real guarantee: whatever scale the page was rasterised at, the
     items land where the PDF path would have put them. Checked across
     the range a phone and a laptop would plausibly use. */
  const truth = [
    { s: 'Import',   x: 72,  y: 118, x1: 112 },
    { s: 'Export',   x: 72,  y: 131, x1: 112 },
    { s: '1,059',    x: 486, y: 118, x1: 516 },
    { s: 'PAID',     x: 402, y: 690, x1: 430 },
  ];
  for (const scale of [1, 1.5, 2, 3, 4.17]) {
    const page = flat(truth.map(t => w(t.s, t.x*scale, t.y*scale, t.x1*scale, (t.y+11)*scale)));
    const items = fromRenderedPdf(page, { pageNo: 1, scale, viewportHeight: 842 });
    items.forEach((it, i) => {
      assert.ok(Math.abs(it.x - truth[i].x) < 0.01, `scale ${scale}: ${it.s} x drifted to ${it.x}`);
      assert.ok(Math.abs(it.y - truth[i].y) < 0.01, `scale ${scale}: ${it.s} y drifted to ${it.y}`);
      assert.ok(Math.abs(it.x1 - truth[i].x1) < 0.01, `scale ${scale}: ${it.s} x1 drifted to ${it.x1}`);
    });
  }
});

test('a scale that cannot be inverted is refused rather than guessed', () => {
  for (const scale of [0, -1, undefined, NaN]) {
    assert.throws(() => fromRenderedPdf(flat([w('x', 0, 0, 1, 1)]), { pageNo: 1, scale, viewportHeight: 842 }),
      e => e && e.code === 'OCR_BAD_SCALE', `scale ${scale} was accepted`);
  }
});

test('recognised text is never repaired, only passed through', () => {
  /* The tool's claim is that every figure traces to something printed.
     A substituted character is an invented reading, and it would be
     invisible: the bill would close, or not, on a number nobody
     printed. Misreadings are caught by the closure check downstream,
     which is a real check, not by rewriting them here. */
  const page = flat([w('Inport', 72, 118, 112, 130), w('l,O59', 486, 118, 516, 130), w('₹l40.OO', 486, 200, 540, 212)]);
  const got = fromRenderedPdf(page, { pageNo: 1, scale: 2, viewportHeight: 842 }).map(i => i.s);
  assert.deepEqual(got, ['Inport', 'l,O59', '₹l40.OO'], 'a character was silently substituted');
});

test('junk below the confidence floor is dropped, uncertain figures are not', () => {
  const page = flat([
    w('Import', 72, 118, 112, 130, 96),
    w('|', 5, 400, 7, 700, 12),          // a table rule read as punctuation
    w('1059', 486, 118, 516, 130, 52),   // uncertain, but a real reading
  ]);
  const got = fromRenderedPdf(page, { pageNo: 1, scale: 1, viewportHeight: 842 }).map(i => i.s);
  assert.ok(!got.includes('|'), 'frame junk survived');
  assert.ok(got.includes('1059'),
    'an uncertain figure was dropped — it must reach the parser and fail the closure check, not vanish');
  assert.ok(CONF_FLOOR < 70, 'the floor is for junk, not for second-guessing digits');
});

test('a word box holding more than one token is split the way a pdf.js run is', () => {
  /* extract.js apportions a run's width by character count. Column
     anchoring depends on that granularity, so the OCR path matches it
     rather than emitting one wide box spanning two columns. */
  const items = fromRenderedPdf(flat([w('642 units', 100, 200, 180, 212)]), { pageNo: 2, scale: 1, viewportHeight: 842 });
  assert.equal(items.length, 2);
  assert.deepEqual(items.map(i => i.s), ['642', 'units']);
  assert.ok(items[0].x < items[1].x, 'the split pieces are not in reading order');
  assert.ok(items[1].x1 <= 180.01, 'a split piece escaped the original box');
});

test('a photo is mapped by the detected page rectangle, not by its text', () => {
  /* The same bill photographed at two different distances must land in
     the same place, and that only works off the page edges. Measured
     on the fixtures: the printed text's right edge spreads 47pt across
     templates, so normalising on the text block instead would miss
     every ±5pt window in the parser. */
  const near = (a, b, t) => Math.abs(a - b) <= t;

  /* a word 25% across and 10% down the page, shot twice */
  const shot = (x, y, pageW, pageH) => ({
    page: flat([w('Import', x + 0.25*pageW, y + 0.10*pageH, x + 0.25*pageW + 60, y + 0.10*pageH + 24)]),
    opts: { pageNo: 1, imageWidth: 3000, imageHeight: 4000, pageRect: { x, y, width: pageW, height: pageH } },
  });

  const far  = shot(200, 300, 1600, 2200);
  const near_ = shot(80, 120, 2400, 3300);

  const a = fromPhoto(far.page, far.opts)[0];
  const b = fromPhoto(near_.page, near_.opts)[0];

  assert.ok(near(a.x, 0.25*PAGE_W_PT, 0.5), `landed at x ${a.x}, expected a quarter across the page`);
  assert.ok(near(a.x, b.x, 0.5), 'two photos of the same bill disagree on where the token is');
  assert.ok(near(a.y, b.y, 0.5), 'two photos of the same bill disagree on the row');
  assert.ok(near(a.h, b.h, 0.5), 'page height must come from the rectangle, not a fixed A4 assumption');
});

test('page height follows the detected rectangle, since these bills are not all A4', () => {
  /* The fixtures carry 792, 822 and 841pt page heights. i.y<i.h*0.45
     gates part of the parse, so a hardcoded 842 would shift that line
     on most bills. */
  const page = flat([w('x', 100, 100, 160, 124)]);
  const tall = fromPhoto(page, { pageNo: 1, imageWidth: 2000, imageHeight: 2800, pageRect: { x: 0, y: 0, width: 1000, height: 1414 } })[0];
  const squat = fromPhoto(page, { pageNo: 1, imageWidth: 2000, imageHeight: 2800, pageRect: { x: 0, y: 0, width: 1000, height: 1300 } })[0];
  assert.ok(tall.h > squat.h, 'both rectangles produced the same page height');
  assert.ok(Math.abs(tall.h - PAGE_W_PT * 1.414) < 1, `A4-shaped rectangle gave h ${tall.h}`);
});

test('a loose photo is refused rather than guessed at', () => {
  /* Without the page edges there is no sound mapping — see the two
     measured dead ends in ocr.js. Refusing sends the bill to a human,
     which is the existing behaviour; guessing would read it as an
     unfamiliar template and blame the bill. */
  assert.throws(() => fromPhoto(flat([w('Import', 100, 100, 160, 124)]),
    { pageNo: 1, imageWidth: 2000, imageHeight: 2828 }),
    e => e && e.code === 'OCR_NEEDS_RECTIFY');
  assert.throws(() => fromPhoto(flat([w('Import', 100, 100, 160, 124)]),
    { pageNo: 1, imageWidth: 2000, imageHeight: 2828, pageRect: { x: 0, y: 0, width: 0, height: 100 } }),
    e => e && e.code === 'OCR_NEEDS_RECTIFY', 'a degenerate rectangle divides by zero instead of failing');
});

test('a photo with no usable text is refused rather than returned empty', () => {
  assert.throws(() => fromPhoto(flat([]), { pageNo: 1, imageWidth: 2000, imageHeight: 2828 }),
    e => e && e.code === 'OCR_NO_TEXT');
});

test('quality is reported for the page, and kept out of the items', () => {
  const items = fromRenderedPdf(flat([
    w('Import', 72, 118, 112, 130, 98),
    w('1059', 486, 118, 516, 130, 61),
  ]), { pageNo: 1, scale: 1, viewportHeight: 842 });
  const q = ocrQuality(items);
  assert.equal(q.words, 2);
  assert.equal(q.mean, 79.5);
  assert.equal(q.weak, 1);
  assert.equal(ocrQuality([]).mean, null, 'an empty page must not report a confidence');
});
