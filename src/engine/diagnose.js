const { WHEEL, DUTY, marginalRate, reconstruct, facOf, fixedOf } = require('./tariff.js');
const { mLabel, niceDate, inr0 } = require('../util.js');

/* ============================================================
   DIAGNOSIS RULES — ordered. First match is the headline.
   ============================================================ */
function diagnose(a){
  const b=a.bill, out=[], R=a.recon, bp=b.bp, fac=facOf(b);

  if(a.confidence==='LOW') out.push({id:'RECON_FAIL',sev:'r',route:'bill-expert',
    en_t:"We couldn't read this bill confidently", hi_t:'हम यह बिल पूरे भरोसे से नहीं पढ़ पाए',
    en:`Something in this bill doesn't reconcile — ${a.fails[0].toLowerCase()}. We'd rather not give you a misleading answer, so a person will look at it and call you within 24 hours.`,
    hi:`इस बिल में कुछ मेल नहीं खा रहा। आपको गलत जवाब देने के बजाय हम चाहेंगे कि कोई व्यक्ति इसे देखे — 24 घंटे में कॉल आएगी।`,
    mr_t:'हे देयक आम्ही पूर्ण खात्रीने वाचू शकलो नाही',
    mr:`या देयकात काहीतरी जुळत नाही. तुम्हाला चुकीचे उत्तर देण्यापेक्षा कोणीतरी ते प्रत्यक्ष पाहावे असे आम्हाला वाटते — २४ तासांत फोन येईल.`});

  if(b.adjusted>0) out.push({id:'RETRO_ADJUSTMENT',sev:'a',route:'liaison',
    en_t:'Most of this bill is for earlier months, not this one', hi_t:'यह बिल ज़्यादातर पुराने महीनों का है, इस महीने का नहीं',
    en:`MSEDCL has added <b>${b.adjusted.toLocaleString('en-IN')} units</b> to this bill for periods that were never billed earlier. This cycle on its own came to <b>${b.billedUnits} units</b>${b.billedUnits<0?' — meaning you actually sent more to the grid than you took':''}. Because all those units landed in one cycle, they were charged at the top slab instead of being spread across the months they belong to. We'll help you take that up with MSEDCL.`,
    hi:`MSEDCL ने इस बिल में <b>${b.adjusted.toLocaleString('en-IN')} यूनिट</b> पुराने महीनों की जोड़ी हैं। इस महीने का अपना हिसाब सिर्फ़ <b>${b.billedUnits} यूनिट</b> था। सारी यूनिट एक ही बिल में आने से सबसे ऊँचे स्लैब पर चार्ज हुईं। हम MSEDCL के साथ यह उठाने में आपकी मदद करेंगे।`,
    mr_t:'हे देयक बहुतांशी मागील महिन्यांचे आहे, या महिन्याचे नाही',
    mr:`MSEDCL ने या देयकात <b>${b.adjusted.toLocaleString('en-IN')} युनिट</b> अशा काळाची जोडली आहेत ज्यांचे देयक आधी कधीच आले नव्हते. या चक्राचा स्वतःचा हिशोब फक्त <b>${b.billedUnits} युनिट</b> होता${b.billedUnits<0?' — म्हणजे तुम्ही ग्रिडमधून घेतल्यापेक्षा जास्त पाठवले':''}. ती सर्व युनिट एकाच चक्रात आल्याने, ज्या महिन्यांची ती आहेत त्यांत विभागून न लावता सर्वात वरच्या टप्प्यावर आकारली गेली. हे MSEDCL कडे मांडण्यात आम्ही मदत करू.`});

  /* Import moved normally but generation reads exactly 0 — for an
     installed, operational plant, a genuine zero across a whole cycle
     is implausible; this is almost always the site-visit reading the
     import meter but not the solar sub-meter, not the plant producing
     nothing. Real-world case: MSEB read import correctly but left
     generation/export unread, and it recurred across several cycles
     until raised as a complaint. Checked before arrears/credit so a
     genuine reading problem isn't buried under a routine, often-tiny
     balance-carryover note. */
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
  const zeroPayable = b.payable===0;
  if(zeroPayable) out.push({id:'ZERO_PAYABLE',sev:'g',route:'l1',
    en_t:'Nothing is payable on this bill', hi_t:'इस बिल पर कुछ भी देय नहीं है',
    en:`This cycle's charge of <b>₹${R.total.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}</b> was covered by credit already on your account, so the amount due is <b>₹0</b>. That is why the amount box on your bill is blank — there is nothing to pay this time.`,
    hi:`इस चक्र का <b>₹${R.total.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}</b> का चार्ज आपके खाते में पहले से मौजूद जमा से पूरा हो गया, इसलिए देय राशि <b>₹0</b> है। इसीलिए बिल पर रकम का खाना खाली है — इस बार कुछ भरना नहीं है।`,
    mr_t:'या देयकावर काहीही देय नाही',
    mr:`या चक्राचा <b>₹${R.total.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}</b> चा आकार तुमच्या खात्यावर आधीच असलेल्या जमेतून भागला, त्यामुळे देय रक्कम <b>₹०</b> आहे. म्हणूनच देयकावरील रकमेचा रकाना रिकामा आहे — यावेळी काहीही भरायचे नाही.`});

  const ROUNDING=5;
  let arrearsDx=null;
  if(!zeroPayable && b.charges && Math.abs(b.charges.arrears)>ROUNDING){
    const owed=b.charges.arrears>0, amt=Math.abs(b.charges.arrears).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),
          cur=R.total.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
    /* When money is owed and the bill's own payment history shows nothing
       came in for months, that gap IS the explanation — and the bill
       prints the date, so it can be said outright instead of offering
       "unpaid dues or a one-time fee" as a guess between two options. */
    const lapsed = owed && a.pay && a.pay.available && a.pay.monthsSince!=null && a.pay.monthsSince>=3;
    arrearsDx = lapsed ? {id:'PAYMENTS_LAPSED',sev:'a',route:'l1',
      en_t:'Unpaid bills from earlier months are being carried forward', hi_t:'पिछले महीनों के बिना भरे बिल इसमें जुड़ते आ रहे हैं',
      en:`Your last recorded payment was <b>₹${inr0(a.pay.last.amount)}</b> on <b>${niceDate(a.pay.last.date)}</b> — about <b>${a.pay.monthsSince} months</b> before this bill. This cycle's own charge is <b>₹${cur}</b>; the remaining <b>₹${amt}</b> is the balance carried forward since then, not new usage.`,
      hi:`आपका आख़िरी दर्ज भुगतान <b>₹${inr0(a.pay.last.amount)}</b> था, <b>${niceDate(a.pay.last.date)}</b> को — इस बिल से लगभग <b>${a.pay.monthsSince} महीने</b> पहले। इस चक्र का अपना चार्ज <b>₹${cur}</b> है; बाकी <b>₹${amt}</b> तब से आगे बढ़ता आया बकाया है, नया इस्तेमाल नहीं।`,
      mr_t:'मागील महिन्यांची न भरलेली देयके पुढे येत आहेत',
      mr:`तुमचा शेवटचा नोंदलेला भरणा <b>₹${inr0(a.pay.last.amount)}</b> होता, <b>${niceDate(a.pay.last.date)}</b> रोजी — या देयकाच्या सुमारे <b>${a.pay.monthsSince} महिने</b> आधी. या चक्राचा स्वतःचा आकार <b>₹${cur}</b> आहे; उरलेले <b>₹${amt}</b> तेव्हापासून पुढे येत असलेली थकबाकी आहे, नवीन वापर नाही.`}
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
    if(gr>=15) out.push({id:'CONSUMPTION_GROWTH',sev:'b',route:'l1',
      en_t:'Your home used more electricity this cycle', hi_t:'इस बार आपके घर ने ज़्यादा बिजली इस्तेमाल की',
      en:`Your home used <b>${a.consumption.toLocaleString('en-IN')} units</b> against a recent average of <b>${a.consMean3.toLocaleString('en-IN')}</b> — up ${gr}%. Your solar made <b>${a.gen.current}</b> of those, in line with your own recent months, so the rest came from the grid.`,
      hi:`आपके घर ने <b>${a.consumption.toLocaleString('en-IN')} यूनिट</b> इस्तेमाल कीं, जबकि हाल का औसत <b>${a.consMean3.toLocaleString('en-IN')}</b> है — ${gr}% ज़्यादा। सोलर ने <b>${a.gen.current}</b> यूनिट बनाईं, जो पिछले महीनों जैसी ही हैं। बाकी ग्रिड से आईं।`,
      mr_t:'या चक्रात तुमच्या घराने जास्त वीज वापरली',
      mr:`तुमच्या घराने <b>${a.consumption.toLocaleString('en-IN')} युनिट</b> वापरली, तर अलीकडची सरासरी <b>${a.consMean3.toLocaleString('en-IN')}</b> आहे — ${gr}% जास्त. त्यातली <b>${a.gen.current}</b> युनिट तुमच्या सौर संचाने तयार केली, जी तुमच्या मागील महिन्यांप्रमाणेच आहेत; उरलेली ग्रिडमधून आली.`});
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

  if(!a.genPlausible && a.impBaselineOk && !followsZeroMonth){
    const gr=Math.round((b.imp/a.impMean3-1)*100);
    if(gr>=15) out.push({id:'IMPORT_GROWTH',sev:'b',route:'l1',
      en_t:'You drew more from the grid this cycle', hi_t:'इस बार आपने ग्रिड से ज़्यादा बिजली ली',
      en:`Your grid import was <b>${b.imp}</b> units against a recent average of <b>${a.impMean3}</b> — up ${gr}%.`,
      hi:`ग्रिड से आयात <b>${b.imp}</b> यूनिट रहा, हाल के औसत <b>${a.impMean3}</b> से ${gr}% ज़्यादा।`,
      mr_t:'या चक्रात तुम्ही ग्रिडमधून जास्त वीज घेतली',
      mr:`ग्रिडमधून घेतलेली वीज <b>${b.imp}</b> युनिट होती, तर अलीकडची सरासरी <b>${a.impMean3}</b> आहे — ${gr}% जास्त.`});
  }

  if(b.bankOpening>0) out.push({id:'BANK_EXHAUSTED',sev:'b',route:'l1',
    en_t:'Your banked units were used up', hi_t:'आपकी बैंक की गई यूनिट खत्म हो गईं',
    en:`You carried <b>${b.bankOpening}</b> banked units into this cycle and they were fully set off, so you were billed for <b>${b.billedUnits}</b> instead of <b>${b.imp-b.exp}</b>. Next month starts without that cushion.`,
    hi:`इस बार <b>${b.bankOpening}</b> बैंक यूनिट आगे आई थीं और पूरी एडजस्ट हो गईं, इसलिए <b>${b.imp-b.exp}</b> की जगह <b>${b.billedUnits}</b> यूनिट का बिल बना। अगले महीने यह सहारा नहीं होगा।`,
    mr_t:'बँकेत जमा असलेली युनिट संपली',
    mr:`या चक्रात <b>${b.bankOpening}</b> बँक युनिट पुढे आली होती आणि ती पूर्णपणे समायोजित झाली, त्यामुळे <b>${b.imp-b.exp}</b> ऐवजी <b>${b.billedUnits}</b> युनिटचे देयक लागले. पुढचा महिना या आधाराशिवाय सुरू होईल.`});

  if(a.prev && a.totalUnits>0){
    const pu=a.prev.i-a.prev.e;
    if(pu>0 && a.totalUnits>pu){
      const du=Math.round((a.totalUnits/pu-1)*100), pr=reconstruct({...b,totalUnits:pu}).total, cr=R.total;
      const dr=Math.round((cr/pr-1)*100);
      if(dr-du>=8) out.push({id:'SLAB_ESCALATION',sev:'b',route:'l1',
        en_t:'Units rose '+du+'%, but the bill rose '+dr+'%', hi_t:'यूनिट '+du+'% बढ़ीं, लेकिन बिल '+dr+'% बढ़ा',
        en:`Electricity is not priced at a flat rate. Your first <b>${Math.round(100*bp)}</b> units cost about <b>₹${marginalRate(10,b).toFixed(2)}</b> each, all charges in. Above <b>${Math.round(500*bp)}</b> units each one costs about <b>₹${marginalRate(600*bp,b).toFixed(2)}</b>. That is why a ${du}% rise in units produced a ${dr}% rise in the bill.`,
        hi:`बिजली का रेट एक जैसा नहीं होता। पहली <b>${Math.round(100*bp)}</b> यूनिट लगभग <b>₹${marginalRate(10,b).toFixed(2)}</b> प्रति यूनिट पड़ती हैं। <b>${Math.round(500*bp)}</b> यूनिट के ऊपर हर यूनिट लगभग <b>₹${marginalRate(600*bp,b).toFixed(2)}</b> की। इसीलिए ${du}% ज़्यादा यूनिट पर बिल ${dr}% बढ़ा।`,
        mr_t:'युनिट '+du+'% वाढली, पण देयक '+dr+'% वाढले',
        mr:`विजेचा दर सगळीकडे सारखा नसतो. तुमची पहिली <b>${Math.round(100*bp)}</b> युनिट सर्व आकारांसह प्रत्येकी सुमारे <b>₹${marginalRate(10,b).toFixed(2)}</b> पडतात. <b>${Math.round(500*bp)}</b> युनिटच्या पुढे प्रत्येक युनिट सुमारे <b>₹${marginalRate(600*bp,b).toFixed(2)}</b> ची पडते. म्हणूनच युनिटमधील ${du}% वाढीने देयक ${dr}% वाढले.`});
    }
  }

  const fx=fixedOf(b), floor=Math.round(fx*(1+DUTY));
  out.push({id:'CHARGE_FLOOR',sev:'g',route:'l1',
    en_t:'What you pay even at zero units', hi_t:'शून्य यूनिट पर भी कितना देना होता है',
    en:`Every MSEDCL connection carries a fixed charge of <b>₹${fx}</b> plus 16% duty — about <b>₹${floor}</b> a month even if you import nothing. On top of that a wheeling charge of <b>₹${WHEEL.toFixed(2)}</b> applies to every net unit you take from the grid: <b>₹${R.wheeling.toFixed(2)}</b> on this bill. Solar reduces your bill; it cannot remove these.`,
    hi:`हर MSEDCL कनेक्शन पर <b>₹${fx}</b> फिक्स्ड चार्ज और 16% ड्यूटी लगती है — यानी शून्य यूनिट पर भी लगभग <b>₹${floor}</b> महीना। इसके अलावा ग्रिड से ली गई हर नेट यूनिट पर <b>₹${WHEEL.toFixed(2)}</b> व्हीलिंग चार्ज: इस बिल में <b>₹${R.wheeling.toFixed(2)}</b>। सोलर बिल घटाता है, इन्हें हटाता नहीं।`,
    mr_t:'शून्य युनिटवरही किती भरावे लागते',
    mr:`प्रत्येक MSEDCL जोडणीवर <b>₹${fx}</b> स्थिर आकार आणि त्यावर १६% वीज शुल्क लागते — म्हणजे ग्रिडमधून काहीही न घेताही महिन्याला सुमारे <b>₹${floor}</b>. त्याशिवाय ग्रिडमधून घेतलेल्या प्रत्येक निव्वळ युनिटवर <b>₹${WHEEL.toFixed(2)}</b> वहन आकार: या देयकात <b>₹${R.wheeling.toFixed(2)}</b>. सौर ऊर्जा देयक कमी करते, हे आकार काढून टाकत नाही.`});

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
