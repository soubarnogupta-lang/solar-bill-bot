/*
 * Marathi coverage. MSEDCL is a Maharashtra DISCOM and its bills are
 * printed in Marathi, so this is the language most of its customers
 * actually read. The failure mode being guarded against is not a crash —
 * it's a half-translated page: English headings inside a Marathi letter,
 * or an English month in a Marathi sentence. Both look like a defect to
 * the customer and undermine everything else on the page.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { L } = require('../src/copy/index.js');
const { analyse } = require('../src/engine/analyse.js');
const { writeup } = require('../src/engine/writeup.js');
const { mLabel, niceDate, monthYear } = require('../src/util.js');

const LANGS = ['en', 'hi', 'mr'];

function bill(overrides){
  return {
    id:'TEST', name:'Test', cno:'000000000000', city:'Nagpur', kw:5, month:'Aug 2026', bp:1.0, days:30,
    imp:200, exp:150, gen:300, exportOffset:0, bankOpening:0,
    billedUnits:200, adjusted:0, totalUnits:200,
    payable:2315, facVintage:'A', continuity:true, agreement:'-', yoy:{p:0,c:200,label:'Aug'},
    charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:0, adj:0 },
    slabs:null, facTable:null,
    terms:{ billDate:'11-08-2026', dueDate:'01-09-2026', afterDue:2345, lateFee:30 },
    payments:[{ date:'20-07-2026', amount:2000 }],
    hist:[{m:'2026-07',i:200,e:400,g:700},{m:'2026-06',i:200,e:400,g:700},{m:'2026-05',i:200,e:400,g:700}],
    ...overrides,
  };
}

test('every UI string exists in all three languages', () => {
  const keys = Object.keys(L.en);
  for (const lang of LANGS) {
    const missing = keys.filter(k => !(k in L[lang]));
    assert.deepEqual(missing, [], `${lang} is missing: ${missing.join(', ')}`);
  }
});

test('the charge glossary has the same entries in every language', () => {
  for (const lang of LANGS) {
    assert.equal(L[lang].glossary.length, L.en.glossary.length, `${lang} glossary length differs`);
    L[lang].glossary.forEach((row, i) =>
      assert.equal(row.length, 3, `${lang} glossary row ${i} must be [term, native term, definition]`));
  }
});

test('every diagnosis rule carries a title and body in all three languages', () => {
  /* Exercised across several bill shapes so the conditional rules — meter
     change, retro adjustment, missing reads, zero payable — are actually
     built rather than skipped. */
  const shapes = [
    bill(),
    bill({ continuity:false, adjusted:900 }),
    bill({ gen:0, exp:0, hist:[{m:'2026-07',i:120,e:60,g:0}] }),
    bill({ payable:0 }),
    bill({ hist:[{m:'2026-07',i:0,e:0,g:0}, {m:'2026-06',i:200,e:400,g:700}] }),
    bill({ bp:1.3, days:39 }),
    bill({ bankOpening:15, exportOffset:165 }),
    bill({ charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:4307.10, adj:0 }, payable:6622,
           payments:[{ date:'18-02-2025', amount:5160 }] }),
  ];
  const seen = new Set();
  for (const b of shapes) {
    for (const d of analyse(b).dx) {
      seen.add(d.id);
      for (const lang of LANGS) {
        assert.ok(d[lang] && String(d[lang]).trim(), `${d.id} has no ${lang} body`);
        assert.ok(d[lang+'_t'] && String(d[lang+'_t']).trim(), `${d.id} has no ${lang} title`);
      }
    }
  }
  assert.ok(seen.size >= 10, `expected to exercise most rules, only saw ${seen.size}`);
});

