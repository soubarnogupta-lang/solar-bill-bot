/* ============================================================
   REMARK CONTEXT — what gets stored alongside an agent's note.

   The bill's FIGURES, and nothing that identifies the customer.
   Name, consumer number and agreement number are deliberately
   absent: they are what would turn a feedback log into a store of
   customer data, and none of them help diagnose anything. Every
   field here is one that could plausibly explain why the tool got
   something wrong.

   Deliberately an allowlist, not a copy-minus-some-keys: a field
   added to the bill object later cannot leak in by default.
   ============================================================ */
function remarkContext(a){
  const b=a.bill, t=b.terms||{};
  return {
    month:b.month, city:b.city, kw:b.kw, days:b.days, bp:b.bp,
    imp:b.imp, exp:b.exp,
    /* The generation the analysis actually used, not b.gen. MSEDCL
       prints its figure, so b.gen is set and the two agree. MP prints
       none and the agent types it, which lands in b.genManual -- so
       sending b.gen blanked the Generation column on every MP remark.
       That is the worst column to lose: it is the only figure a human
       enters, so it is the likeliest to be wrong and the first thing
       you would check when an MP diagnosis looks off. genSource says
       which it was, since a typed figure deserves less trust than a
       printed one. */
    gen:a.gen&&a.gen.available?a.gen.current:null,
    genSource:a.gen&&a.gen.available?a.gen.source:null,
    genRejected:a.gen&&!a.gen.available?(a.gen.rejected||a.gen.reason||null):null,
    exportOffset:b.exportOffset, bankOpening:b.bankOpening,
    billedUnits:b.billedUnits, adjusted:b.adjusted, totalUnits:b.totalUnits,
    payable:b.payable,
    dueDate:t.dueDate||null, afterDue:t.afterDue??null,
    lateFee:t.lateFee??null, promptAmount:t.promptAmount??null, rebate:t.rebate??null,
    charges:b.charges, slabs:b.slabs, facTable:b.facTable, facVintage:b.facVintage,
    continuity:b.continuity, hist:b.hist,
    /* Which engine and DISCOM produced this row. Without `engine` a
       remark cannot be told apart from an MSEDCL one, which makes the
       log almost unusable for triage now that there are two engines.
       `city` is kept as it was -- existing rows are aligned to it -- but
       on an MP bill it holds an O&M sub-division ("O&M KOLAR"), not a
       circle, so the DISCOM name is what actually identifies the row. */
    engine:b.engine||'msedcl', discom:b.discomName||null,
    /* MP-only figures, each one a plausible explanation for a wrong MP
       result: the banked balance and plant capacity that went unread on
       every MP bill until recently, the residual units the DISCOM
       adjusted, and which of the two slab-width schedules reproduced
       the bill. Null on MSEDCL, which has none of them. */
    capacity:b.capacity??null, carryForward:b.carryForward??null,
    residual:b.residual??null,
    slabScale:a.recon?a.recon.slabScale??null:null,
    closures:b.closures||null,
    delta:a.delta, confidence:a.confidence,
    headline:a.dx[0]?a.dx[0].id:null,
    diagnoses:a.dx.map(d=>d.id),
    verifyCount:a.prov.verify.length,
  };
}

module.exports = { remarkContext };
