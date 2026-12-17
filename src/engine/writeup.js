/* ============================================================
   CLOSURE WRITEUP — a plain-text explanation an agent can send
   to the customer as-is.

   Plain text, not HTML: this gets pasted into WhatsApp and email,
   where markup would arrive as literal angle brackets.

   Every figure comes from the bill object or the provenance model,
   so nothing here can state something the tool didn't establish.
   Sections whose inputs are missing are omitted rather than filled
   with hedged prose — a bill with no charge page simply doesn't get
   a charge breakdown.

   The tone rules are deliberate and load-bearing: nothing blames the
   customer, nothing asserts MSEDCL made an error, and anything we
   couldn't settle is named as unsettled rather than smoothed over.
   ============================================================ */

const { niceDate, monthYear } = require('../util.js');
const { engineOf } = require('./engines.js');
const { rjChargeRows } = require('../copy/rj.js');
const { upChargeRows } = require('../copy/up.js');
const stripTags = s => String(s).replace(/<[^>]*>/g,'');
const wuNum = v => v==null ? '—' : v.toLocaleString('en-IN');
const wuRs = v => v==null ? '—' : '₹'+v.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const wuRs0 = v => v==null ? '—' : '₹'+Math.round(v).toLocaleString('en-IN');
const wuDate = s => s ? s.replace(/-/g,'/') : '';

