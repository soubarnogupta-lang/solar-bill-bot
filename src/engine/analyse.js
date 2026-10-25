const { reconstruct, yieldOf, YIELD_MAX, YIELD_MIN } = require('./tariff.js');
const { diagnose } = require('./diagnose.js');
const { provenance } = require('./provenance.js');

/* ============================================================
   CONFIG
   ============================================================ */
const GENERATION_SOURCE='bill';   // 'bill' | 'backend' — see handover note 2

/* Smallest monthly baseline that can carry a percentage. Any grid-connected
   home clears this in a normal month; below it the arithmetic is noise and
   the output reads as a defect rather than a finding. */
const BASELINE_MIN_UNITS=30;

/* ============================================================
   GENERATION PROVIDER — the single seam for backend integration
   ============================================================ */
function genProvider(b){
  if(GENERATION_SOURCE==='backend'){
    /* replace with SSE-ID lookup against the SolarSquare backend */
    return {available:false};
  }
  if(b.gen==null) return {available:false};
  return {available:true, current:b.gen, history:b.hist.map(h=>({m:h.m,g:h.g}))};
}

/* ============================================================
   PAYMENT HISTORY — when money actually came in.

   A bill can read as unexplainably high purely because earlier bills
   went unpaid. This cycle's own figures can't show that; the payment
   rows can. Everything here is derived from dates printed on the bill,
   measured against the bill's own date rather than today's — the same
   bill must explain itself the same way whenever it's opened.
   ============================================================ */
const DMY=/^(\d{2})-(\d{2})-(\d{4})$/;
function parseDMY(s){
  const m=DMY.exec(s||''); if(!m) return null;
  const d=new Date(+m[3], +m[2]-1, +m[1]);
  return isNaN(d) ? null : d;
}
function paymentSummary(b){
  const rows=(b.payments||[]).map(p=>({...p, d:parseDMY(p.date)})).filter(p=>p.d);
  if(!rows.length) return {available:false, rows:[]};
  rows.sort((x,y)=>y.d-x.d);                      // most recent first
  const last=rows[0];
  /* Measure against the bill's own date so the explanation doesn't drift
     as the bill ages. Fall back to the reading date, then the due date. */
  const ref=parseDMY(b.terms&&b.terms.billDate) || parseDMY(b.terms&&b.terms.dueDate);
  const monthsSince = ref ? Math.max(0, Math.round((ref-last.d)/(30.44*86400000))) : null;
  const total=Math.round(rows.reduce((s,p)=>s+p.amount,0));
  return {available:true, rows, last, monthsSince, total, count:rows.length};
}

/* ============================================================
   ANALYSIS
   ============================================================ */
function analyse(b){
  const G=genProvider(b), a={bill:b,gen:G};
  a.billedUnits=b.billedUnits; a.adjusted=b.adjusted; a.totalUnits=b.totalUnits;
  a.recon=reconstruct(b);

  /* Read failures downgrade confidence. Bill anomalies do not — a replaced meter
     is something to diagnose, not evidence that we misread the page. */
  const fails=[], notes=[];
  if(b.continuity===false) notes.push('Meter reading discontinuity — units span more than one period');
  if(b.charges){
    a.delta=Math.round((a.recon.total-b.charges.current)*100)/100;
    if(Math.abs(a.delta)>1) fails.push('Reconstruction differs from printed bill by ₹'+a.delta.toFixed(2));
  } else { a.delta=null; fails.push('Charge page not supplied — units verified, charge split cannot be'); }
  const identityOk = b.continuity===false || (b.imp-b.exportOffset)===b.billedUnits || b.adjusted>0;
  if(!identityOk) fails.push('Unit identity does not close');
  a.confidence = fails.length===0 ? 'HIGH'
               : (!identityOk || (a.delta!==null && Math.abs(a.delta)>20)) ? 'LOW' : 'MEDIUM';
  a.fails=fails; a.notes=notes;

  if(G.available){
    a.yield=yieldOf(G.current,b.kw,b.days);
    a.genPlausible=a.yield>0 && a.yield<=YIELD_MAX;
    if(a.genPlausible){
      a.consumption=G.current+b.imp-b.exp;
      a.selfUse=G.current-b.exp;
    }
  }

  const h=b.hist.filter(x=>!(x.i===0&&x.e===0&&x.g===0));
  a.prev=b.hist[0]||null;
  const l3=h.slice(0,3);
  a.impMean3=l3.length?Math.round(l3.reduce((s,x)=>s+x.i,0)/l3.length):null;
  if(a.genPlausible){
    /* A month below YIELD_MIN is a meter that wasn't read or a plant not
       yet running — real for diagnosing that month, useless as something
       to measure this one against. Including such months is what produced
       "up 3140% against a recent average of 15". */
    const gh=h.filter(x=>{const y=yieldOf(x.g,b.kw,30); return y>=YIELD_MIN&&y<=YIELD_MAX;});
    a.consMean3=gh.length?Math.round(gh.slice(0,3).reduce((s,x)=>s+(x.g+x.i-x.e),0)/Math.min(3,gh.length)):null;
    const yl=gh.map(x=>yieldOf(x.g,b.kw,30)).sort((p,q)=>p-q);
    a.yieldMedian=yl.length?yl[Math.floor(yl.length/2)]:null;
  }
  /* Even a well-read baseline can be too small to carry a percentage: a
     move from 15 units to 486 is real, but "+3140%" tells a customer
     nothing they can act on and reads as a defect. The growth rules state
     a percentage only when the base can support one. */
  a.consBaselineOk = a.consMean3!=null && a.consMean3>=BASELINE_MIN_UNITS;
  a.impBaselineOk  = a.impMean3!=null  && a.impMean3>=BASELINE_MIN_UNITS;
  a.zeroMonths=b.hist.filter(x=>x.i===0&&x.e===0&&x.g===0).map(x=>x.m);
  a.pay=paymentSummary(b);
  a.dx=diagnose(a);
  a.prov=provenance(a);
  return a;
}

module.exports = { GENERATION_SOURCE, genProvider, analyse };
