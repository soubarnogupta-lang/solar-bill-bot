const { yieldOf, YIELD_MAX, YIELD_MIN } = require('./tariff.js');
const { engineOf } = require('./engines.js');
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
/* The plant's own capacity where the bill prints it (MP does, as SOLAR
   PLANT CAPACITY), falling back to sanctioned load. Generation has to be
   judged against the array that produced it, not against the size of the
   grid connection — on the MP sample the two differ routinely (3.24 kWp
   on a 4 kW connection, 5.94 kWp on 6 kW). */
function capacityOf(b){ return b.capacity!=null ? b.capacity : b.kw; }

function genProvider(b){
  if(GENERATION_SOURCE==='backend'){
    /* replace with SSE-ID lookup against the SolarSquare backend */
    return {available:false};
  }
  /* Printed on the bill — MSEDCL prints a generation meter row. */
  if(b.gen!=null) return {available:true, source:'bill', current:b.gen, history:b.hist.map(h=>({m:h.m,g:h.g}))};

  /* Supplied for a bill that does not print generation at all (every
     current-template MP bill). The figure comes from the agent or the
     customer reading it off the SolarSquare App for this bill's own
     period, so unlike a printed figure it can be mistyped — and it is
     the single number the whole diagnosis turns on. Two bounds the bill
     itself supplies are therefore checked before it is used:

       - generation cannot be less than what was exported, since export
         is a subset of generation; and
       - generation cannot exceed what the array can physically produce
         over the billing period.

     Failing either, generation is treated as unavailable rather than
     believed. A wrong figure here would produce a confident, wrong
     explanation, which is worse than no explanation. */
  /* With the export meter unread, generation cannot be split into home use
     and grid, so a typed figure would claim all of it was used at home. */
  if(b.engine==='up' && b.exportStalled) return {available:false, reason:'export-not-read'};
  if(b.genManual!=null){
    const g=Number(b.genManual);
    if(!(g>=0)) return {available:false, rejected:'not-a-number', given:b.genManual};
    const floor=Math.round((b.exp||0)*100)/100;
    const kwp=capacityOf(b), ceil=(kwp>0&&b.days>0) ? Math.round(kwp*b.days*YIELD_MAX) : null;
    if(g+0.005<floor) return {available:false, rejected:'below-export', floor, given:g};
    if(ceil!=null && g>ceil)  return {available:false, rejected:'above-capacity', ceil, given:g};
    /* No historical generation: MP prints no past-month export or
       generation, so month-on-month generation comparisons are not
       available for these bills and must not be faked from this one. */
    return {available:true, source:'manual', current:g, history:[]};
  }
  return {available:false, reason:'not-printed-on-bill'};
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
  /* MP bills print their own component breakdown and their own total
     formula, so they reconstruct differently — see tariff-mp.js. Bills
     with no engine set are MSEDCL, which keeps the original path byte
     for byte. */
  a.recon = engineOf(b).reconstruct(b);
  a.capacity=capacityOf(b);

  /* Read failures downgrade confidence. Bill anomalies do not — a replaced meter
     is something to diagnose, not evidence that we misread the page. */
  const fails=[], notes=[];
  if(b.continuity===false) notes.push('Meter reading discontinuity — units span more than one period');
  if(b.charges){
    a.delta=Math.round((a.recon.total-b.charges.current)*100)/100;
    if(Math.abs(a.delta)>1) fails.push('Reconstruction differs from printed bill by ₹'+a.delta.toFixed(2));
  } else { a.delta=null; fails.push('Charge page not supplied — units verified, charge split cannot be'); }
  /* Compared with a tolerance rather than ===: MSEDCL prints whole units,
     but MP prints hundredths, and (397.25 - 207.79) is 189.46000000000004
     in binary floating point. An exact comparison failed every clean MP
     bill for a rounding error 14 decimal places down. */
  const identityOk = b.continuity===false
    || Math.abs((b.imp-b.exportOffset)-b.billedUnits)<=0.02
    || b.adjusted>0;
  if(!identityOk) fails.push('Unit identity does not close');
  a.confidence = fails.length===0 ? 'HIGH'
               : (!identityOk || (a.delta!==null && Math.abs(a.delta)>20)) ? 'LOW' : 'MEDIUM';
  a.fails=fails; a.notes=notes;

  if(G.available){
    a.yield=yieldOf(G.current,a.capacity,b.days);
    a.genPlausible=a.yield>0 && a.yield<=YIELD_MAX;
    if(a.genPlausible){
      /* two decimals: 1200+1296.49-485.13 is 2011.3600000000001 */
      a.consumption=Math.round((G.current+b.imp-b.exp)*100)/100;
      a.selfUse=Math.round((G.current-b.exp)*100)/100;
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
    const gh=h.filter(x=>{const y=yieldOf(x.g,a.capacity,30); return y>=YIELD_MIN&&y<=YIELD_MAX;});
    a.consMean3=gh.length?Math.round(gh.slice(0,3).reduce((s,x)=>s+(x.g+x.i-x.e),0)/Math.min(3,gh.length)):null;
    const yl=gh.map(x=>yieldOf(x.g,a.capacity,30)).sort((p,q)=>p-q);
    a.yieldMedian=yl.length?yl[Math.floor(yl.length/2)]:null;
  }
  /* Even a well-read baseline can be too small to carry a percentage: a
     move from 15 units to 486 is real, but "+3140%" tells a customer
     nothing they can act on and reads as a defect. The growth rules state
     a percentage only when the base can support one. */
  a.consBaselineOk = a.consMean3!=null && a.consMean3>=BASELINE_MIN_UNITS;
  /* Whether "in line with your recent months" may be said of the solar. */
  a.genInLine = !!(a.genPlausible && a.yieldMedian && a.yield>=.85*a.yieldMedian && a.yield<=1.15*a.yieldMedian);
  a.impBaselineOk  = a.impMean3!=null  && a.impMean3>=BASELINE_MIN_UNITS;
  /* unbilledMonths: blank because the DISCOM billed two months at a time,
     which is not a missed reading. Only Rajasthan sets it. */
  a.zeroMonths=b.hist.filter(x=>x.i===0&&x.e===0&&x.g===0&&!(b.unbilledMonths||[]).includes(x.m)).map(x=>x.m);
  a.pay=paymentSummary(b);
  a.dx=diagnose(a);
  a.prov=provenance(a);
  return a;
}

module.exports = { GENERATION_SOURCE, genProvider, capacityOf, analyse };