const WU = {
  en: {
    subject: (b,month) => `Your ${b.discomName||'MSEDCL'} bill for ${month} — explained`,
    greet: 'Dear Customer,',
    intro: (b,month) => `Here is a breakdown of your electricity bill for ${month}${b.cno&&b.cno!=='—'?` (consumer number ${b.cno})`:''}, covering a reading period of ${b.days} days.`,
    hRecords: 'WHAT YOUR BILL RECORDS',
    lImport: 'Units taken from the grid (Import)',
    lExport: 'Units sent to the grid (Export)',
    lGen: 'Units your solar generated',
    lGenApp: 'Units your solar generated (from your SolarSquare App, not printed on the bill)',
    lPayable: 'Amount payable',
    hNet: 'HOW YOUR SOLAR UNITS WERE ADJUSTED',
    netSurplus: (imp,adj,extra,d) => `${d} first sets your solar export off against what you drew from the grid, then pays you in money for anything left over. All ${wuNum(imp)} units you took from the grid were covered by ${wuNum(adj)} units of export, so you were billed for 0 units, and ${d} bought the remaining ${wuNum(extra)} units from you.`,
    net: (imp,adj,billed,d) => `${d} does not bill your solar export separately — it sets those units off against what you drew from the grid. Against ${wuNum(imp)} units taken from the grid, ${wuNum(adj)} units of export were adjusted, so you were billed for ${wuNum(billed)} units.`,
    netHome: (gen,exp,self,imp,total) => `Of the ${wuNum(gen)} units your solar generated, ${wuNum(exp)} went to the grid and ${wuNum(self)} were used directly in your home. Adding the ${wuNum(imp)} units drawn from the grid, your home used about ${wuNum(total)} units in total. This is a different figure from the units you were billed for, because billing nets export against import.`,
    hCharges: 'HOW THE CHARGES ADD UP',
    cFixed: 'Fixed charge', cEnergy: (u,printed)=>`Energy charge (${wuNum(u)} units, ${printed?'at the slab rates on your bill':'at the published residential slab rates'})`,
    cWheel: u=>`Wheeling charge (${wuNum(u)} × ₹1.60)`, cFuel: 'Fuel adjustment charge',
    cDuty: 'Electricity duty (16%)', cThis: "This cycle's charge",
    cRound: 'Rounding to the nearest ₹10', cArrearsDue: 'Add: other charges on your account',
    cArrearsCredit: 'Less: credit adjusted on your account', cTotal: 'Total payable',
    matched: "This matches the charge printed on your bill exactly, to the paisa.",
    dueBy: d=>`due by ${d}`,
    hPay: 'WHEN TO PAY',
    pEarly: (d,a,s)=>`If paid by ${d}: ${a} (a saving of ${s})`,
    pDue: (d,a)=>`Amount due by ${d}: ${a}`,
    pAfter: (d,a)=>`If paid after ${d}: ${a}`,
    pLate: (d,a,f)=>`If paid after ${d}: ${a} (includes a late payment charge of ${f})`,
    hPayHist: 'PAYMENTS RECORDED ON THIS BILL',
    phLine: (d,a)=>`${d}: ${a}`,
    phLapsed: (d,a,n)=>`Your last recorded payment was ${a} on ${d}, about ${n} months before this bill. Amounts from the months since then are carried forward into this one, which is a common reason a bill looks higher than expected.`,
    phRecent: (d,a)=>`Your last recorded payment was ${a} on ${d}.`,
    hWhy: 'WHY YOUR BILL IS THIS AMOUNT',
    hVerify: 'WHAT WE COULD NOT CONFIRM FROM THE BILL ALONE',
    hNote: 'PLEASE NOTE',
    noteProv: d=>`The figures listed above as recorded on your bill are exactly as ${d} printed them. The charge breakdown is our own calculation from those figures, shown openly so you can check the arithmetic yourself.`,
    noteDiscom: d=>`Electricity billing and bill generation are handled by ${d}, not by SolarSquare. If you believe there is an error in this bill, the way to have it verified and corrected is to raise a formal complaint with ${d} — we will gladly help you do that.`,
    close: 'If anything above is unclear, please call us on 9830003000 and we will talk you through it.',
    sign: 'Warm regards,\nSolarSquare',
  },
  hi: {
    subject: (b,month) => `${month} का आपका ${b.discomName||'MSEDCL'} बिल — समझाया हुआ`,
    greet: 'प्रिय ग्राहक,',
    intro: (b,month) => `${month} के आपके बिजली बिल का ब्यौरा नीचे दिया है${b.cno&&b.cno!=='—'?` (ग्राहक क्रमांक ${b.cno})`:''}। यह ${b.days} दिन की रीडिंग अवधि का है।`,
    hRecords: 'आपके बिल में क्या दर्ज है',
    lImport: 'ग्रिड से ली गई यूनिट (इम्पोर्ट)',
    lExport: 'ग्रिड को भेजी गई यूनिट (एक्सपोर्ट)',
    lGen: 'आपके सोलर से बनी यूनिट',
    lGenApp: 'आपके सोलर से बनी यूनिट (SolarSquare App से — बिल पर छपी नहीं)',
    lPayable: 'देय राशि',
    hNet: 'आपकी सोलर यूनिट कैसे समायोजित हुईं',
    netSurplus: (imp,adj,extra,d) => `${d} पहले आपके सोलर एक्सपोर्ट को आपकी ली गई यूनिट में से घटाती है, फिर जो बचे उसका पैसा देती है। ग्रिड से ली गई सभी ${wuNum(imp)} यूनिट ${wuNum(adj)} यूनिट एक्सपोर्ट से पूरी हो गईं, इसलिए आपका बिल 0 यूनिट का बना, और बची हुई ${wuNum(extra)} यूनिट ${d} ने आपसे ख़रीद लीं।`,
    net: (imp,adj,billed,d) => `${d} आपके सोलर एक्सपोर्ट का अलग भुगतान नहीं करती — वह उन यूनिट को आपकी ली गई यूनिट में से घटा देती है। ग्रिड से ली गई ${wuNum(imp)} यूनिट में से ${wuNum(adj)} यूनिट एक्सपोर्ट समायोजित हुईं, इसलिए आपका बिल ${wuNum(billed)} यूनिट का बना।`,
    netHome: (gen,exp,self,imp,total) => `आपके सोलर से बनी ${wuNum(gen)} यूनिट में से ${wuNum(exp)} ग्रिड को गईं और ${wuNum(self)} सीधे घर में इस्तेमाल हुईं। इसमें ग्रिड से ली गई ${wuNum(imp)} यूनिट जोड़ें तो आपके घर ने कुल लगभग ${wuNum(total)} यूनिट इस्तेमाल कीं। यह संख्या बिल वाली यूनिट से अलग है, क्योंकि बिल में एक्सपोर्ट को इम्पोर्ट में से घटाया जाता है।`,
    hCharges: 'चार्ज कैसे जुड़े',
    cFixed: 'स्थिर आकार', cEnergy: (u,printed)=>`वीज आकार (${wuNum(u)} यूनिट, ${printed?'बिल पर छपी स्लैब दरों पर':'प्रकाशित घरेलू स्लैब दरों पर'})`,
    cWheel: u=>`वहन आकार (${wuNum(u)} × ₹1.60)`, cFuel: 'इंधन समायोजन आकार',
    cDuty: 'वीज शुल्क (16%)', cThis: 'इस चक्र का चार्ज',
    cRound: 'निकटतम ₹10 पर पूर्णांकन', cArrearsDue: 'जोड़: आपके खाते के अन्य चार्ज',
    cArrearsCredit: 'घटाव: आपके खाते से समायोजित जमा', cTotal: 'कुल देय',
    matched: 'यह आपके बिल पर छपे चार्ज से पूरी तरह, पैसे तक मेल खाता है।',
    dueBy: d=>`${d} तक देय`,
    hPay: 'कब तक भरें',
    pEarly: (d,a,s)=>`${d} तक भरने पर: ${a} (${s} की बचत)`,
    pDue: (d,a)=>`${d} तक देय राशि: ${a}`,
    pAfter: (d,a)=>`${d} के बाद भरने पर: ${a}`,
    pLate: (d,a,f)=>`${d} के बाद भरने पर: ${a} (इसमें ${f} विलंब शुल्क शामिल है)`,
    hPayHist: 'इस बिल पर दर्ज भुगतान',
    phLine: (d,a)=>`${d}: ${a}`,
    phLapsed: (d,a,n)=>`आपका आख़िरी दर्ज भुगतान ${a} था, ${d} को — इस बिल से लगभग ${n} महीने पहले। उसके बाद के महीनों की रकम इसी बिल में जुड़ती आई है, और बिल ज़्यादा लगने का यह एक आम कारण है।`,
    phRecent: (d,a)=>`आपका आख़िरी दर्ज भुगतान ${a} था, ${d} को।`,
    hWhy: 'आपका बिल इतना क्यों है',
    hVerify: 'जो सिर्फ़ बिल से पक्का नहीं हो सका',
    hNote: 'ध्यान दें',
    noteProv: d=>`ऊपर जो आँकड़े बिल में दर्ज बताए गए हैं, वे ठीक वैसे ही हैं जैसे ${d} ने छापे हैं। चार्ज का ब्यौरा उन्हीं आँकड़ों से की गई हमारी गणना है, जो खुले तौर पर दिखाई गई है ताकि आप खुद हिसाब जाँच सकें।`,
    noteDiscom: d=>`बिजली की बिलिंग और बिल बनाने का काम ${d} करती है, SolarSquare नहीं। अगर आपको लगता है कि इस बिल में कोई ग़लती है, तो उसे जँचवाने और सुधरवाने का रास्ता ${d} में औपचारिक शिकायत दर्ज कराना है — इसमें हम आपकी ख़ुशी से मदद करेंगे।`,
    close: 'ऊपर कुछ भी स्पष्ट न हो तो कृपया हमें 9830003000 पर कॉल करें, हम समझा देंगे।',
    sign: 'सादर,\nSolarSquare',
  },
  mr: {
    subject: (b,month) => `${month} चे तुमचे ${b.discomName||'MSEDCL'} वीज देयक — समजावून सांगितलेले`,
    greet: 'प्रिय ग्राहक,',
    intro: (b,month) => `${month} च्या तुमच्या वीज देयकाचा तपशील खाली दिला आहे${b.cno&&b.cno!=='—'?` (ग्राहक क्रमांक ${b.cno})`:''}. हे ${b.days} दिवसांच्या रीडिंग कालावधीचे आहे.`,
    hRecords: 'तुमच्या देयकावर काय नोंदले आहे',
    lImport: 'ग्रिडमधून घेतलेली युनिट (इम्पोर्ट)',
    lExport: 'ग्रिडला पाठवलेली युनिट (एक्सपोर्ट)',
    lGen: 'तुमच्या सौर संचाने तयार केलेली युनिट',
    lGenApp: 'तुमच्या सौर संचाने तयार केलेली युनिट (SolarSquare App मधून — देयकावर छापलेली नाही)',
    lPayable: 'देय रक्कम',
    hNet: 'तुमची सौर युनिट कशी समायोजित झाली',
    netSurplus: (imp,adj,extra,d) => `${d} आधी तुमचा सौर एक्सपोर्ट तुम्ही घेतलेल्या युनिटमधून वजा करते आणि उरलेल्या युनिटचे पैसे देते. ग्रिडमधून घेतलेली सर्व ${wuNum(imp)} युनिट ${wuNum(adj)} युनिट एक्सपोर्टने भरून निघाली, त्यामुळे तुम्हाला 0 युनिटचे देयक लागले, आणि उरलेली ${wuNum(extra)} युनिट ${d} ने तुमच्याकडून विकत घेतली.`,
    net: (imp,adj,billed,d) => `${d} तुमच्या सौर एक्सपोर्टचे वेगळे पैसे देत नाही — ती युनिट तुम्ही ग्रिडमधून घेतलेल्या युनिटमधून वजा करते. ग्रिडमधून घेतलेल्या ${wuNum(imp)} युनिटमधून ${wuNum(adj)} युनिट एक्सपोर्ट समायोजित झाली, त्यामुळे तुम्हाला ${wuNum(billed)} युनिटचे देयक लागले.`,
    netHome: (gen,exp,self,imp,total) => `तुमच्या सौर संचाने तयार केलेल्या ${wuNum(gen)} युनिटपैकी ${wuNum(exp)} ग्रिडला गेली आणि ${wuNum(self)} थेट तुमच्या घरात वापरली गेली. त्यात ग्रिडमधून घेतलेली ${wuNum(imp)} युनिट मिळवली, तर तुमच्या घराने एकूण सुमारे ${wuNum(total)} युनिट वापरली. हा आकडा ज्या युनिटचे देयक लागले त्यापेक्षा वेगळा आहे, कारण देयकात एक्सपोर्ट इम्पोर्टमधून वजा केले जाते.`,
    hCharges: 'आकार कसे जमले',
    cFixed: 'स्थिर आकार', cEnergy: (u,printed)=>`वीज आकार (${wuNum(u)} युनिट, ${printed?'देयकावर छापलेल्या टप्प्यांच्या दरांनुसार':'प्रसिद्ध घरगुती टप्पा-दरांनुसार'})`,
    cWheel: u=>`वहन आकार (${wuNum(u)} × ₹1.60)`, cFuel: 'इंधन समायोजन आकार',
    cDuty: 'वीज शुल्क (१६%)', cThis: 'या चक्राचा आकार',
    cRound: 'जवळच्या ₹१० वर पूर्णांक', cArrearsDue: 'वजा: तुमच्या खात्यावरील इतर आकार',
    cArrearsCredit: 'वजा: तुमच्या खात्यावरून समायोजित जमा', cTotal: 'एकूण देय',
    matched: 'हे तुमच्या देयकावर छापलेल्या आकाराशी पैशापर्यंत तंतोतंत जुळते.',
    dueBy: d=>`${d} पर्यंत देय`,
    hPay: 'कधी भरायचे',
    pEarly: (d,a,s)=>`${d} पर्यंत भरल्यास: ${a} (${s} ची बचत)`,
    pDue: (d,a)=>`${d} पर्यंत देय रक्कम: ${a}`,
    pAfter: (d,a)=>`${d} नंतर भरल्यास: ${a}`,
    pLate: (d,a,f)=>`${d} नंतर भरल्यास: ${a} (यात ${f} विलंब आकार समाविष्ट आहे)`,
    hPayHist: 'या देयकावर नोंदलेले भरणे',
    phLine: (d,a)=>`${d}: ${a}`,
    phLapsed: (d,a,n)=>`तुमचा शेवटचा नोंदलेला भरणा ${a} होता, ${d} रोजी — या देयकाच्या सुमारे ${n} महिने आधी. तेव्हापासूनच्या महिन्यांची रक्कम याच देयकात पुढे येत आहे, आणि देयक अपेक्षेपेक्षा मोठे वाटण्याचे हे एक नेहमीचे कारण आहे.`,
    phRecent: (d,a)=>`तुमचा शेवटचा नोंदलेला भरणा ${a} होता, ${d} रोजी.`,
    hWhy: 'तुमचे देयक एवढे का आहे',
    hVerify: 'फक्त देयकावरून जे निश्चित करता आले नाही',
    hNote: 'कृपया लक्षात घ्या',
    noteProv: d=>`वर जे आकडे तुमच्या देयकावर नोंदलेले म्हणून दिले आहेत, ते ${d} ने छापल्याप्रमाणे तंतोतंत आहेत. आकारांचा तपशील ही त्याच आकड्यांवरून केलेली आमची स्वतःची गणना आहे, जी उघडपणे दाखवली आहे जेणेकरून तुम्ही स्वतः हिशोब तपासू शकाल.`,
    noteDiscom: d=>`वीज देयक आणि देयक तयार करण्याचे काम ${d} करते, SolarSquare नाही. या देयकात काही चूक आहे असे तुम्हाला वाटत असल्यास, ते तपासून दुरुस्त करून घेण्याचा मार्ग म्हणजे ${d} कडे रीतसर तक्रार नोंदवणे — त्यात आम्ही आनंदाने मदत करू.`,
    close: 'वरील काहीही स्पष्ट नसल्यास कृपया आम्हाला 9830003000 वर फोन करा, आम्ही समजावून सांगू.',
    sign: 'सादर,\nSolarSquare',
  },
};

