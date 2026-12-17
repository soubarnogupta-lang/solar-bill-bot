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

const { rjChargeRows } = require('../copy/rj.js');
const { upChargeRows } = require('../copy/up.js');

function provenance(a){
  /* Who issued this bill. These notes tell the customer where to go to
     settle something, so naming the wrong utility sends them to a
     company that has never heard of their connection. */
  const DN=(a&&a.bill&&a.bill.discomName)||'MSEDCL';
  const b=a.bill, t=b.terms||{}, R=a.recon;
  const bill=[], ours=[], verify=[];
  /* Each label carries all three languages. The renderer picks one and
     falls back to English per-field, so a missing translation shows the
     English rather than a blank row. */
  const B=(en,hi,mr,v)=>bill.push({en,hi,mr,v});
  const O=(en,hi,mr,v,from,fromHi,fromMr)=>ours.push({en,hi,mr,v,from,fromHi,fromMr});
  const V=(en,hi,mr)=>verify.push({en,hi,mr});

  /* ---- read straight off the bill ---- */
  B('Units taken from the grid (Import)','ग्रिड से ली गई यूनिट (इम्पोर्ट)','ग्रिडमधून घेतलेली युनिट (इम्पोर्ट)',pvNum(b.imp));
  B('Units sent to the grid (Export)','ग्रिड को भेजी यूनिट (एक्सपोर्ट)','ग्रिडला पाठवलेली युनिट (एक्सपोर्ट)',pvNum(b.exp));
  /* An implausible generation figure is still genuinely printed on the
     bill, so it belongs in this bucket — but listing it unqualified next
     to a note saying it can't be used reads as a contradiction. */
  /* A typed figure is not printed on the bill. Uttar Pradesh only: MP's
     existing output is unchanged. */
  const typedUP = b.engine==='up' && a.gen.source==='manual';
  if(a.gen.available && !typedUP) B(a.genPlausible?'Units your solar generated':'Units your solar generated (not usable — see below)',
    a.genPlausible?'सोलर से बनी यूनिट':'सोलर से बनी यूनिट (इस्तेमाल लायक नहीं — नीचे देखें)',
    a.genPlausible?'सौर संचाने तयार केलेली युनिट':'सौर संचाने तयार केलेली युनिट (वापरण्यायोग्य नाही — खाली पाहा)',pvNum(b.gen));
  B('Billing period (days)','बिलिंग अवधि (दिन)','देयक कालावधी (दिवस)',String(b.days));
  B('Sanctioned load','मंज़ूर लोड','मंजूर भार',b.kw.toFixed(2)+' kW');
  if(b.charges && b.engine==='rj') B('Bill lines 18 / 19 / 20 / 21','बिल की लाइन 18 / 19 / 20 / 21','देयकाच्या ओळी 18 / 19 / 20 / 21',
    [b.charges.total18,b.charges.arrears,b.charges.solarCredit,b.charges.subsidy].map(pvRs).join(' / '));
  else if(b.charges) B("This cycle's charge, as printed","इस चक्र का छपा हुआ चार्ज","या चक्राचा छापलेला आकार",pvRs(b.charges.current));
  B('Amount payable','देय राशि','देय रक्कम',pvRs0(b.payable));
  if(t.dueDate) B('Due date','देय तारीख़','देय तारीख',t.dueDate.replace(/-/g,'/'));
  if(t.afterDue!=null) B('Payable after the due date','देय तारीख़ के बाद देय','देय तारखेनंतरची रक्कम',pvRs0(t.afterDue));
  if(t.promptAmount!=null && b.engine==='up') B('Payable if paid by the due date','देय तारीख़ तक भरने पर देय','देय तारखेपर्यंत भरल्यास देय',pvRs0(t.promptAmount));
  else if(t.promptAmount!=null) B('Payable if paid early','जल्दी भरने पर देय','लवकर भरल्यास देय',pvRs0(t.promptAmount));
  if(a.pay && a.pay.available)
    B('Last payment recorded','आख़िरी दर्ज भुगतान','शेवटचा नोंदलेला भरणा',
      pvRs0(a.pay.last.amount)+' · '+a.pay.last.date.replace(/-/g,'/'));
  if(b.engine==='up' && b.peakKw!=null) B('Highest load recorded','दर्ज सबसे ऊँचा लोड','नोंदलेला कमाल भार',b.peakKw.toFixed(2)+' kW');
  if(b.slabs) B('Energy rates per slab','हर स्लैब का एनर्जी रेट','प्रत्येक टप्प्याचा वीज दर',b.slabs.map(s=>s[1]).join(' / '));
  if(b.facTable) B('Fuel adjustment rates','इंधन समायोजन दरें','इंधन समायोजन दर',b.facTable.map(s=>s[1]).join(' / '));

  /* ---- our arithmetic, from the figures above ---- */
  if(a.genPlausible){
    O('Used directly at home (Self-consumption)','सीधे घर में इस्तेमाल (सेल्फ़-कंज़म्पशन)','थेट घरात वापरलेली (सेल्फ-कन्झम्प्शन)',pvNum(a.selfUse),
      'generation − export','जनरेशन − एक्सपोर्ट','जनरेशन − एक्सपोर्ट');
    O('What your home used in total','आपके घर की कुल खपत','तुमच्या घराचा एकूण वापर',pvNum(a.consumption),
      'generation − export + import','जनरेशन − एक्सपोर्ट + इम्पोर्ट','जनरेशन − एक्सपोर्ट + इम्पोर्ट');
  }
  if(b.engine==='up') O('Units you were billed for','जिन यूनिट का बिल बना','ज्या युनिटचे देयक लागले',pvNum(a.totalUnits),
    'import − export, in whole units','इम्पोर्ट − एक्सपोर्ट, पूरी यूनिट में','इम्पोर्ट − एक्सपोर्ट, पूर्ण युनिटमध्ये');
  else O('Units you were billed for','जिन यूनिट का बिल बना','ज्या युनिटचे देयक लागले',pvNum(a.totalUnits),
    'import − export adjusted against it','इम्पोर्ट − उसमें समायोजित एक्सपोर्ट','इम्पोर्ट − त्यात समायोजित एक्सपोर्ट');
  /* The provenance table exists to let anyone re-derive every figure, so
     it must state the derivation this bill actually used. MP has no
     wheeling charge, and its duty is a printed figure rather than a flat
     percentage we applied. */
  if(b.engine==='rj'){
    /* only rows with a derivation: figures simply printed are not ours */
    rjChargeRows(a).filter(r=>!/^(as printed|line \d+)$/.test(r[4])).forEach(r=>O(r[0],r[1],r[2],pvRs(Math.abs(r[3])),r[4],r[5],r[6]));
    O("This cycle's charge",'इस चक्र का चार्ज','या चक्राचा आकार',pvRs(R.total),'line 18 − line 20 − line 21','लाइन 18 − लाइन 20 − लाइन 21','ओळ 18 − ओळ 20 − ओळ 21');
  } else if(b.engine==='up'){
    upChargeRows(a).filter(r=>!/^(as printed|Table 3)$/.test(r[4])).forEach(r=>O(r[0],r[1],r[2],(r[3]<0?'− ':'')+pvRs(Math.abs(r[3])),r[4],r[5],r[6]));
    O("This cycle's charge",'इस चक्र का चार्ज','या चक्राचा आकार',pvRs(R.total),'all the charge lines added up','सभी शुल्क जोड़कर','सर्व आकारांची बेरीज');
  } else if(b.engine==='mp'){
    O('Fuel & power purchase surcharge','ईंधन एवं पावर परचेज़ अधिभार','इंधन व वीज खरेदी अधिभार',pvRs(R.fppas),
      'as printed on the bill','बिल पर छपा हुआ','देयकावर छापलेले');
    O('Electricity duty','विद्युत शुल्क','वीज शुल्क',pvRs(R.duty),
      'as printed on the bill','बिल पर छपा हुआ','देयकावर छापलेले');
  } else {
  O('Wheeling charge','वहन आकार','वहन आकार',pvRs(R.wheeling),a.totalUnits+' × ₹1.60',a.totalUnits+' × ₹1.60',a.totalUnits+' × ₹1.60');
  O('Electricity duty','वीज शुल्क','वीज शुल्क',pvRs(R.duty),'16% of the charges above','ऊपर के चार्ज का 16%','वरील आकारांवर १६%');
  }
  if(t.lateFee!=null) O('Late payment charge','विलंब शुल्क','विलंब आकार',pvRs0(t.lateFee),
    'payable after due date − amount payable','देय तारीख़ के बाद − देय राशि','देय तारखेनंतरची रक्कम − देय रक्कम');
  if(t.rebate!=null && b.engine==='up') B('Due-date rebate','समय पर भुगतान की छूट','वेळेवर भरण्याची सवलत',pvRs(t.rebate));
  else if(t.rebate!=null) O('Early-payment saving','जल्दी भरने पर बचत','लवकर भरल्याने बचत',pvRs0(t.rebate),
    'amount payable − early-payment amount','देय राशि − जल्दी भरने की राशि','देय रक्कम − लवकर भरण्याची रक्कम');
  if(a.pay && a.pay.available && a.pay.monthsSince!=null)
    O('Time since last payment','आख़िरी भुगतान को कितना समय','शेवटच्या भरण्याला किती काळ',
      a.pay.monthsSince+(a.pay.monthsSince===1?' month':' months'),
      "bill date − last receipt date","बिल की तारीख़ − आख़िरी रसीद की तारीख़","देयकाची तारीख − शेवटच्या पावतीची तारीख");
  if(b.engine==='up'){
    if(b.charges.arrears) B(b.charges.arrears>0?'Arrears from earlier bills':'Credit from earlier bills',b.charges.arrears>0?'पिछले बिलों का बकाया':'पिछले बिलों की जमा',b.charges.arrears>0?'मागील देयकांची थकबाकी':'मागील देयकांची जमा',pvRs(Math.abs(b.charges.arrears)));
  } else if(b.charges && Math.abs(b.charges.arrears)>5)
    O(b.charges.arrears>0?'Charges beyond this cycle':'Credit on the account',
      b.charges.arrears>0?'इस चक्र से अलग चार्ज':'खाते में जमा',
      b.charges.arrears>0?'या चक्राबाहेरील आकार':'खात्यावरील जमा',pvRs(Math.abs(b.charges.arrears)),
      "amount payable − this cycle's charge","देय राशि − इस चक्र का चार्ज","देय रक्कम − या चक्राचा आकार");

  /* ---- what the bill cannot settle ---- */
  if(a.delta!==null && Math.abs(a.delta)>1)
    V(b.engine === 'mp' && b.closures && b.closures.fixed === true && b.closures.energy === false
      ? `The energy charge printed here is ${pvRs(Math.abs(a.delta))} away from the slab rates, while every other figure on the bill — the fixed charge included — reproduces exactly. That pattern means ${DN} folded an adjustment for an earlier period into this month's energy line without itemising it, so it cannot be checked from this bill alone. Ask ${DN} for the account statement to see what it is for.`
      : `Our rebuild of this bill differs from the printed charge by ${pvRs(Math.abs(a.delta))} — the charge lines need checking against ${DN}'s own calculation.`,
      `हमारी गणना और बिल पर छपे चार्ज में ${pvRs(Math.abs(a.delta))} का फ़र्क़ है — चार्ज की लाइनें ${DN} से मिलानी होंगी।`,
      `आमची पुनर्रचना आणि देयकावर छापलेला आकार यात ${pvRs(Math.abs(a.delta))} चा फरक आहे — आकाराच्या ओळी ${DN} च्या स्वतःच्या गणनेशी तपासाव्या लागतील.`);
  if(a.delta===null)
    V('The charge breakdown page was not readable on this copy, so only the units could be verified.',
      'इस प्रति में चार्ज का पेज नहीं पढ़ा जा सका, इसलिए सिर्फ़ यूनिट सत्यापित हो सकीं।',
      'या प्रतीवरील आकारांचे पान वाचता आले नाही, त्यामुळे फक्त युनिटची पडताळणी होऊ शकली.');
  /* MP bills never print their slab rates, so !b.slabs is the normal
     case there rather than a failure to read one — saying the rate row
     "could not be read" would describe a problem that does not exist,
     and naming MSEDCL's rates would be simply wrong. */
  if(b.engine==='mp')
    V('Madhya Pradesh bills do not print the slab rates, so the energy charge is rebuilt from the published MP residential slabs and checked against the figure printed on your bill.',
      'मध्य प्रदेश के बिल पर स्लैब की दरें नहीं छपतीं, इसलिए ऊर्जा शुल्क प्रकाशित MP घरेलू स्लैब से दोबारा बनाया जाता है और आपके बिल पर छपी रकम से मिलाया जाता है।',
      'मध्य प्रदेशच्या देयकावर टप्प्यांचे दर छापलेले नसतात, म्हणून वीज आकार प्रसिद्ध MP घरगुती टप्प्यांवरून पुन्हा तयार करून तो देयकावर छापलेल्या रकमेशी ताडून पाहिला जातो.');
  else if(b.engine==='rj' && b.totalUnits>0)
    V('JVVNL bills do not print the slab rates, so the energy charge is rebuilt from rates worked out from other JVVNL bills and checked against the figure printed on yours.',
      'JVVNL के बिल पर स्लैब की दरें नहीं छपतीं, इसलिए ऊर्जा शुल्क दूसरे JVVNL बिलों से निकाली गई दरों पर दोबारा बनाकर आपके बिल की छपी रकम से मिलाया जाता है।',
      'JVVNL च्या देयकावर टप्प्यांचे दर छापलेले नसतात, म्हणून वीज आकार इतर JVVNL देयकांवरून काढलेल्या दरांनी पुन्हा तयार करून तुमच्या देयकावरील रकमेशी ताडला जातो.');
  else if(b.engine==='rj')
    V('This bill has no energy charge, so it does not show which slab rates apply to you at the moment.',
      'इस बिल में ऊर्जा शुल्क नहीं है, इसलिए इससे पता नहीं चलता कि अभी आप पर कौन-सी स्लैब दरें लागू हैं।',
      'या देयकात वीज आकार नाही, त्यामुळे सध्या तुम्हाला कोणते टप्पे-दर लागू आहेत हे यातून कळत नाही.');
  else if(b.engine==='up'){
    if(b.closures && b.closures.slabTable===false)
      V(`The slab amounts printed in Table 2 do not add up to the energy charge in Table 1. The energy charge matches the rates on other ${DN} bills, so we used it.`,
        `टेबल 2 की स्लैब रकमें टेबल 1 के ऊर्जा शुल्क के बराबर नहीं हैं। ऊर्जा शुल्क दूसरे ${DN} बिलों की दरों से मेल खाता है, इसलिए हमने वही लिया।`,
        `टेबल 2 मधील टप्प्यांच्या रकमा टेबल 1 मधील वीज आकाराएवढ्या होत नाहीत. वीज आकार इतर ${DN} देयकांतील दरांशी जुळतो, म्हणून आम्ही तोच घेतला.`);
  } else if(!b.slabs)
    V('The energy rate row could not be read on this bill, so standard MSEDCL residential rates were assumed.',
      'इस बिल पर एनर्जी रेट की लाइन नहीं पढ़ी जा सकी, इसलिए MSEDCL के सामान्य घरेलू रेट मान लिए गए।',
      'या देयकावरील वीज दराची ओळ वाचता आली नाही, त्यामुळे MSEDCL चे नेहमीचे घरगुती दर गृहीत धरले आहेत.');
  if(a.gen.available && !a.genPlausible)
    V('The generation reading on this bill is not usable, so nothing here describes how the plant performed.',
      'इस बिल की जनरेशन रीडिंग इस्तेमाल लायक नहीं है, इसलिए प्लांट के प्रदर्शन के बारे में यहाँ कुछ नहीं कहा गया।',
      'या देयकावरील जनरेशनची रीडिंग वापरण्यायोग्य नाही, त्यामुळे संचाच्या कामगिरीबद्दल इथे काहीही सांगितलेले नाही.');
  if(!a.gen.available)
    V('This bill does not carry a generation reading, so what the home actually used cannot be worked out from it.',
      'इस बिल पर जनरेशन रीडिंग नहीं है, इसलिए घर की असली खपत इससे नहीं निकाली जा सकती।',
      'या देयकावर जनरेशनची रीडिंग नाही, त्यामुळे घराचा प्रत्यक्ष वापर यावरून काढता येत नाही.');
  if(a.zeroMonths.length)
    V(`No meter reading was recorded for ${a.zeroMonths.join(', ')} — those units are carried into a later bill, which ${DN} should confirm.`,
      `${a.zeroMonths.join(', ')} की मीटर रीडिंग दर्ज नहीं हुई — वे यूनिट बाद के बिल में जुड़ती हैं, यह ${DN} से पक्का कराना होगा।`,
      `${a.zeroMonths.join(', ')} ची मीटर रीडिंग नोंदली गेली नाही — ती युनिट पुढच्या देयकात जोडली जातात, हे ${DN} कडून निश्चित करून घ्यावे लागेल.`);
  if(b.continuity===false)
    V(`The previous reading on this bill is zero, which happens when a meter is replaced — the old and new readings need reconciling with ${DN}.`,
      `इस बिल पर पिछली रीडिंग शून्य है, जो मीटर बदलने पर होता है — पुरानी और नई रीडिंग ${DN} से मिलानी होंगी।`,
      `या देयकावरील मागील रीडिंग शून्य आहे, जे मीटर बदलले की होते — जुन्या आणि नव्या रीडिंगचा मेळ ${DN} कडून घालावा लागेल.`);
  if(b.adjusted>0)
    V(`${pvNum(b.adjusted)} units on this bill are for earlier periods, charged in one cycle — the period they belong to needs confirming with ${DN}.`,
      `इस बिल की ${pvNum(b.adjusted)} यूनिट पुराने महीनों की हैं और एक ही चक्र में लगी हैं — वे किस अवधि की हैं, ${DN} से पक्का कराना होगा।`,
      `या देयकावरील ${pvNum(b.adjusted)} युनिट मागील काळाची आहेत आणि एकाच चक्रात आकारली गेली आहेत — ती कोणत्या कालावधीची आहेत हे ${DN} कडून निश्चित करावे लागेल.`);
  if(b.engine!=='up' && b.charges && Math.abs(b.charges.arrears)>=Math.max(50,R.total*0.08))
    V(`We can show the size of the ${b.charges.arrears>0?'amount':'credit'} beyond this cycle's charge exactly, but not what it is made up of — ${DN}'s account statement will show that.`,
      `इस चक्र के चार्ज से अलग ${b.charges.arrears>0?'रकम':'जमा'} कितनी है यह हम ठीक-ठीक बता सकते हैं, पर वह किस चीज़ की है यह नहीं — वह ${DN} के खाते के विवरण में मिलेगा।`,
      `या चक्राच्या आकाराबाहेरील ${b.charges.arrears>0?'रक्कम':'जमा'} किती आहे हे आम्ही नेमके सांगू शकतो, पण ती कशाची बनलेली आहे हे नाही — ते ${DN} च्या खाते उताऱ्यात दिसेल.`);

  return {bill, ours, verify};
}

module.exports = { provenance };
