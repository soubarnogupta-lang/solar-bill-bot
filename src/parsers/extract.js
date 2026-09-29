/* ============================================================
   PDF TEXT EXTRACTION
   Thin layer over pdf.js: pulls positioned word tokens out of a
   PDF's text layer. Nothing DISCOM-specific lives here.

   In the browser this uses the globally-loaded window.pdfjsLib.
   For Node (tests, tooling) pass a pdf.js instance explicitly as
   the second argument — that's the only difference from the
   original inline version.
   ============================================================ */
async function extractItems(file, pdfjsLibOverride){
  const pdfjsLib = pdfjsLibOverride || (typeof window!=='undefined' ? window.pdfjsLib : undefined);
  if(!pdfjsLib) throw {code:'NO_PDFJS'};
  if(!pdfjsLibOverride){
    pdfjsLib.GlobalWorkerOptions.workerSrc=(window.__pdfjsBase||'')+'pdf.worker.min.js';
  }
  const data = file && typeof file.arrayBuffer==='function' ? await file.arrayBuffer() : file;
  const doc=await pdfjsLib.getDocument({data}).promise;

  /* A bill photographed through a scanning app gets OCR'd by that app,
     not read from the DISCOM's own PDF — the resulting text layer has
     real character-level errors (e.g. "Import" -> "Inport") that break
     exact-label anchoring, and there's no way to tell which numbers are
     trustworthy either. Detect known scanning-app signatures and fail
     clearly and early, rather than let it limp into a confusing
     NO_METER_TABLE (or worse, a wrong answer). This is a blocklist, not
     a whitelist requiring a known DISCOM signature — a bill re-saved via
     "print to PDF" from a browser (cairo/Firefox, seen on a real fixture)
     is a different producer too, but not a photo, and reads fine. */
  const meta = await doc.getMetadata().catch(()=>null);
  const producer = ((meta&&meta.info&&meta.info.Producer)||'')+' '+((meta&&meta.info&&meta.info.Creator)||'');
  if(/adobe scan|camscanner|microsoft lens|genius scan|tiny scanner|scanbot|notebloc|cam scanner/i.test(producer)){
    throw {code:'SCANNED_PHOTO', diag:{producer:producer.trim()}};
  }

  const items=[];
  for(let p=1;p<=doc.numPages;p++){
    const page=await doc.getPage(p), vp=page.getViewport({scale:1}), tc=await page.getTextContent();
    for(const it of tc.items){
      const raw=it.str||''; if(!raw.trim()) continue;
      const x0=it.transform[4], y=vp.height-it.transform[5], w=it.width||0;
      /* pdf.js emits whole runs; split into words so column anchoring works */
      let off=0;
      for(const tok of raw.split(/(\s+)/)){
        if(tok.trim()){
          const sx=x0+(off/raw.length)*w, sw=(tok.length/raw.length)*w;
          items.push({s:tok, x:sx, x1:sx+sw, y, p, h:vp.height});
        }
        off+=tok.length;
      }
    }
  }
  return items;
}

module.exports = { extractItems };
