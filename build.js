#!/usr/bin/env node
/*
 * Builds dist/index.html: one self-contained file, no backend, no bundler.
 *
 * src/*.js modules are plain CommonJS (so `npm test` can `require()` them
 * individually). This script concatenates them, in dependency order, into
 * the single inline <script> the original monolith had. Two line shapes
 * are CommonJS-only and get stripped so the result is exactly the kind of
 * global-scope script the app always shipped as:
 *   const { a, b } = require('./x.js');   <- one line, dropped
 *   module.exports = { a, b };            <- one line, dropped
 * Everything else is copied verbatim. Keep every require/module.exports
 * statement on a single line or this stripping will miss it.
 */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist', 'index.html');

// Dependency order: a file may only reference names defined earlier here
// (function declarations are hoisted, so this mostly matters for the
// top-level L/FAIL_COPY consts and app.js's init calls, which must run
// last).
const MANIFEST = [
  'util.js',
  'engine/tariff.js',
  'engine/tariff-mp.js',
  'engine/tariff-rj.js',
  'engine/tariff-up.js',
  'engine/engines.js',
  'copy/rj.js',
  'copy/up.js',
  'engine/diagnose.js',
  'engine/provenance.js',
  'engine/writeup.js',
  'engine/remark.js',
  'engine/analyse.js',
  'parsers/extract.js',
  'parsers/msedcl.js',
  'parsers/mp.js',
  'parsers/jvvnl.js',
  'parsers/uppcl.js',
  'parsers/index.js',
  'copy/en.js',
  'copy/hi.js',
  'copy/mr.js',
  'copy/index.js',
  'copy/fail.js',
  'ui/state.js',
  'ui/dom.js',
  'ui/render.js',
  'ui/app.js',
];

const REQUIRE_LINE = /^\s*const\s+.+=\s*require\(.*\)\s*;?\s*$/;
const EXPORTS_LINE = /^\s*module\.exports\s*=.*;?\s*$/;

function stripCJS(src, file){
  return src.split('\n').filter(line=>{
    if(REQUIRE_LINE.test(line)) return false;
    if(EXPORTS_LINE.test(line)) return false;
    return true;
  }).join('\n');
}

function build(){
  const template = fs.readFileSync(path.join(SRC, 'template.html'), 'utf8');
  if(!template.includes('/*BUILD:APP_JS*/')){
    throw new Error('template.html is missing the /*BUILD:APP_JS*/ placeholder');
  }

  const chunks = MANIFEST.map(rel=>{
    const full = path.join(SRC, rel);
    const src = fs.readFileSync(full, 'utf8');
    return `/* ---- src/${rel} ---- */\n` + stripCJS(src, rel).trim();
  });

  const appJs = chunks.join('\n\n');
  const html = template.replace('/*BUILD:APP_JS*/', appJs);

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, html);
  console.log(`Built ${path.relative(ROOT, OUT)} (${(html.length/1024).toFixed(1)} KB)`);
}

build();
