const { WHEEL, DUTY, facOf, fixedOf } = require('./tariff.js');
const { MP_RATES_CONFIRMED } = require('./tariff-mp.js');
const { engineOf } = require('./engines.js');
const { rjInCredit, rjCycle, rjStanding } = require('../copy/rj.js');
const { upInCredit, upArrears, upNotRead, upCycle, upStanding } = require('../copy/up.js');
const { mLabel, niceDate, inr0 } = require('../util.js');

/* ============================================================
   DIAGNOSIS RULES — ordered. First match is the headline.
   ============================================================ */
function diagnose(a){
  const b=a.bill, out=[], R=a.recon, bp=b.bp, fac=facOf(b);
  /* Several rules below describe charges that only exist in MSEDCL's
     tariff (wheeling) or rest on MSEDCL's slab table. They are gated
     rather than generalised: a rule that is merely inapplicable can be
     skipped, but one that is subtly wrong for a state reads as
     authoritative and is worse than saying nothing. */
  const E = engineOf(b), isMP = E.key==='mp', isRJ = E.key==='rj', isUP = E.key==='up';
  /* Bills that don't name their issuer are MSEDCL, so this renders
     byte-identically for every existing bill. */
  const DNAME = b.discomName || 'MSEDCL';

  if(a.confidence==='LOW') out.push({id:'RECON_FAIL',sev:'r',route:'bill-expert',
    en_t:"We couldn't read this bill confidently", hi_t:'हम यह बिल पूरे भरोसे से नहीं पढ़ पाए',
    en:`Something in this bill doesn't reconcile — ${a.fails[0].toLowerCase()}. We'd rather not give you a misleading answer, so a person will look at it and call you within 24 hours.`,
    hi:`इस बिल में कुछ मेल नहीं खा रहा। आपको गलत जवाब देने के बजाय हम चाहेंगे कि कोई व्यक्ति इसे देखे — 24 घंटे में कॉल आएगी।`,
    mr_t:'हे देयक आम्ही पूर्ण खात्रीने वाचू शकलो नाही',
    mr:`या देयकात काहीतरी जुळत नाही. तुम्हाला चुकीचे उत्तर देण्यापेक्षा कोणीतरी ते प्रत्यक्ष पाहावे असे आम्हाला वाटते — २४ तासांत फोन येईल.`});

  /* MP also reports an "adjusted" figure, but it is Residual Units
     Adjusted — a net-metering settlement line, not units for periods
     that were never billed. Same field name, different meaning, so this
     rule must not speak for it. */
  if(b.adjusted>0 && !isMP) out.push({id:'RETRO_ADJUSTMENT',sev:'a',route:'liaison',
    en_t:'Most of this bill is for earlier months, not this one', hi_t:'यह बिल ज़्यादातर पुराने महीनों का है, इस महीने का नहीं',
    en:`${DNAME} has added <b>${b.adjusted.toLocaleString('en-IN')} units</b> to this bill for periods that were never billed earlier. This cycle on its own came to <b>${b.billedUnits} units</b>${b.billedUnits<0?' — meaning you actually sent more to the grid than you took':''}. Because all those units landed in one cycle, they were charged at the top slab instead of being spread across the months they belong to. We'll help you take that up with ${DNAME}.`,
    hi:`${DNAME} ने इस बिल में <b>${b.adjusted.toLocaleString('en-IN')} यूनिट</b> पुराने महीनों की जोड़ी हैं। इस महीने का अपना हिसाब सिर्फ़ <b>${b.billedUnits} यूनिट</b> था। सारी यूनिट एक ही बिल में आने से सबसे ऊँचे स्लैब पर चार्ज हुईं। हम ${DNAME} के साथ यह उठाने में आपकी मदद करेंगे।`,
    mr_t:'हे देयक बहुतांशी मागील महिन्यांचे आहे, या महिन्याचे नाही',
    mr:`${DNAME} ने या देयकात <b>${b.adjusted.toLocaleString('en-IN')} युनिट</b> अशा काळाची जोडली आहेत ज्यांचे देयक आधी कधीच आले नव्हते. या चक्राचा स्वतःचा हिशोब फक्त <b>${b.billedUnits} युनिट</b> होता${b.billedUnits<0?' — म्हणजे तुम्ही ग्रिडमधून घेतल्यापेक्षा जास्त पाठवले':''}. ती सर्व युनिट एकाच चक्रात आल्याने, ज्या महिन्यांची ती आहेत त्यांत विभागून न लावता सर्वात वरच्या टप्प्यावर आकारली गेली. हे ${DNAME} कडे मांडण्यात आम्ही मदत करू.`});

  /* Import moved normally but generation reads exactly 0 — for an
     installed, operational plant, a genuine zero across a whole cycle
     is implausible; this is almost always the site-visit reading the
     import meter but not the solar sub-meter, not the plant producing
     nothing. Real-world case: MSEB read import correctly but left
     generation/export unread, and it recurred across several cycles
     until raised as a complaint. Checked before arrears/credit so a
     genuine reading problem isn't buried under a routine, often-tiny
     balance-carryover note. */
  /* An export register that never moved on a connection that has a solar
     plant. The customer was charged on their entire import with no export
     credit at all, which on a working net-metered plant is almost never
     what really happened — the export side simply wasn't read. Placed
     this high deliberately: it is the largest single thing that can be
     wrong with an MP solar bill, and it is actionable. */
  if(isMP && b.exportStalled && b.imp>0) out.push({id:'MP_EXPORT_NOT_READ',sev:'a',route:'liaison',
    en_t:'No export was credited this cycle', hi_t:'इस चक्र में कोई एक्सपोर्ट क्रेडिट नहीं हुआ',
    en:`This connection has a <b>${b.capacity!=null?b.capacity:b.kw} kW</b> solar plant, but the export reading did not move at all — it stands at <b>${b.expCurr}</b>, the same as last cycle. So none of what your panels sent to the grid was set off against the <b>${b.imp.toLocaleString('en-IN')} units</b> you imported, and you were billed on the full amount.${b.readType&&/manual/i.test(b.readType)?' This bill was also taken as a <b>manual</b> reading rather than a smart-meter read.':''} On a working plant that is almost always a reading that was missed, not a plant that stopped exporting. We'd recommend raising it with ${DNAME} for a re-read — we can help you do that.`,
    hi:`इस कनेक्शन पर <b>${b.capacity!=null?b.capacity:b.kw} kW</b> का सोलर प्लांट है, लेकिन एक्सपोर्ट रीडिंग बिलकुल नहीं बढ़ी — वह <b>${b.expCurr}</b> पर ही है, पिछली बार जितनी। इसलिए आपके पैनल ने ग्रिड को जो भेजा उसका कोई समायोजन आपकी <b>${b.imp.toLocaleString('en-IN')} यूनिट</b> इम्पोर्ट के सामने नहीं हुआ, और पूरा बिल बना।${b.readType&&/manual/i.test(b.readType)?' यह बिल स्मार्ट मीटर से नहीं, <b>मैनुअल</b> रीडिंग से बना है।' : ''} चालू प्लांट पर इसका मतलब लगभग हमेशा छूटी हुई रीडिंग होता है, यह नहीं कि प्लांट ने भेजना बंद कर दिया। ${DNAME} के पास दोबारा रीडिंग के लिए यह उठाएँ — हम मदद कर सकते हैं।`,
    mr_t:'या चक्रात एक्सपोर्टचे कोणतेही समायोजन झाले नाही',
    mr:`या जोडणीवर <b>${b.capacity!=null?b.capacity:b.kw} kW</b> चा सौर संच आहे, पण एक्सपोर्टचे रीडिंग अजिबात वाढले नाही — ते <b>${b.expCurr}</b> वरच आहे, मागच्या वेळेइतकेच. त्यामुळे तुमच्या पॅनेलने ग्रिडला पाठवलेले काहीही तुमच्या <b>${b.imp.toLocaleString('en-IN')} युनिट</b> आयातीसमोर वजा झाले नाही आणि पूर्ण रकमेचे देयक लागले. चालू संचावर याचा अर्थ जवळपास नेहमीच राहून गेलेले रीडिंग असतो. ${DNAME} कडे पुन्हा रीडिंगसाठी हे मांडावे — आम्ही मदत करू शकतो.`});

  if(isUP && b.exportStalled) out.push(upNotRead(a));

  /* A net exporter: more went to the grid this cycle than came back, so
     the energy charge is nil and the bill is the fixed charge and duty
     alone. Four of thirteen December-sample bills look like this, and
     without this rule they head-lined on MP_CHARGE_FLOOR -- telling
     someone who finished the month ahead that their fixed charge is not
     fixed. True, but not the thing to lead with.

     Placed below MP_EXPORT_NOT_READ only: a stalled export register can
     also leave a strange-looking balance and is the more urgent of the
     two. Everything else yields to this. */
  if(isMP && a.totalUnits<0 && b.exp>b.imp){
    const surplus=Math.round(Math.abs(a.totalUnits)*100)/100;
    const nf=n=>n.toLocaleString('en-IN');
    const bank=b.carryForward!=null&&b.carryForward>0?b.carryForward:null;
    const fx=(b.charges&&b.charges.fixed)||0;
    /* The banked figure is stated only when it was actually read off the
       bill. It parses as null when the plant block is missing, and a
       confident "0 units banked" would be the worst possible error here. */
    const bankEn=bank!=null?` Those surplus units are not lost: your banked balance now stands at <b>${nf(bank)} units</b>, which ${DNAME} carries forward to set off against months when you import more than you send.`:' Those surplus units are carried forward to set off against months when you import more than you send.';
    const bankHi=bank!=null?` ये अतिरिक्त यूनिट बेकार नहीं जातीं: आपका बैंक बैलेंस अब <b>${nf(bank)} यूनिट</b> है, जिसे ${DNAME} आगे के उन महीनों के लिए ले जाती है जब आप भेजने से ज़्यादा लेते हैं।`:' ये अतिरिक्त यूनिट आगे के उन महीनों के लिए जुड़ती रहती हैं जब आप भेजने से ज़्यादा लेते हैं।';
    const bankMr=bank!=null?` ही अतिरिक्त युनिट वाया जात नाहीत: तुमची बँक शिल्लक आता <b>${nf(bank)} युनिट</b> आहे, जी ${DNAME} पुढील महिन्यांसाठी नेते — ज्या महिन्यांत तुम्ही पाठवण्यापेक्षा जास्त घेता.`:' ही अतिरिक्त युनिट पुढील महिन्यांसाठी जमा राहतात.';
    out.push({id:'MP_NET_EXPORT',sev:'g',route:'l1',
      en_t:'You finished the cycle ahead — '+nf(surplus)+' units to spare',
      hi_t:'इस चक्र में आप आगे रहे — '+nf(surplus)+' यूनिट बचीं',
      mr_t:'या चक्रात तुम्ही पुढे राहिलात — '+nf(surplus)+' युनिट शिल्लक',
      en:`Your panels sent <b>${nf(b.exp)} units</b> to the grid this cycle and you took <b>${nf(b.imp)}</b> back, finishing <b>${nf(surplus)} units</b> ahead. That is why there is no energy charge on this bill at all — what you are paying is the fixed charge of <b>₹${inr0(fx)}</b> and the duty that sits on it.${bankEn} Banked units offset future consumption; they are not paid out as cash.`,
      hi:`आपके पैनल ने इस चक्र में ग्रिड को <b>${nf(b.exp)} यूनिट</b> भेजीं और आपने <b>${nf(b.imp)}</b> वापस लीं — यानी आप <b>${nf(surplus)} यूनिट</b> आगे रहे। इसीलिए इस बिल पर एनर्जी चार्ज है ही नहीं — आप <b>₹${inr0(fx)}</b> का फिक्स्ड चार्ज और उस पर लगने वाली ड्यूटी दे रहे हैं।${bankHi} बैंक यूनिट आगे की खपत में घटती हैं; इनका पैसा नहीं मिलता।`,
      mr:`तुमच्या पॅनेलने या चक्रात ग्रिडला <b>${nf(b.exp)} युनिट</b> पाठवली आणि तुम्ही <b>${nf(b.imp)}</b> परत घेतली — म्हणजे तुम्ही <b>${nf(surplus)} युनिट</b> पुढे राहिलात. म्हणूनच या देयकावर वीज आकार अजिबात नाही — तुम्ही <b>₹${inr0(fx)}</b> चा स्थिर आकार आणि त्यावरील वीज शुल्क भरत आहात.${bankMr} बँक युनिट पुढील वापरात वजा होतात; त्यांचे पैसे मिळत नाहीत.`});
  }

  /* MP deducts "Residual Units Adjusted" from the metered net figure, and
     prints the PRE-deduction number as "Consumption" on page 1 while
     charging on the POST-deduction one. A customer comparing the two
     sees a discrepancy on their own bill, so it is explained rather than
     quietly reconciled. */
  if(isMP && b.residual>0) out.push({id:'MP_RESIDUAL_ADJUSTMENT',sev:'b',route:'l1',
    en_t:'Some units were adjusted out of this bill', hi_t:'कुछ यूनिट इस बिल से समायोजित हुईं',
    en:`Your meters recorded <b>${b.imp.toLocaleString('en-IN')} units</b> imported and <b>${b.exp.toLocaleString('en-IN')} units</b> exported, a net of <b>${(Math.round((b.imp-b.exp)*100)/100).toLocaleString('en-IN')}</b>. A residual adjustment of <b>${b.residual.toLocaleString('en-IN')} units</b> was then applied, so the charge was built on <b>${b.totalUnits.toLocaleString('en-IN')} units</b>. The "Consumption" figure at the top of page 1 shows the figure before that adjustment, which is why the two don't match.`,
    hi:`आपके मीटर ने <b>${b.imp.toLocaleString('en-IN')} यूनिट</b> इम्पोर्ट और <b>${b.exp.toLocaleString('en-IN')} यूनिट</b> एक्सपोर्ट दर्ज की, यानी नेट <b>${(Math.round((b.imp-b.exp)*100)/100).toLocaleString('en-IN')}</b>। उसके बाद <b>${b.residual.toLocaleString('en-IN')} यूनिट</b> का residual समायोजन लगा, इसलिए चार्ज <b>${b.totalUnits.toLocaleString('en-IN')} यूनिट</b> पर बना। पहले पन्ने पर ऊपर दिखी "Consumption" इस समायोजन से पहले की है — इसीलिए दोनों अलग दिखती हैं।`,
    mr_t:'काही युनिट या देयकातून समायोजित झाली',
    mr:`तुमच्या मीटरने <b>${b.imp.toLocaleString('en-IN')} युनिट</b> आयात आणि <b>${b.exp.toLocaleString('en-IN')} युनिट</b> निर्यात नोंदवली, म्हणजे निव्वळ <b>${(Math.round((b.imp-b.exp)*100)/100).toLocaleString('en-IN')}</b>. त्यानंतर <b>${b.residual.toLocaleString('en-IN')} युनिट</b> चे residual समायोजन लागले, त्यामुळे आकारणी <b>${b.totalUnits.toLocaleString('en-IN')} युनिट</b> वर झाली. पहिल्या पानावरील "Consumption" हा आकडा या समायोजनापूर्वीचा आहे, म्हणून दोन्ही जुळत नाहीत.`});

  if(a.gen.available && !a.genPlausible && b.gen===0 && b.imp>0){
    const recentMisses=b.hist.filter(h=>h.g===0 && (h.i>0||h.e>0)).slice(0,3).map(h=>h.m);
    out.push({id:'GEN_NOT_RECORDED',sev:'a',route:'liaison',
      en_t:'Your solar generation wasn\'t recorded this cycle', hi_t:'इस चक्र में आपकी सोलर जनरेशन दर्ज नहीं हुई',
      en:`Your import moved normally — <b>${b.imp.toLocaleString('en-IN')} units</b> — but your generation reading shows no change at all this cycle${recentMisses.length?`, the same as in <b>${recentMisses.map(mLabel).join(', ')}</b>`:''}. That almost always means the site visit captured the import meter but not the solar sub-meter, not that your plant stopped producing. We'd recommend raising a complaint with MSEDCL so they can revisit the site and take the correct reading — we can help you do that.`,
      hi:`आपका इम्पोर्ट सामान्य रूप से बढ़ा — <b>${b.imp.toLocaleString('en-IN')} यूनिट</b> — लेकिन इस चक्र जनरेशन रीडिंग में कोई बदलाव नहीं दिखा${recentMisses.length?`, ठीक वैसे ही जैसे <b>${recentMisses.map(m=>mLabel(m,'hi')).join(', ')}</b> में हुआ था`:''}। इसका मतलब लगभग हमेशा यही होता है कि साइट विज़िट में इम्पोर्ट मीटर तो पढ़ा गया पर सोलर सब-मीटर नहीं — यह नहीं कि आपका प्लांट बनाना बंद हो गया। हम सुझाव देंगे कि MSEDCL के पास शिकायत दर्ज करें ताकि साइट दोबारा देखी जाए और सही रीडिंग ली जाए — हम इसमें मदद कर सकते हैं।`,
      mr_t:'या चक्रात तुमची सौर निर्मिती नोंदली गेली नाही',
      mr:`तुमचा इम्पोर्ट नेहमीप्रमाणे वाढला — <b>${b.imp.toLocaleString('en-IN')} युनिट</b> — पण या चक्रात जनरेशनच्या रीडिंगमध्ये काहीच बदल दिसला नाही${recentMisses.length?`, अगदी तसेच जसे <b>${recentMisses.map(m=>mLabel(m,'mr')).join(', ')}</b> मध्ये झाले होते`:''}. याचा अर्थ जवळपास नेहमीच असा असतो की साइट भेटीत इम्पोर्ट मीटर वाचले गेले पण सौर उप-मीटर नाही — तुमचा संच वीज तयार करणे थांबले असे नाही. MSEDCL कडे तक्रार नोंदवावी अशी आमची सूचना आहे, जेणेकरून ते पुन्हा साइटवर येऊन योग्य रीडिंग घेतील — त्यात आम्ही मदत करू शकतो.`});
  }

  /* This gap is whatever the bill carries beyond this cycle's own tariff
     charge — usually unpaid dues from earlier cycles, but real bills
     have shown it can also fold in a one-time fee (e.g. a solar
     registration charge) alongside genuine arrears. We can prove the
     size of the gap exactly; we can't always prove its composition, so
     the copy stays honest about "other charges on your account" rather
     than asserting it's *all* carried-over usage.

     Whether this *headlines* depends on how big it actually is relative
     to the bill: a real customer's ₹8 credit was showing as the top
     reason ahead of the actual cost driver (e.g. a slab jump) — a
     materiality check below decides where it's pushed. Below the
     threshold it's still shown (further down, not dropped), just not
     as the reason the bill is what it is. */
  /* MSEDCL rounds the final payable to the nearest ₹10, so a gap this
     small is the rounding itself, not money owed — calling it "other
     charges on your account" would be inventing a story about ₹3. It's
     shown as its own rounding line in the charge breakdown instead. */
  /* A zero payable is a real, common state — the account carries enough
     credit to cover the cycle — and it's why such bills print a blank
     amount. Said plainly here, because routing it through the arrears
     wording produces "you had a credit of ₹640.95, so less is payable",
     where the credit equals the charge by construction and the customer
     is left guessing what they owe. */
  const zeroPayable = b.payable===0 && !isUP;
  if(zeroPayable) out.push({id:'ZERO_PAYABLE',sev:'g',route:'l1',
    en_t:'Nothing is payable on this bill', hi_t:'इस बिल पर कुछ भी देय नहीं है',
    en:`This cycle's charge of <b>₹${R.total.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}</b> was covered by credit already on your account, so the amount due is <b>₹0</b>. That is why the amount box on your bill is blank — there is nothing to pay this time.`,
    hi:`इस चक्र का <b>₹${R.total.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}</b> का चार्ज आपके खाते में पहले से मौजूद जमा से पूरा हो गया, इसलिए देय राशि <b>₹0</b> है। इसीलिए बिल पर रकम का खाना खाली है — इस बार कुछ भरना नहीं है।`,
    mr_t:'या देयकावर काहीही देय नाही',
    mr:`या चक्राचा <b>₹${R.total.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}</b> चा आकार तुमच्या खात्यावर आधीच असलेल्या जमेतून भागला, त्यामुळे देय रक्कम <b>₹०</b> आहे. म्हणूनच देयकावरील रकमेचा रकाना रिकामा आहे — यावेळी काहीही भरायचे नाही.`});

  /* Rajasthan prints credit as a negative payable. */
  const inCredit = isRJ && b.payable<0;
  const upCredit = isUP && b.payable<=0;
  if(inCredit) out.push(rjInCredit(a));
  if(upCredit) out.push(upInCredit(a));

  const ROUNDING=5;
  let arrearsDx=null;
  if(!zeroPayable && !inCredit && !upCredit && b.charges && Math.abs(b.charges.arrears)>ROUNDING){
    const owed=b.charges.arrears>0, amt=Math.abs(b.charges.arrears).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),
          cur=R.total.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
    /* When money is owed and the bill's own payment history shows nothing
       came in for months, that gap IS the explanation — and the bill
       prints the date, so it can be said outright instead of offering
       "unpaid dues or a one-time fee" as a guess between two options. */
    const lapsed = owed && a.pay && a.pay.available && a.pay.monthsSince!=null && a.pay.monthsSince>=3;
    const upOwed = owed && isUP ? upArrears(a) : null;
    /* A rebate carried over, or a cycle in credit, explains the line
       better than the age of the last payment does. */
    arrearsDx = upOwed && (upOwed.id==='UP_REBATE_ADJUSTED' || R.total<0) ? upOwed : lapsed ? {id:'PAYMENTS_LAPSED',sev:'a',route:'l1',
      en_t:'Unpaid bills from earlier months are being carried forward', hi_t:'पिछले महीनों के बिना भरे बिल इसमें जुड़ते आ रहे हैं',
      en:`Your last recorded payment was <b>₹${inr0(a.pay.last.amount)}</b> on <b>${niceDate(a.pay.last.date)}</b> — about <b>${a.pay.monthsSince} months</b> before this bill. This cycle's own charge is <b>₹${cur}</b>; the remaining <b>₹${amt}</b> is the balance carried forward since then, not new usage.`,
      hi:`आपका आख़िरी दर्ज भुगतान <b>₹${inr0(a.pay.last.amount)}</b> था, <b>${niceDate(a.pay.last.date)}</b> को — इस बिल से लगभग <b>${a.pay.monthsSince} महीने</b> पहले। इस चक्र का अपना चार्ज <b>₹${cur}</b> है; बाकी <b>₹${amt}</b> तब से आगे बढ़ता आया बकाया है, नया इस्तेमाल नहीं।`,
      mr_t:'मागील महिन्यांची न भरलेली देयके पुढे येत आहेत',
      mr:`तुमचा शेवटचा नोंदलेला भरणा <b>₹${inr0(a.pay.last.amount)}</b> होता, <b>${niceDate(a.pay.last.date)}</b> रोजी — या देयकाच्या सुमारे <b>${a.pay.monthsSince} महिने</b> आधी. या चक्राचा स्वतःचा आकार <b>₹${cur}</b> आहे; उरलेले <b>₹${amt}</b> तेव्हापासून पुढे येत असलेली थकबाकी आहे, नवीन वापर नाही.`}
    : upOwed ? upOwed
    : owed ? {id:'ARREARS_DUE',sev:'a',route:'l1',
      en_t:'Part of this bill is not this cycle\'s usage', hi_t:'इस बिल का कुछ हिस्सा इस चक्र के इस्तेमाल का नहीं है',
      en:`This cycle's own charge is <b>₹${cur}</b>. The rest — <b>₹${amt}</b> — is other charges on your account, such as unpaid dues from earlier bills or a one-time fee, not new usage. Send us the bill and we'll help you see exactly what it's for.`,
      hi:`इस चक्र का अपना चार्ज <b>₹${cur}</b> है। बाकी <b>₹${amt}</b> आपके खाते के अन्य चार्ज हैं — जैसे पुराना बकाया या कोई एक बार का शुल्क — नया इस्तेमाल नहीं। बिल भेजिए, हम बताएँगे कि यह किस लिए है।`,
      mr_t:'या देयकाचा काही भाग या चक्राचा वापर नाही',
      mr:`या चक्राचा स्वतःचा आकार <b>₹${cur}</b> आहे. उरलेले <b>₹${amt}</b> तुमच्या खात्यावरील इतर आकार आहेत — जसे मागील थकबाकी किंवा एखादे एकदाच लागणारे शुल्क — नवीन वापर नाही. देयक पाठवा, ते नेमके कशासाठी आहे ते पाहण्यात आम्ही मदत करू.`}
    : {id:'ARREARS_CREDIT',sev:'g',route:'l1',
      en_t:'A credit on your account reduced this bill', hi_t:'आपके खाते के जमा ने यह बिल घटाया',
      en:`This cycle's own charge is <b>₹${cur}</b>, but you had a credit of <b>₹${amt}</b> on your account, so less is payable now.`,
      hi:`इस चक्र का अपना चार्ज <b>₹${cur}</b> है, लेकिन आपके खाते में <b>₹${amt}</b> जमा था, इसलिए अब कम देना है।`,
      mr_t:'खात्यावरील जमेमुळे हे देयक कमी झाले',
      mr:`या चक्राचा स्वतःचा आकार <b>₹${cur}</b> आहे, पण तुमच्या खात्यावर <b>₹${amt}</b> जमा होते, त्यामुळे आता कमी भरायचे आहे.`};
  }
  const arrearsMaterial = arrearsDx && Math.abs(b.charges.arrears) >= Math.max(50, R.total*0.08);
  if(arrearsMaterial) out.push(arrearsDx);

  /* A bill covering unusually many days is, structurally, a multi-month
     bill — that should be visible immediately alongside RETRO_ADJUSTMENT
     and GEN_NOT_RECORDED above, not buried near the bottom behind
     secondary cost-driver explanations. */
  if(bp>1.15) out.push({id:'LONG_PERIOD',sev:'a',route:'l1',
    en_t:'This bill covers '+b.days+' days, not a normal month', hi_t:'यह बिल '+b.days+' दिन का है, सामान्य महीने का नहीं',
    en:`Reading dates run <b>${b.days} days</b> apart — more than a normal ~30-day cycle. More days means more units, and a bigger bill, in one go.`,
    hi:`रीडिंग की तारीखों में <b>${b.days} दिन</b> का फ़र्क़ है — सामान्य ~30 दिन से ज़्यादा। ज़्यादा दिन यानी एक ही बिल में ज़्यादा यूनिट और बड़ा बिल।`,
    mr_t:'हे देयक '+b.days+' दिवसांचे आहे, नेहमीच्या महिन्याचे नाही',
    mr:`रीडिंगच्या तारखांमध्ये <b>${b.days} दिवसांचे</b> अंतर आहे — नेहमीच्या ~३० दिवसांच्या चक्रापेक्षा जास्त. जास्त दिवस म्हणजे एकाच वेळी जास्त युनिट, आणि मोठे देयक.`});

  /* a month with no reading at all isn't a month with no usage — the
     meter kept counting, and MSEDCL folds those units into whichever
     bill it next actually reads. When that "next bill" is this one
     (the immediately preceding cycle is itself a zero month), this
     bill's own units and usage are inflated by the backlog, so the
     growth-comparison rules below must not mistake that for organic
     growth. */
  const followsZeroMonth = a.prev && a.prev.i===0 && a.prev.e===0 && a.prev.g===0;
  if(a.zeroMonths.length) out.push({id:'MISSING_READ',sev:'a',route:'liaison',
    en_t:'Your meter was not read in '+a.zeroMonths.map(mLabel).join(', '), hi_t:'आपका मीटर '+a.zeroMonths.map(mLabel).join(', ')+' में नहीं पढ़ा गया',
    en: followsZeroMonth
      ? `No reading was recorded for <b>${a.zeroMonths.map(mLabel).join(', ')}</b> — the meter simply wasn't visited, not that nothing was used. Those units didn't disappear: they're bundled into this cycle's reading, which is why this bill's units run higher than a typical month. This is a DISCOM reading issue and we can help you raise it.`
      : `No reading was recorded for <b>${a.zeroMonths.map(mLabel).join(', ')}</b>. Those units don't disappear — they get added to a later bill, which is why one month looks unusually large. This is a DISCOM reading issue and we can help you raise it.`,
    hi: followsZeroMonth
      ? `<b>${a.zeroMonths.map(m=>mLabel(m,'hi')).join(', ')}</b> की रीडिंग दर्ज नहीं हुई — मीटर देखा ही नहीं गया, इस्तेमाल शून्य नहीं था। वे यूनिट इसी बिल में जुड़ गई हैं, इसलिए यह बिल सामान्य से बड़ा है। यह DISCOM की रीडिंग की बात है — इसे उठाने में हम मदद करेंगे।`
      : `<b>${a.zeroMonths.map(m=>mLabel(m,'hi')).join(', ')}</b> की रीडिंग दर्ज नहीं हुई। वे यूनिट किसी अगले बिल में जुड़ जाती हैं, इसलिए एक महीना बड़ा दिखता है। यह DISCOM की रीडिंग की बात है — इसे उठाने में हम मदद करेंगे।`,
    mr_t:'तुमचे मीटर '+a.zeroMonths.map(m=>mLabel(m,'mr')).join(', ')+' मध्ये वाचले गेले नाही',
    mr: followsZeroMonth
      ? `<b>${a.zeroMonths.map(m=>mLabel(m,'mr')).join(', ')}</b> ची रीडिंग नोंदली गेली नाही — मीटरकडे कोणी गेलेच नाही, वापर शून्य होता असे नाही. ती युनिट नाहीशी झाली नाहीत: ती याच चक्राच्या रीडिंगमध्ये एकत्र आली आहेत, म्हणूनच या देयकाची युनिट नेहमीपेक्षा जास्त आहेत. ही DISCOM च्या रीडिंगची बाब आहे — ती मांडण्यात आम्ही मदत करू.`
      : `<b>${a.zeroMonths.map(m=>mLabel(m,'mr')).join(', ')}</b> ची रीडिंग नोंदली गेली नाही. ती युनिट नाहीशी होत नाहीत — पुढच्या एखाद्या देयकात जोडली जातात, म्हणून एक महिना नेहमीपेक्षा मोठा दिसतो. ही DISCOM च्या रीडिंगची बाब आहे — ती मांडण्यात आम्ही मदत करू.`});

  if(b.continuity===false) out.push({id:'METER_CHANGE',sev:'a',route:'liaison',
    en_t:'Your meter was replaced during this period', hi_t:'इस अवधि में आपका मीटर बदला गया',
    en:`The previous reading on this bill is <b>0</b>, which happens when a meter is changed. Old and new readings are still being reconciled, so the units here span more than one month.`,
    hi:`इस बिल पर पिछली रीडिंग <b>0</b> है — यह मीटर बदलने पर होता है। पुरानी और नई रीडिंग का मिलान बाकी है, इसलिए यूनिट एक से ज़्यादा महीने की हैं।`,
    mr_t:'या कालावधीत तुमचे मीटर बदलले गेले',
    mr:`या देयकावरील मागील रीडिंग <b>०</b> आहे, जे मीटर बदलले की होते. जुन्या आणि नव्या रीडिंगचा मेळ अजून घातला जात आहे, त्यामुळे इथली युनिट एकापेक्षा जास्त महिन्यांची आहेत.`});

  /* Low generation is often *why* import went up, not just a separate
     fact sitting next to it: same usage, less solar to cover it, more
     drawn from the grid. Checked before the generic growth rules so
     that when it applies, the bill leads with the actual cause instead
     of "you used more" (demand-side) when the real story is
     supply-side. Suppressed for a bill still catching up on a missed
     reading, where the import figure itself isn't a clean signal. */
  const genDrop = a.genPlausible && a.yieldMedian && a.yield<.85*a.yieldMedian;
  let genDrivesImport=false;
  if(genDrop && a.impBaselineOk && !followsZeroMonth){
    const impGr=Math.round((b.imp/a.impMean3-1)*100);
    const consGr=a.consMean3?Math.round((a.consumption/a.consMean3-1)*100):null;
    if(impGr>=15 && (consGr===null||consGr<10)){
      genDrivesImport=true;
      const genShort=Math.round((1-a.yield/a.yieldMedian)*100);
      out.push({id:'GEN_DRIVES_IMPORT',sev:'b',route:'l1',
        en_t:'Lower solar generation pushed up what you drew from the grid', hi_t:'कम सोलर जनरेशन से ग्रिड से ज़्यादा बिजली लेनी पड़ी',
        en:`Your home's usage was about the same as usual, but your solar made <b>${a.gen.current} units</b> this cycle — about ${genShort}% below your typical level. With less solar available, you drew <b>${b.imp} units</b> from the grid instead, up ${impGr}% from your recent average of <b>${a.impMean3}</b>.`,
        hi:`आपके घर का इस्तेमाल हमेशा जैसा ही रहा, लेकिन इस बार सोलर ने सिर्फ़ <b>${a.gen.current} यूनिट</b> बनाईं — आपके सामान्य स्तर से लगभग ${genShort}% कम। सोलर कम मिलने से आपने ग्रिड से <b>${b.imp} यूनिट</b> लीं, जो हाल के औसत <b>${a.impMean3}</b> से ${impGr}% ज़्यादा है।`,
        mr_t:'कमी सौर निर्मितीमुळे ग्रिडमधून जास्त वीज घ्यावी लागली',
        mr:`तुमच्या घराचा वापर नेहमीसारखाच होता, पण या चक्रात सौर संचाने फक्त <b>${a.gen.current} युनिट</b> तयार केली — तुमच्या नेहमीच्या पातळीपेक्षा सुमारे ${genShort}% कमी. सौर ऊर्जा कमी मिळाल्याने तुम्ही ग्रिडमधून <b>${b.imp} युनिट</b> घेतली, जी अलीकडच्या सरासरी <b>${a.impMean3}</b> पेक्षा ${impGr}% जास्त आहे.`});
    }
  }

  /* only suppressed when GEN_DRIVES_IMPORT actually fired above — a low-
     generation cycle where consumption *also* genuinely grew must still
     get this rule, not be silently dropped just because generation was
     also low. */
  if(a.genPlausible && a.consBaselineOk && !genDrivesImport && !followsZeroMonth){
    const gr=Math.round((a.consumption/a.consMean3-1)*100);
    /* "in line with your recent months" is a claim about generation, so
       for Rajasthan it is made only when it is true. The older engines
       still make it unconditionally; their output is unchanged here. */
    const sameGen = !(isRJ || isUP) || a.genInLine;
    if(gr>=15) out.push({id:'CONSUMPTION_GROWTH',sev:'b',route:'l1',
      en_t:'Your home used more electricity this cycle', hi_t:'इस बार आपके घर ने ज़्यादा बिजली इस्तेमाल की',
      en:`Your home used <b>${a.consumption.toLocaleString('en-IN')} units</b> against a recent average of <b>${a.consMean3.toLocaleString('en-IN')}</b> — up ${gr}%. Your solar made <b>${a.gen.current}</b> of those${sameGen?', in line with your own recent months, so the rest came from the grid':'; the rest came from the grid'}.`,
      hi:`आपके घर ने <b>${a.consumption.toLocaleString('en-IN')} यूनिट</b> इस्तेमाल कीं, जबकि हाल का औसत <b>${a.consMean3.toLocaleString('en-IN')}</b> है — ${gr}% ज़्यादा। सोलर ने <b>${a.gen.current}</b> यूनिट बनाईं${sameGen?', जो पिछले महीनों जैसी ही हैं':''}। बाकी ग्रिड से आईं।`,
      mr_t:'या चक्रात तुमच्या घराने जास्त वीज वापरली',
      mr:`तुमच्या घराने <b>${a.consumption.toLocaleString('en-IN')} युनिट</b> वापरली, तर अलीकडची सरासरी <b>${a.consMean3.toLocaleString('en-IN')}</b> आहे — ${gr}% जास्त. त्यातली <b>${a.gen.current}</b> युनिट तुमच्या सौर संचाने तयार केली${sameGen?', जी तुमच्या मागील महिन्यांप्रमाणेच आहेत':''}; उरलेली ग्रिडमधून आली.`});
  }

  if(a.genPlausible && a.yieldMedian && a.yield<.7*a.yieldMedian) out.push({id:'GEN_BELOW_BASELINE',sev:'a',route:'com',
    en_t:'Your generation looks lower than your own recent months', hi_t:'आपकी जनरेशन पिछले महीनों से कम लग रही है',
    en:`Your plant made <b>${a.gen.current}</b> units this cycle — about ${Math.round((1-a.yield/a.yieldMedian)*100)}% below your own typical level. A bill can't confirm plant health, so we'd like to send someone to check.`,
    hi:`इस बार प्लांट ने <b>${a.gen.current}</b> यूनिट बनाईं — आपके सामान्य स्तर से लगभग ${Math.round((1-a.yield/a.yieldMedian)*100)}% कम। बिल से प्लांट की सेहत तय नहीं होती, इसलिए हम जाँच के लिए किसी को भेजना चाहेंगे।`,
    mr_t:'तुमची सौर निर्मिती तुमच्याच मागील महिन्यांपेक्षा कमी दिसते',
    mr:`या चक्रात तुमच्या संचाने <b>${a.gen.current}</b> युनिट तयार केली — तुमच्या नेहमीच्या पातळीपेक्षा सुमारे ${Math.round((1-a.yield/a.yieldMedian)*100)}% कमी. देयकावरून संचाची स्थिती नक्की सांगता येत नाही, त्यामुळे तपासणीसाठी कोणाला तरी पाठवावे असे आम्हाला वाटते.`});

  if(a.genPlausible && a.gen.current>0 && (b.exp/a.gen.current)>.55 && b.imp>a.gen.current) out.push({id:'LOW_SELF_CONSUMPTION',sev:'b',route:'l1',
    en_t:'Most of your solar went to the grid, not into your house', hi_t:'आपकी ज़्यादातर सोलर बिजली घर में नहीं, ग्रिड में गई',
    en:`Your solar sent <b>${b.exp}</b> of its <b>${a.gen.current}</b> units to the grid, and you still drew <b>${b.imp}</b> units back. That pattern means most of your usage happens after dark, when solar can't help. Running the washing machine, geyser or pump during daylight would cut this bill directly.`,
    hi:`सोलर की <b>${a.gen.current}</b> में से <b>${b.exp}</b> यूनिट ग्रिड में गईं, और आपने <b>${b.imp}</b> यूनिट वापस लीं। इसका मतलब ज़्यादातर इस्तेमाल रात में होता है। वॉशिंग मशीन, गीज़र या पंप दिन में चलाने से यह बिल सीधे घटेगा।`,
    mr_t:'तुमची बहुतांश सौर वीज घरात न वापरता ग्रिडला गेली',
    mr:`तुमच्या सौर संचाच्या <b>${a.gen.current}</b> युनिटपैकी <b>${b.exp}</b> युनिट ग्रिडला गेली, आणि तरीही तुम्ही <b>${b.imp}</b> युनिट परत घेतली. याचा अर्थ तुमचा बहुतेक वापर सूर्यास्तानंतर होतो, जेव्हा सौर ऊर्जेचा उपयोग होत नाही. वॉशिंग मशीन, गीझर किंवा पंप दिवसा चालवल्यास हे देयक थेट कमी होईल.`});

  /* Kanpur prints no past generation, so import is the only thing that
     can be compared even when this month's generation is known. */
  if((!a.genPlausible || (isUP && a.consMean3==null)) && a.impBaselineOk && !followsZeroMonth && !(isUP && b.days>45)){
    const gr=Math.round((b.imp/a.impMean3-1)*100);
    if(gr>=15) out.push({id:'IMPORT_GROWTH',sev:'b',route:'l1',
      en_t:'You drew more from the grid this cycle', hi_t:'इस बार आपने ग्रिड से ज़्यादा बिजली ली',
      en:`Your grid import was <b>${b.imp}</b> units against a recent average of <b>${a.impMean3}</b> — up ${gr}%.`,
      hi:`ग्रिड से आयात <b>${b.imp}</b> यूनिट रहा, हाल के औसत <b>${a.impMean3}</b> से ${gr}% ज़्यादा।`,
      mr_t:'या चक्रात तुम्ही ग्रिडमधून जास्त वीज घेतली',
      mr:`ग्रिडमधून घेतलेली वीज <b>${b.imp}</b> युनिट होती, तर अलीकडची सरासरी <b>${a.impMean3}</b> आहे — ${gr}% जास्त.`});
  }

  if(isRJ) out.push(...rjCycle(a));
  if(isUP) out.push(...upCycle(a));

  if(b.bankOpening>0 && !isUP) out.push({id:'BANK_EXHAUSTED',sev:'b',route:'l1',
    en_t:'Your banked units were used up', hi_t:'आपकी बैंक की गई यूनिट खत्म हो गईं',
    en:`You carried <b>${b.bankOpening}</b> banked units into this cycle and they were fully set off, so you were billed for <b>${b.billedUnits}</b> instead of <b>${b.imp-b.exp}</b>. Next month starts without that cushion.`,
    hi:`इस बार <b>${b.bankOpening}</b> बैंक यूनिट आगे आई थीं और पूरी एडजस्ट हो गईं, इसलिए <b>${b.imp-b.exp}</b> की जगह <b>${b.billedUnits}</b> यूनिट का बिल बना। अगले महीने यह सहारा नहीं होगा।`,
    mr_t:'बँकेत जमा असलेली युनिट संपली',
    mr:`या चक्रात <b>${b.bankOpening}</b> बँक युनिट पुढे आली होती आणि ती पूर्णपणे समायोजित झाली, त्यामुळे <b>${b.imp-b.exp}</b> ऐवजी <b>${b.billedUnits}</b> युनिटचे देयक लागले. पुढचा महिना या आधाराशिवाय सुरू होईल.`});

  /* Suppressed for MP on two independent grounds, either of which alone
     would rule it out: the slab rates are not yet confirmed on every
     bill (two of thirteen do not reproduce), and MP's consumption
     history prints the IMPORT register difference rather than net units,
     so `a.prev` is not comparable with this cycle's net figure at all. */
  /* Not for Rajasthan: its total moves with duty on home use and a
     scheme that steps at 100 and 200 units, so a change in the bill
     cannot be put down to the slabs alone. */
  /* Nor for Kanpur: its history is gross import, not net units. */
  if(!isRJ && !isUP && a.prev && a.totalUnits>0 && !(isMP && !MP_RATES_CONFIRMED)){
    const pu=a.prev.i-a.prev.e;
    if(pu>0 && a.totalUnits>pu){
      const du=Math.round((a.totalUnits/pu-1)*100), pr=E.reconstruct({...b,totalUnits:pu}).total, cr=R.total;
      /* Each state's own first and top slab, and its own rate function —
         quoting MSEDCL's 100/500 boundaries on an MP bill would name
         slab edges that bill does not have. */
      const mr_=E.rate;
      const loU=isMP?50:Math.round(100*bp), hiU=isMP?300:Math.round(500*bp);
      const loR=mr_(10,b), hiR=mr_(isMP?400:600*bp,b);
      const dr=Math.round((cr/pr-1)*100);
      if(dr-du>=8 && loR!=null && hiR!=null) out.push({id:'SLAB_ESCALATION',sev:'b',route:'l1',
        en_t:'Units rose '+du+'%, but the bill rose '+dr+'%', hi_t:'यूनिट '+du+'% बढ़ीं, लेकिन बिल '+dr+'% बढ़ा',
        en:`Electricity is not priced at a flat rate. Your first <b>${loU}</b> units cost about <b>₹${loR.toFixed(2)}</b> each, all charges in. Above <b>${hiU}</b> units each one costs about <b>₹${hiR.toFixed(2)}</b>. That is why a ${du}% rise in units produced a ${dr}% rise in the bill.`,
        hi:`बिजली का रेट एक जैसा नहीं होता। पहली <b>${loU}</b> यूनिट लगभग <b>₹${loR.toFixed(2)}</b> प्रति यूनिट पड़ती हैं। <b>${hiU}</b> यूनिट के ऊपर हर यूनिट लगभग <b>₹${hiR.toFixed(2)}</b> की। इसीलिए ${du}% ज़्यादा यूनिट पर बिल ${dr}% बढ़ा।`,
        mr_t:'युनिट '+du+'% वाढली, पण देयक '+dr+'% वाढले',
        mr:`विजेचा दर सगळीकडे सारखा नसतो. तुमची पहिली <b>${loU}</b> युनिट सर्व आकारांसह प्रत्येकी सुमारे <b>₹${loR.toFixed(2)}</b> पडतात. <b>${hiU}</b> युनिटच्या पुढे प्रत्येक युनिट सुमारे <b>₹${hiR.toFixed(2)}</b> ची पडते. म्हणूनच युनिटमधील ${du}% वाढीने देयक ${dr}% वाढले.`});
    }
  }

  /* MP has no wheeling charge, and its duty is not a flat percentage,
     so neither the figure nor the wording of the MSEDCL floor applies.

     This rule used to tell MP customers their fixed charge was "based
     on your sanctioned load" and "owed in full even in a month where
     you import nothing". Both are false: above 150 units MP derives the
     charge from import at Rs 30 per 15 units, so it is neither fixed
     nor tied to sanctioned load. Saying otherwise told a solar customer
     their fixed charge was beyond reach when in fact it is one of the
     things importing less actually reduces. */
  if(isRJ){
    out.push(...rjStanding(a));
  } else if(isUP){
    out.push(...upStanding(a));
  } else if(isMP){
    const mfx=(b.charges&&b.charges.fixed)||0, mduty=(b.charges&&b.charges.duty)||0, mfp=(b.charges&&b.charges.fppas)||0;
    out.push({id:'MP_CHARGE_FLOOR',sev:'g',route:'l1',
      en_t:'Your "fixed" charge is not fixed', hi_t:'आपका "फिक्स्ड" चार्ज फिक्स नहीं है',
      en:`The line called "fixed charges" on your ${DNAME} bill — <b>₹${inr0(mfx)}</b> here — is not actually fixed. Above 150 units ${DNAME} works it out from how much you import, at <b>₹30</b> for every <b>15</b> units, so it rises and falls with your usage like everything else. Electricity duty (<b>₹${inr0(mduty)}</b> here) and the fuel &amp; power purchase surcharge (<b>₹${inr0(mfp)}</b>) are charged on top of your energy units. So importing less cuts three lines on this bill, not one.`,
      hi:`आपके ${DNAME} बिल पर जो "फिक्स्ड चार्ज" लिखा है — यहाँ <b>₹${inr0(mfx)}</b> — वह असल में फिक्स नहीं है। 150 यूनिट से ऊपर ${DNAME} इसे आपके इम्पोर्ट से तय करती है, हर <b>15</b> यूनिट पर <b>₹30</b>, इसलिए यह भी आपकी खपत के साथ घटता-बढ़ता है। बिजली ड्यूटी (यहाँ <b>₹${inr0(mduty)}</b>) और फ्यूल एवं पावर परचेज़ सरचार्ज (<b>₹${inr0(mfp)}</b>) आपकी यूनिट पर अलग से लगते हैं। यानी इम्पोर्ट घटाने से इस बिल की एक नहीं, तीन लाइनें घटती हैं।`,
      mr_t:'"स्थिर" आकार प्रत्यक्षात स्थिर नाही',
      mr:`तुमच्या ${DNAME} देयकावरील "स्थिर आकार" — येथे <b>₹${inr0(mfx)}</b> — प्रत्यक्षात स्थिर नाही. 150 युनिटच्या पुढे ${DNAME} तो तुमच्या आयातीवरून ठरवते, दर <b>15</b> युनिटमागे <b>₹30</b>, त्यामुळे तोही तुमच्या वापरानुसार कमी-जास्त होतो. वीज शुल्क (येथे <b>₹${inr0(mduty)}</b>) आणि इंधन व वीज खरेदी अधिभार (<b>₹${inr0(mfp)}</b>) युनिटवर वेगळे लागतात. म्हणजे आयात कमी केल्याने या देयकाची एक नव्हे, तीन ओळी कमी होतात.`});
  } else {
  const fx=fixedOf(b), floor=Math.round(fx*(1+DUTY));
  out.push({id:'CHARGE_FLOOR',sev:'g',route:'l1',
    en_t:'What you pay even at zero units', hi_t:'शून्य यूनिट पर भी कितना देना होता है',
    en:`Every MSEDCL connection carries a fixed charge of <b>₹${fx}</b> plus 16% duty — about <b>₹${floor}</b> a month even if you import nothing. On top of that a wheeling charge of <b>₹${WHEEL.toFixed(2)}</b> applies to every net unit you take from the grid: <b>₹${R.wheeling.toFixed(2)}</b> on this bill. Solar reduces your bill; it cannot remove these.`,
    hi:`हर MSEDCL कनेक्शन पर <b>₹${fx}</b> फिक्स्ड चार्ज और 16% ड्यूटी लगती है — यानी शून्य यूनिट पर भी लगभग <b>₹${floor}</b> महीना। इसके अलावा ग्रिड से ली गई हर नेट यूनिट पर <b>₹${WHEEL.toFixed(2)}</b> व्हीलिंग चार्ज: इस बिल में <b>₹${R.wheeling.toFixed(2)}</b>। सोलर बिल घटाता है, इन्हें हटाता नहीं।`,
    mr_t:'शून्य युनिटवरही किती भरावे लागते',
    mr:`प्रत्येक MSEDCL जोडणीवर <b>₹${fx}</b> स्थिर आकार आणि त्यावर १६% वीज शुल्क लागते — म्हणजे ग्रिडमधून काहीही न घेताही महिन्याला सुमारे <b>₹${floor}</b>. त्याशिवाय ग्रिडमधून घेतलेल्या प्रत्येक निव्वळ युनिटवर <b>₹${WHEEL.toFixed(2)}</b> वहन आकार: या देयकात <b>₹${R.wheeling.toFixed(2)}</b>. सौर ऊर्जा देयक कमी करते, हे आकार काढून टाकत नाही.`});
  }

  /* An immaterial arrears/credit is still worth showing, but it goes
     after CHARGE_FLOOR — which always fires — so it can never end up as
     the headline. Ordering it before CHARGE_FLOOR wasn't enough: on a
     quiet bill where no cost-driver rule fires, "the bottom of the list"
     was still position 0, and a real ₹3.78 rounding gap was being
     presented to a customer as the main reason for their bill. */
  if(arrearsDx && !arrearsMaterial) out.push(arrearsDx);

  return out;
}

module.exports = { diagnose };
