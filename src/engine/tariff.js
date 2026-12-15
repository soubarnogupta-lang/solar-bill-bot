/* ============================================================
   TARIFF ENGINE — MSEDCL LT-I Residential
   Slab boundaries scale with the bill-period factor.
   ============================================================ */
const SLABS=[[100,3.96],[200,10.80],[200,15.03],[500,17.53],[Infinity,17.53]];
const FAC_A=[[100,.200],[200,.400],[200,.550],[500,.600],[Infinity,.600]];
const FAC_B=[[100,.150],[200,.250],[200,.350],[500,.400],[Infinity,.400]];
const WHEEL=1.60, FIXED=140, DUTY=.16, YIELD_MAX=6.5;
/* Floor for treating a past month as a usable comparison baseline. A real
   plant, even a shaded or underperforming one, clears this comfortably —
   typical months run 3-5. A whole month below it is a meter that wasn't
   read or a plant that wasn't yet running, and averaging against it
   produces nonsense: one real bill compared 486 units against a 15-unit
   "recent average" built from a single 1-unit month and reported +3140%.
   This governs only what counts as a baseline; diagnosing a low or
   missing reading on the current cycle is handled separately. */
const YIELD_MIN=0.5;

/* Electricity duty is levied on units supplied, so a bill with no billed
   units carries none: a net exporter whose export offset cancelled their
   whole import is charged the fixed charge and nothing else, and MSEDCL
   prints the duty line as 0.00. Charging 16% of the fixed charge there
   (₹22.40 on a ₹140 connection) put our rebuild ₹22.40 above the bill's
   own printed total, so the bill could never close and went to a human
   instead — seen on two real bills before this was modelled. */
function dutyOf(units,fixed,energy,wheeling,fuel){
  if(!(units>0)) return 0;
  return Math.round((fixed+energy+wheeling+fuel)*DUTY*100)/100;
}

function telescopic(units,slabs,bp){
  let rem=units,tot=0;
  for(const [w,r] of slabs){ const take=Math.min(rem, w===Infinity?rem:w*bp); if(take<=0) break; tot+=take*r; rem-=take; }
  return Math.round(tot*100)/100;
}
/* Bills parsed off a real PDF may carry the FAC table actually printed on
   them (b.facTable) rather than one of our two hardcoded reference
   vintages — MSEDCL revises this periodically and a third (or fourth)
   table showing up is expected, not a bug. Sample/demo bills only ever
   set facVintage, so this falls back exactly as before for those. */
function facOf(b){ return b.facTable || (b.facVintage==='A'?FAC_A:FAC_B); }
/* Same story again for the energy slab rates themselves. MSEDCL revises
   these at every tariff order, so a bill carries the table actually
   printed on it (b.slabs) whenever the parser could read it. SLABS is
   only the fallback for demo bills and for bills whose slab row we
   couldn't read. */
function slabsOf(b){ return b.slabs || SLABS; }
/* Takes the whole bill rather than loose (fac, bp) arguments on purpose:
   every input to a per-unit rate — slabs, FAC, bill period — has to come
   from the same bill, and passing them separately is exactly how the
   energy slabs silently went on using the hardcoded defaults while the
   parser was reading the real ones off the page. */
function marginalRate(u,b){
  const slabs=slabsOf(b), fac=facOf(b), bp=b.bp;
  return ((telescopic(u+1,slabs,bp)-telescopic(u,slabs,bp))+WHEEL+(telescopic(u+1,fac,bp)-telescopic(u,fac,bp)))*(1+DUTY);
}
/* Same story as facOf(): the fixed/connection charge isn't always ₹140
   either — MSEDCL scales it with sanctioned load (₹130 and ₹435 both
   seen on real bills). Bills the parser closed by solving for it carry
   the real value in charges.fixed; sample/demo bills always set that to
   140, so this is an exact no-op for them. */
function fixedOf(b){ return (b.charges && b.charges.fixed!=null) ? b.charges.fixed : FIXED; }
/* The "other charges" line (इतर आकार) — a one-time fee, a rounding
   correction — is part of this cycle's own printed charge, so it has to be
   inside the figure that reconciles against the bill. It defaults to 0, so
   every bill that carries no such line rebuilds exactly as before. */
function otherOf(b){ return (b.charges && b.charges.other!=null) ? b.charges.other : 0; }
function reconstruct(b){
  const fac=facOf(b), fx=fixedOf(b), u=b.totalUnits, bp=b.bp;
  const energy=telescopic(u,slabsOf(b),bp), wheeling=Math.round(u*WHEEL*100)/100, fuel=telescopic(u,fac,bp);
  const duty=dutyOf(u,fx,energy,wheeling,fuel);
  const other=otherOf(b);
  return {fixed:fx,energy,wheeling,fuel,duty,other,
          total:Math.round((fx+energy+wheeling+fuel+duty+other)*100)/100};
}
const yieldOf=(g,kw,days)=>g/(kw*days);

module.exports = { SLABS, FAC_A, FAC_B, WHEEL, FIXED, DUTY, YIELD_MAX, YIELD_MIN, telescopic, marginalRate, reconstruct, yieldOf, facOf, fixedOf, slabsOf, otherOf, dutyOf };
