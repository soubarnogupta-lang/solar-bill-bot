/*
 * Regression test for a real bill: a photo of an MSEDCL bill scanned
 * through Adobe Scan (a common way customers send bills). Unlike a pure
 * image scan (no text at all — see the DocScanner fixture, NO_TEXT), a
 * scanning app's own OCR produces *some* text, but with real character-
 * level errors (e.g. "Import" read as "Inport"), which broke exact-label
 * anchoring and surfaced as a confusing NO_METER_TABLE. Detected instead
 * via the PDF's Producer/Creator metadata (a blocklist of known scanning
 * apps — not a whitelist requiring MSEDCL's own signature, since a bill
 * re-saved via "print to PDF" from a browser has a different producer
 * too, but reads fine — see the MH2.pdf fixture, Producer: cairo/Firefox).
 * Uses a mock pdfjsLib (no real bill, no PII) so this stays in the repo.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { extractItems } = require('../src/parsers/extract.js');

function mockPdfjsLib(metadataInfo){
  return {
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 0,
        getMetadata: () => Promise.resolve({ info: metadataInfo }),
      }),
    }),
  };
}

test('rejects a bill scanned through Adobe Scan via its PDF metadata', async () => {
  const pdfjsLib = mockPdfjsLib({ Producer: 'Adobe Scan for Android 26.06.26', Creator: 'Adobe Scan for Android 26.06.26' });
  await assert.rejects(
    () => extractItems(new Uint8Array(), pdfjsLib),
    (e) => e && e.code === 'SCANNED_PHOTO',
    'a known scanning-app producer must fail as SCANNED_PHOTO'
  );
});

test('does not reject a bill printed to PDF from a browser (different producer, not a photo)', async () => {
  // matches the real MH2.pdf fixture's metadata (Producer: cairo, Creator: Mozilla Firefox)
  const pdfjsLib = mockPdfjsLib({ Producer: 'cairo 1.18.4 (https://cairographics.org)', Creator: 'Mozilla Firefox 152.0.3' });
  const items = await extractItems(new Uint8Array(), pdfjsLib);
  assert.deepEqual(items, [], 'an unrecognised producer must not be treated as a scanned photo');
});

test('does not reject a bill with no metadata at all', async () => {
  const pdfjsLib = mockPdfjsLib({});
  const items = await extractItems(new Uint8Array(), pdfjsLib);
  assert.deepEqual(items, [], 'missing metadata must not be treated as a rejection');
});
