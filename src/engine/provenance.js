/* ============================================================
   PROVENANCE — where each number on screen actually came from.

   Three buckets, and the distinction is the whole point: an agent
   must never tell a customer "your bill says X" about a figure we
   worked out ourselves, and must never present a figure we could
   not verify as though it were settled.

     bill   — printed on the bill; we read it, we did not derive it
     ours   — our arithmetic, from figures in the first bucket
     verify — we cannot settle this from the bill alone; MSEDCL has to

   Everything here is decided from how the value was actually
   obtained (did the parser read the slab row? did the payment box
   parse? did the rebuild land on the printed total?), never from an
   assumption about what a bill "usually" carries.
   ============================================================ */

const pvNum = v => v==null ? '—' : v.toLocaleString('en-IN');
const pvRs = v => v==null ? '—' : '₹'+v.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const pvRs0 = v => v==null ? '—' : '₹'+Math.round(v).toLocaleString('en-IN');

function provenance(a){
  const b=a.bill, t=b.terms||{}, R=a.recon;
  const bill=[], ours=[], verify=[];
  const B=(en,hi,v)=>bill.push({en,hi,v});
  const O=(en,hi,v,from,fromHi)=>ours.push({en,hi,v,from,fromHi});
  const V=(en,hi)=>verify.push({en,hi});

  /* ---- read straight off the bill ---- */
  B('Units taken from the grid (Import)','ग्रिड से ली गई यूनिट (इम्पोर्ट)',pvNum(b.imp));
  B('Units sent to the grid (Export)','ग्रिड को भेजी यूनिट (एक्सपोर्ट)',pvNum(b.exp));
  /* An implausible generation figure is still genuinely printed on the
     bill, so it belongs in this bucket — but listing it unqualified next
     to a note saying it can't be used reads as a contradiction. */
  if(a.gen.available) B(a.genPlausible?'Units your solar generated':'Units your solar generated (not usable — see below)',
    a.genPlausible?'सोलर से बनी यूनिट':'सोलर से बनी यूनिट (इस्तेमाल लायक नहीं — नीचे देखें)',pvNum(b.gen));
  B('Billing period','बिलिंग अवधि',b.days+' days');
  B('Sanctioned load','मंज़ूर लोड',b.kw.toFixed(2)+' kW');
  if(b.charges) B("This cycle's charge, as printed","इस चक्र का छपा हुआ चार्ज",pvRs(b.charges.current));
  B('Amount payable','देय राशि',pvRs0(b.payable));
  if(t.dueDate) B('Due date','देय तारीख़',t.dueDate.replace(/-/g,'/'));
  if(t.afterDue!=null) B('Payable after the due date','देय तारीख़ के बाद देय',pvRs0(t.afterDue));
  if(t.promptAmount!=null) B('Payable if paid early','जल्दी भरने पर देय',pvRs0(t.promptAmount));
  if(a.pay && a.pay.available)
    B('Last payment recorded','आख़िरी दर्ज भुगतान',
      pvRs0(a.pay.last.amount)+' · '+a.pay.last.date.replace(/-/g,'/'));
  if(b.slabs) B('Energy rates per slab','हर स्लैब का एनर्जी रेट',b.slabs.map(s=>s[1]).join(' / '));
  if(b.facTable) B('Fuel adjustment rates','इंधन समायोजन दरें',b.facTable.map(s=>s[1]).join(' / '));

  /* ---- our arithmetic, from the figures above ---- */
  if(a.genPlausible){
    O('Used directly at home (Self-consumption)','सीधे घर में इस्तेमाल (सेल्फ़-कंज़म्पशन)',pvNum(a.selfUse),
      'generation − export','जनरेशन − एक्सपोर्ट');
    O('What your home used in total','आपके घर की कुल खपत',pvNum(a.consumption),
      'generation − export + import','जनरेशन − एक्सपोर्ट + इम्पोर्ट');
  }
  O('Units you were billed for','जिन यूनिट का बिल बना',pvNum(a.totalUnits),
    'import − export adjusted against it','इम्पोर्ट − उसमें समायोजित एक्सपोर्ट');
  O('Wheeling charge','वहन आकार',pvRs(R.wheeling),a.totalUnits+' × ₹1.60',a.totalUnits+' × ₹1.60');
  O('Electricity duty','वीज शुल्क',pvRs(R.duty),'16% of the charges above','ऊपर के चार्ज का 16%');
  if(t.lateFee!=null) O('Late payment charge','विलंब शुल्क',pvRs0(t.lateFee),
    'payable after due date − amount payable','देय तारीख़ के बाद − देय राशि');
  if(t.rebate!=null) O('Early-payment saving','जल्दी भरने पर बचत',pvRs0(t.rebate),
    'amount payable − early-payment amount','देय राशि − जल्दी भरने की राशि');
  if(a.pay && a.pay.available && a.pay.monthsSince!=null)
    O('Time since last payment','आख़िरी भुगतान को कितना समय',
      a.pay.monthsSince+(a.pay.monthsSince===1?' month':' months'),
      "bill date − last receipt date","बिल की तारीख़ − आख़िरी रसीद की तारीख़");
  if(b.charges && Math.abs(b.charges.arrears)>5)
    O(b.charges.arrears>0?'Charges beyond this cycle':'Credit on the account',
      b.charges.arrears>0?'इस चक्र से अलग चार्ज':'खाते में जमा',pvRs(Math.abs(b.charges.arrears)),
      "amount payable − this cycle's charge","देय राशि − इस चक्र का चार्ज");

  /* ---- what the bill cannot settle ---- */
  if(a.delta!==null && Math.abs(a.delta)>1)
    V(`Our rebuild of this bill differs from the printed charge by ${pvRs(Math.abs(a.delta))} — the charge lines need checking against MSEDCL's own calculation.`,
      `हमारी गणना और बिल पर छपे चार्ज में ${pvRs(Math.abs(a.delta))} का फ़र्क़ है — चार्ज की लाइनें MSEDCL से मिलानी होंगी।`);
  if(a.delta===null)
    V('The charge breakdown page was not readable on this copy, so only the units could be verified.',
      'इस प्रति में चार्ज का पेज नहीं पढ़ा जा सका, इसलिए सिर्फ़ यूनिट सत्यापित हो सकीं।');
  if(!b.slabs)
    V('The energy rate row could not be read on this bill, so standard MSEDCL residential rates were assumed.',
      'इस बिल पर एनर्जी रेट की लाइन नहीं पढ़ी जा सकी, इसलिए MSEDCL के सामान्य घरेलू रेट मान लिए गए।');
  if(a.gen.available && !a.genPlausible)
    V('The generation reading on this bill is not usable, so nothing here describes how the plant performed.',
      'इस बिल की जनरेशन रीडिंग इस्तेमाल लायक नहीं है, इसलिए प्लांट के प्रदर्शन के बारे में यहाँ कुछ नहीं कहा गया।');
  if(!a.gen.available)
    V('This bill does not carry a generation reading, so what the home actually used cannot be worked out from it.',
      'इस बिल पर जनरेशन रीडिंग नहीं है, इसलिए घर की असली खपत इससे नहीं निकाली जा सकती।');
  if(a.zeroMonths.length)
    V(`No meter reading was recorded for ${a.zeroMonths.join(', ')} — those units are carried into a later bill, which MSEDCL should confirm.`,
      `${a.zeroMonths.join(', ')} की मीटर रीडिंग दर्ज नहीं हुई — वे यूनिट बाद के बिल में जुड़ती हैं, यह MSEDCL से पक्का कराना होगा।`);
  if(b.continuity===false)
    V('The previous reading on this bill is zero, which happens when a meter is replaced — the old and new readings need reconciling with MSEDCL.',
      'इस बिल पर पिछली रीडिंग शून्य है, जो मीटर बदलने पर होता है — पुरानी और नई रीडिंग MSEDCL से मिलानी होंगी।');
  if(b.adjusted>0)
    V(`${pvNum(b.adjusted)} units on this bill are for earlier periods, charged in one cycle — the period they belong to needs confirming with MSEDCL.`,
      `इस बिल की ${pvNum(b.adjusted)} यूनिट पुराने महीनों की हैं और एक ही चक्र में लगी हैं — वे किस अवधि की हैं, MSEDCL से पक्का कराना होगा।`);
  if(b.charges && Math.abs(b.charges.arrears)>=Math.max(50,R.total*0.08))
    V(`We can show the size of the ${b.charges.arrears>0?'amount':'credit'} beyond this cycle's charge exactly, but not what it is made up of — MSEDCL's account statement will show that.`,
      `इस चक्र के चार्ज से अलग ${b.charges.arrears>0?'रकम':'जमा'} कितनी है यह हम ठीक-ठीक बता सकते हैं, पर वह किस चीज़ की है यह नहीं — वह MSEDCL के खाते के विवरण में मिलेगा।`);

  return {bill, ours, verify};
}

module.exports = { provenance };