function writeup(a, lang){
  const b=a.bill, R=a.recon, t=b.terms||{}, W=WU[lang] || WU.en, out=[];
  const L_=WU[lang]?lang:'en';
  const month=monthYear(b.month,L_), dt=d=>niceDate(d,L_);
  const bullet = s => '• '+s;
  /* Who issued the bill, and whether its slab rates are printed on it.
     Both differ by state and both appear in customer-facing sentences. */
  const DN = b.discomName || 'MSEDCL';
  const ratesPrinted = engineOf(b).ratesPrinted;
  /* A negative payable is money owed to the customer. */
  const credit = b.payable<0;
  const creditText = v => wuRs0(-v)+({en:' credit in your favour',hi:' आपके पक्ष में जमा',mr:' तुमच्या बाजूने जमा'})[L_];
  /* The resolved generation figure, which for MP was typed in rather
     than printed — b.gen is null there, and reading it produced a
     bullet that said the plant generated "—" units. */
  const GEN = a.gen && a.gen.available ? a.gen.current : b.gen;
  /* Kanpur gives its rebate up to the due date itself. */
  const sameDay = t.promptAmount!=null && t.promptDate===t.dueDate;
  const money = (label,v) => bullet(label+': '+wuRs(v));

  out.push(W.subject(b,month), '', W.greet, '', W.intro(b,month), '');

  out.push(W.hRecords);
  out.push(bullet(`${W.lImport}: ${wuNum(b.imp)}`));
  out.push(bullet(`${W.lExport}: ${wuNum(b.exp)}`));
  if(a.gen.available && a.genPlausible) out.push(bullet(`${a.gen.source==='manual'?W.lGenApp:W.lGen}: ${wuNum(GEN)}`));
  out.push(bullet(`${W.lPayable}: ${credit?creditText(b.payable):wuRs0(b.payable)}${t.dueDate&&!credit&&!sameDay?`, ${W.dueBy(wuDate(t.dueDate))}`:''}`));
  out.push('');

  out.push(W.hNet, b.surplus>0 ? W.netSurplus(b.imp, b.exportOffset, b.surplus, DN) : W.net(b.imp, b.exportOffset, a.totalUnits, DN));
  if(a.genPlausible) out.push('', W.netHome(GEN, b.exp, a.selfUse, b.imp, a.consumption));
  out.push('');

  if(b.charges){
    out.push(W.hCharges);
    if(b.engine==='rj' || b.engine==='up'){
      const k={en:0,hi:1,mr:2}[L_];
      (b.engine==='up'?upChargeRows:rjChargeRows)(a).forEach(r=>out.push(bullet(r[k]+' ('+r[4+k]+'): '+(r[3]<0?'− ':'')+wuRs(Math.abs(r[3])))));
    } else {
      out.push(money(W.cFixed, R.fixed));
      out.push(money(W.cEnergy(a.totalUnits, ratesPrinted), R.energy));
    }
    /* MP levies no wheeling charge and its duty is not a flat 16%, so the
       pasted summary must list MP's own components or it states charges
       the customer's bill does not have. */
    if(b.engine==='mp'){
      if(R.fppas) out.push(money('Fuel & power purchase surcharge', R.fppas));
      out.push(money('Electricity duty', R.duty));
      if(R.ccb) out.push(money('CCB adjustment', R.ccb));
      if(R.rebates) out.push(money('Rebates & charges', R.rebates));
      if(R.subsidy) out.push(money('Government subsidy', R.subsidy));
    } else if(b.engine!=='rj' && b.engine!=='up'){
      out.push(money(W.cWheel(a.totalUnits), R.wheeling));
      out.push(money(W.cFuel, R.fuel));
      out.push(money(W.cDuty, R.duty));
    }
    out.push(R.total<0 ? bullet(W.cThis+': − '+wuRs(-R.total)) : money(W.cThis, R.total));
    /* Sign the adjustment explicitly: "Credit ₹71.24" between a charge
       and a total reads as though it were being added. */
    const arr=b.charges.arrears;
    if(Math.abs(arr)>1){
      const isRounding=b.engine!=='rj' && b.engine!=='up' && Math.abs(arr)<=5;
      /* Kanpur prints this line, so it can be named. */
      const upLab=b.engine==='up'?({en:['Arrears from earlier bills','Credit from earlier bills'],hi:['पिछले बिलों का बकाया','पिछले बिलों की जमा'],mr:['मागील देयकांची थकबाकी','मागील देयकांची जमा']})[L_][arr>0?0:1]:null;
      out.push(bullet((upLab?upLab:isRounding?W.cRound:(arr>0?W.cArrearsDue:W.cArrearsCredit))+': '
        +(arr<0?'− ':'+ ')+wuRs(Math.abs(arr))));
    }
    out.push(credit ? bullet(W.cTotal+': '+creditText(b.payable)) : money(W.cTotal, b.payable));
    if(a.delta===0) out.push('', W.matched);
    out.push('');
  }

  if(t.dueDate && !credit){
    out.push(W.hPay);
    if(t.promptAmount!=null) out.push(bullet(W.pEarly(wuDate(t.promptDate), wuRs0(t.promptAmount), wuRs0(t.rebate))));
    out.push(bullet(sameDay ? W.pAfter(wuDate(t.dueDate), wuRs0(b.payable)) : W.pDue(wuDate(t.dueDate), wuRs0(b.payable))));
    if(t.afterDue!=null) out.push(bullet(W.pLate(wuDate(t.dueDate), wuRs0(t.afterDue), wuRs0(t.lateFee))));
    out.push('');
  }

  /* Payment history sits before the reasons: when a bill is high because
     earlier ones went unpaid, the dates are the explanation, and the
     customer should see them before being told anything else. */
  if(a.pay && a.pay.available){
    out.push(W.hPayHist);
    a.pay.rows.forEach(r=>out.push(bullet(W.phLine(dt(r.date), wuRs0(r.amount)))));
    if(a.pay.monthsSince!=null){
      out.push('');
      out.push(a.pay.monthsSince>=3
        ? W.phLapsed(dt(a.pay.last.date), wuRs0(a.pay.last.amount), a.pay.monthsSince)
        : W.phRecent(dt(a.pay.last.date), wuRs0(a.pay.last.amount)));
    }
    out.push('');
  }

  /* The headline reason, plus any second reason that is a real cost
     driver — not the standing notes that appear on every bill. */
  const reasons=a.dx.filter(d=>d.id!=='CHARGE_FLOOR' && d.id!=='RJ_CHARGE_FLOOR' && d.id!=='UP_CHARGE_FLOOR').slice(0,b.engine==='up'?4:2);
  if(reasons.length){
    out.push(W.hWhy);
    /* Each reason keeps its heading. Two explanations can quote
       percentages from different comparisons — household usage in one,
       billed units in another — and run together without their headings
       they read as if they contradict each other. */
    reasons.forEach((d,i)=>{
      if(i) out.push('');
      out.push(stripTags(d[L_+'_t'] ?? d.en_t)+'. '+stripTags(d[L_] ?? d.en));
    });
    out.push('');
  }

  if(a.prov.verify.length){
    out.push(W.hVerify);
    a.prov.verify.forEach(v=>out.push(bullet(stripTags(v[L_] ?? v.en))));
    out.push('');
  }

  out.push(W.hNote, W.noteProv(DN), '', W.noteDiscom(DN), '', W.close, '', W.sign);
  return out.join('\n');
}

module.exports = { writeup };
