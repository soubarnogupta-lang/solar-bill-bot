/* Show what the parser sees: every text item on a bill, grouped into
   rows with x positions. Also reports duplicates and image-only PDFs.

     node tools/rows.js <folder>               list the bills
     node tools/rows.js <folder> <part-of-name>  print that bill's rows

   Output contains customer details. Never commit it. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const log = console.log; console.log = console.warn = () => {};
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
pdfjs.GlobalWorkerOptions.workerSrc = require.resolve('pdfjs-dist/legacy/build/pdf.worker.js');
const { extractItems } = require('../src/parsers/extract.js');
const [, , dir, want] = process.argv;
if (!dir) { log('usage: node tools/rows.js <folder> [part-of-name]'); process.exit(1); }
(async () => {
  const seen = {};
  for (const f of fs.readdirSync(dir).filter(f => /\.pdf$/i.test(f))) {
    if (want && !f.includes(want)) continue;
    const raw = fs.readFileSync(path.join(dir, f)), h = crypto.createHash('md5').update(raw).digest('hex');
    const items = await extractItems(new Uint8Array(raw), pdfjs).catch(e => { log(f, 'ERROR', e.code || e.message); return null; });
    if (!items) continue;
    if (!want) { log(f.padEnd(50), items.length < 40 ? 'NO TEXT LAYER' : items.length + ' items', seen[h] ? 'DUPLICATE of ' + seen[h] : ''); seen[h] = seen[h] || f; continue; }
    const rows = [];
    for (const i of items.slice().sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x)) {
      const l = rows[rows.length - 1];
      if (l && l.p === i.p && Math.abs(l.y - i.y) < 1.5) l.t.push(i); else rows.push({ p: i.p, y: i.y, t: [i] });
    }
    log('##', f);
    for (const r of rows) log('p' + r.p + ' y' + r.y.toFixed(0) + ': ' + r.t.sort((a, b) => a.x - b.x).map(i => '[' + i.x.toFixed(0) + '-' + i.x1.toFixed(0) + '] ' + i.s).join(' '));
  }
})();