test('provenance entries are translated, including the arithmetic shown beside them', () => {
  const p = analyse(bill({ slabs:[[100,3.96],[200,10.80],[200,15.03],[500,17.53],[Infinity,17.53]] })).prov;
  for (const row of [...p.bill, ...p.ours]) {
    for (const lang of LANGS) assert.ok(row[lang], `a ${lang} label is missing from the provenance model`);
  }
  for (const row of p.ours) {
    assert.ok(row.fromMr, `"${row.en}" shows its working in English but not Marathi`);
  }
});

test('the Marathi letter contains no English headings or month names', () => {
  const t = writeup(analyse(bill()), 'mr');
  for (const phrase of ['Dear Customer','Warm regards','WHAT YOUR BILL','HOW THE CHARGES','WHEN TO PAY','PLEASE NOTE','due by']) {
    assert.ok(!t.includes(phrase), `"${phrase}" leaked into the Marathi letter`);
  }
  assert.ok(!/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/.test(t),
    'an English month name in a Marathi sentence reads as a defect');
  assert.match(t, /प्रिय ग्राहक/);
  assert.match(t, /सादर/);
});

/*
 * The leak this guards against was found by eye, not by test: the
 * reason section of the Marathi letter was still picking between two
 * languages, so a whole English paragraph ("Electricity is not priced at
 * a flat rate…") sat inside it. Checking headings alone missed it —
 * so this checks the body prose.
 */
test('no English sentence survives anywhere in the Marathi letter', () => {
  const shapes = [
    bill(),
    bill({ bp:1.3, days:39 }),
    bill({ continuity:false, adjusted:900 }),
    bill({ charges:{ fixed:140, energy:1476, wheeling:320, fuel:60, duty:319.36, current:2315.36, arrears:4307.10, adj:0 }, payable:6622,
           payments:[{ date:'18-02-2025', amount:5160 }] }),
    bill({ gen:0, exp:0, hist:[{m:'2026-07',i:120,e:60,g:0}] }),
    bill({ slabs:null, charges:null }),
  ];
  /* Words common in the English copy that have no business appearing in a
     Marathi sentence. Unit symbols (kW, PDF, MSEDCL) are deliberately
     absent — those stay Latin in all three languages. */
  const giveaways = /\b(the|your|this|and|from|which|charge|units|rate|bill|payment|grid|solar)\b/i;
  for (const b of shapes) {
    const t = writeup(analyse(b), 'mr');
    const offenders = t.split('\n').filter(line => giveaways.test(line));
    assert.deepEqual(offenders, [], `English prose in the Marathi letter:\n  ${offenders.join('\n  ')}`);
  }
});

test('each language places the due date in its own word order', () => {
  const a = analyse(bill());
  const line = lang => writeup(a, lang).split('\n').find(l => /2,315|2,?315/.test(l) || /₹/.test(l) && /09\/2026/.test(l));
  assert.match(writeup(a,'en'), /due by 01\/09\/2026/, 'English takes a preposition before the date');
  assert.match(writeup(a,'hi'), /01\/09\/2026 तक देय/, 'Hindi takes a postposition after the date');
  assert.match(writeup(a,'mr'), /01\/09\/2026 पर्यंत देय/, 'Marathi takes a postposition after the date');
});

test('month helpers localise, and leave the stored English form alone', () => {
  assert.equal(mLabel('2026-07','en'), 'Jul 26');
  assert.equal(mLabel('2026-07','mr'), 'जुलै 26');
  assert.equal(niceDate('18-02-2025','mr'), '18 फेब्रु 2025');
  assert.equal(monthYear('Jun 2026','mr'), 'जून 2026');
  assert.equal(monthYear('Jun 2026','en'), 'Jun 2026');
  /* the bill object itself must keep the English short form — fixtures
     assert on it, and the parser writes it */
  assert.equal(bill().month, 'Aug 2026');
});

test('an unknown language falls back to English rather than rendering blank', () => {
  const a = analyse(bill());
  const t = writeup(a, 'xx');
  assert.match(t, /Dear Customer/, 'an unexpected language code must still produce a readable letter');
});
