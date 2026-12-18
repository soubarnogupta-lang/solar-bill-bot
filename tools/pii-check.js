/* Before committing or pushing: do any real customer names, consumer
   numbers or bill numbers appear in tracked or staged text, or in the
   history? Prints the bill and the kind of match, never the value.
     node tools/pii-check.js <folder> [more folders] */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const log = console.log; console.log = console.warn = () => {};
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
pdfjs.GlobalWorkerOptions.workerSrc = require.resolve('pdfjs-dist/legacy/build/pdf.worker.js');
const { extractItems } = require('../src/parsers/extract.js'), { parseFromItems } = require('../src/parsers/index.js');
const ROOT = path.join(__dirname, '..'), git = (...a) => execFileSync('git', a, { cwd: ROOT, maxBuffer: 1e9, encoding: 'utf8' });
const texts = { history: git('log', '-p', '--format=%B'), 'uncommitted changes': git('diff', 'HEAD') +
  git('ls-files', '-o', '--exclude-standard').split('\n').filter(Boolean).map(f => f + '\n' + fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n') };
for (const k in texts) texts[k] = texts[k].toLowerCase();
(async () => {
  let n = 0, hits = 0, unread = 0;
  for (const d of process.argv.slice(2)) for (const f of fs.readdirSync(d).filter(x => /\.pdf$/i.test(x))) {
    let b; try { b = parseFromItems(await extractItems(new Uint8Array(fs.readFileSync(path.join(d, f))), pdfjs)); } catch (e) { unread++; continue; }
    n++;
    const name = String(b.name || '').toLowerCase().replace(/^(mr|mrs|ms|shri|smt)\.?\s+/, '').trim();
    const ids = { 'consumer number': String(b.cno || ''), 'bill number': String(b.billNo || '') };
    for (const w in texts) {
      if (name.length > 6 && name !== 'your bill' && texts[w].includes(name)) { hits++; log(f, 'NAME in', w); }
      for (const k in ids) if (/^\d{8,}$/.test(ids[k]) && texts[w].includes(ids[k])) { hits++; log(f, k, 'in', w); }
    }
  }
  log(n + ' bills checked, ' + hits + ' match(es), ' + unread + ' could not be read so were NOT checked');
})();
