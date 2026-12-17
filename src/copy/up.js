const { inr0 } = require('../util.js');
const { UP_FIXED_PER_KW, UP_MIN_DEMAND, upBasis, upSum } = require('../engine/tariff-up.js');

/* ============================================================
   UTTAR PRADESH COPY — everything said only to a Kanpur (KESCO) or
   Lucknow (MVVNL) customer.

   What is particular to this bill: the demand charge follows the highest
   load of the month rather than the units, crossing the sanctioned load
   costs a penalty, and the fuel adjustment can add or subtract.
   ============================================================ */
const upN = v => v.toLocaleString('en-IN');
const upRs = v => '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* The lines of the bill's Table 3, under its own names. */
const UP_OTHER_NAMES = {
  green: ['Green energy charge', 'ग्रीन एनर्जी शुल्क', 'ग्रीन एनर्जी आकार'],
  provisional: ['Provisional adjustment', 'अनंतिम समायोजन', 'तात्पुरते समायोजन'],
  tariff: ['Tariff adjustment', 'टैरिफ समायोजन', 'दर समायोजन'],
  credit: ['Credit adjustment', 'क्रेडिट समायोजन', 'क्रेडिट समायोजन'],
  debit: ['Debit adjustment', 'डेबिट समायोजन', 'डेबिट समायोजन'],
  rebate: ['Rebate', 'छूट', 'सवलत'],
  installment: ['Instalment', 'किस्त', 'हप्ता'],
  cable: ['Cable cost', 'केबल लागत', 'केबल खर्च'],
  meter: ['Meter charges', 'मीटर शुल्क', 'मीटर आकार'],
  ltMetering: ['LT metering charge', 'LT मीटरिंग शुल्क', 'LT मीटरिंग आकार'],
  compensation: ['Compensation', 'मुआवज़ा', 'भरपाई'],
  chequeBounce: ['Dishonoured cheque amount', 'अनादरित चेक की रकम', 'न वटलेल्या धनादेशाची रक्कम'],
  chequeFee: ['Dishonoured cheque fee', 'अनादरित चेक का शुल्क', 'न वटलेल्या धनादेशाचे शुल्क'],
  depositInterest: ['Interest on your security deposit', 'आपकी जमानत राशि पर ब्याज', 'तुमच्या सुरक्षा ठेवीवरील व्याज'],
  deposit: ['Security deposit due', 'बकाया जमानत राशि', 'देय सुरक्षा ठेव'],
  tds: ['TDS', 'TDS', 'TDS'],
  advanceInterest: ['Interest on advance payment', 'अग्रिम भुगतान पर ब्याज', 'आगाऊ भरण्यावरील व्याज'],
  dueRebate: ['Due-date rebate from an earlier bill', 'पिछले बिल की समय पर भुगतान की छूट', 'मागील देयकाची वेळेवर भरण्याची सवलत'],
  ac: ['AC charges', 'AC शुल्क', 'AC आकार']
};

/* Charge rows shared by the on-screen ledger, the email and the
   provenance table, so the three cannot drift apart. Each is
   [en, hi, mr, amount, note en, note hi, note mr]. Zero rows are
   dropped, and the rest always add up to this cycle's charge. A formula
   is quoted only when it reproduced the printed amount. */
function upChargeRows(a) {
  const R = a.recon, b = a.bill, cl = b.closures || {}, kw = UP_FIXED_PER_KW;
  const printed = ['as printed', 'जैसा छपा है', 'छापल्याप्रमाणे'], u = upN(a.totalUnits);
  const over = b.peakKw != null ? upN(Math.round((b.peakKw - b.kw) * 100) / 100) : null;
  const other = cl.other === true && b.otherItems.length
    ? b.otherItems.map(i => [...UP_OTHER_NAMES[i.key], i.amount, 'Table 3', 'टेबल 3', 'टेबल 3'])
    : [['Other charges', 'अन्य शुल्क', 'इतर आकार', R.other, ...printed]];
  return [
    ['Energy charge', 'ऊर्जा शुल्क', 'वीज आकार', R.energy, `${u} units, after cross subsidy`, `${u} यूनिट, क्रॉस सब्सिडी घटाकर`, `${u} युनिट, क्रॉस सबसिडी वजा करून`],
    ['Demand charge', 'डिमांड शुल्क', 'मागणी आकार', R.fixed, ...(cl.fixed === true ? [`${upN(b.billedKw)} kW × ₹${kw}`, `${upN(b.billedKw)} kW × ₹${kw}`, `${upN(b.billedKw)} kW × ₹${kw}`] : printed)],
    ['Excess demand penalty', 'अधिक डिमांड पेनल्टी', 'जास्त मागणी दंड', R.penalty, ...(cl.penalty === true
      ? [`${over} kW above sanctioned load × ₹${kw}`, `स्वीकृत भार से ${over} kW ऊपर × ₹${kw}`, `मंजूर भारापेक्षा ${over} kW जास्त × ₹${kw}`] : printed)],
    ['Fuel adjustment (FPPA)', 'ईंधन समायोजन (FPPA)', 'इंधन समायोजन (FPPA)', R.fuel, ...(cl.fuel === true
      ? [`${b.fuelPct}% of the charges above`, `ऊपर के शुल्क का ${b.fuelPct}%`, `वरील आकारांच्या ${b.fuelPct}%`] : printed)],
    ['Minimum charge', 'न्यूनतम शुल्क', 'किमान आकार', R.minimum, ...printed],
    ['Low power factor surcharge', 'लो पावर फैक्टर सरचार्ज', 'कमी पॉवर फॅक्टर अधिभार', R.lowPF, ...printed],
    ['Electricity duty', 'विद्युत कर', 'वीज शुल्क', R.duty, ...(cl.duty === true
      ? ['5% of the charges above', 'ऊपर के शुल्क का 5%', 'वरील आकारांच्या 5%'] : printed)],
    ...other,
    ['Late payment surcharge', 'विलंब भुगतान अधिभार', 'विलंब अधिभार', R.lpsc, ...printed],
    ['Government subsidy', 'सरकारी सब्सिडी', 'सरकारी अनुदान', -R.subsidy, ...printed]
  ].filter(r => r[3]);
}

/* Nothing to pay. No current-layout KESCO bill seen so far is in credit;
   the wording states only what the printed figures say. */
function upInCredit(a) {
  const b = a.bill, left = -b.payable, owed = inr0(left), cur = upRs(a.recon.total);
  return { id: 'UP_ACCOUNT_CREDIT', sev: 'g', route: 'l1',
    en_t: left ? `Nothing to pay: your account is ₹${owed} in credit` : 'Nothing is payable on this bill',
    hi_t: left ? `कुछ नहीं भरना है: आपके खाते में ₹${owed} जमा हैं` : 'इस बिल पर कुछ भी देय नहीं है',
    mr_t: left ? `काहीही भरायचे नाही: तुमच्या खात्यावर ₹${owed} जमा आहेत` : 'या देयकावर काहीही देय नाही',
    en: `This cycle's charge of <b>${cur}</b> was covered by credit from earlier bills.${left ? ` <b>₹${owed}</b> is still left in your favour.` : ''}`,
    hi: `इस चक्र का <b>${cur}</b> का चार्ज पिछले बिलों की जमा से पूरा हो गया।${left ? ` <b>₹${owed}</b> अब भी आपके पक्ष में बचे हैं।` : ''}`,
    mr: `या चक्राचा <b>${cur}</b> चा आकार मागील देयकांच्या जमेतून भागला.${left ? ` <b>₹${owed}</b> अजूनही तुमच्या बाजूने शिल्लक आहेत.` : ''}` };
}

/* KESCO prints arrears on a line of their own, so what the amount is for
   can be said outright. */
function upArrears(a) {
  const cur = upRs(a.recon.total), amt = upRs(a.bill.charges.arrears);
  /* Paying the lower due-date amount leaves the rebate showing as arrears
     on the next bill, which takes it off again in Table 3. Seen on both
     bills that carry that line. */
  const back = (a.bill.otherItems.find(i => i.key === 'dueRebate') || {}).amount;
  if (back < 0 && Math.abs(a.bill.charges.arrears + back) <= 1) return { id: 'UP_REBATE_ADJUSTED', sev: 'g', route: 'l1',
    en_t: `The ${amt} shown as arrears is not an unpaid bill`, hi_t: `बकाया में दिख रहे ${amt} कोई बिना भरा बिल नहीं हैं`, mr_t: `थकबाकी म्हणून दिसणारे ${amt} हे न भरलेले देयक नाही`,
    en: `It is the rebate you got for paying an earlier bill on time. It appears first as arrears, and Table 3 then takes <b>${upRs(-back)}</b> off again, so the two cancel out.`,
    hi: `यह पिछला बिल समय पर भरने की छूट है। पहले यह बकाया के रूप में दिखती है, फिर टेबल 3 में <b>${upRs(-back)}</b> घटा दिए जाते हैं, इसलिए दोनों बराबर हो जाते हैं।`,
    mr: `ही मागील देयक वेळेवर भरल्याची सवलत आहे. ती आधी थकबाकी म्हणून दिसते, आणि मग टेबल 3 मध्ये <b>${upRs(-back)}</b> वजा होतात, त्यामुळे दोन्ही एकमेकांना भागवतात.` };
  /* A credit adjustment can be larger than the month's charges. */
  if (a.recon.total < 0) {
    const cr = upRs(-a.recon.total), pay = inr0(a.bill.payable);
    return { id: 'ARREARS_DUE', sev: 'a', route: 'l1',
      en_t: 'What you owe on this bill is from earlier bills', hi_t: 'इस बिल में जो देना है वह पिछले बिलों का है', mr_t: 'या देयकात जे द्यायचे आहे ते मागील देयकांचे आहे',
      en: `After the adjustments in Table 3, this cycle comes to a credit of <b>${cr}</b>. Arrears of <b>${amt}</b> from earlier bills are more than that, which leaves <b>₹${pay}</b> to pay.`,
      hi: `टेबल 3 के समायोजन के बाद इस चक्र में <b>${cr}</b> की जमा बनती है। पिछले बिलों का बकाया <b>${amt}</b> इससे ज़्यादा है, इसलिए <b>₹${pay}</b> देने हैं।`,
      mr: `टेबल 3 मधील समायोजनानंतर या चक्रात <b>${cr}</b> जमा होतात. मागील देयकांची थकबाकी <b>${amt}</b> त्यापेक्षा जास्त आहे, त्यामुळे <b>₹${pay}</b> द्यायचे आहेत.` };
  }
  return { id: 'ARREARS_DUE', sev: 'a', route: 'l1',
    en_t: 'Part of this bill is left over from earlier bills', hi_t: 'इस बिल का कुछ हिस्सा पिछले बिलों का बकाया है', mr_t: 'या देयकाचा काही भाग मागील देयकांची थकबाकी आहे',
    en: `This cycle's own charge is <b>${cur}</b>. Another <b>${amt}</b> is printed as arrears from earlier bills. It is not new usage.`,
    hi: `इस चक्र का अपना चार्ज <b>${cur}</b> है। <b>${amt}</b> पिछले बिलों के बकाया के रूप में छपे हैं। यह नया इस्तेमाल नहीं है।`,
    mr: `या चक्राचा स्वतःचा आकार <b>${cur}</b> आहे. आणखी <b>${amt}</b> मागील देयकांची थकबाकी म्हणून छापली आहे. हा नवीन वापर नाही.` };
}

function upNotRead(a) {
  const b = a.bill, i = upN(b.imp);
  return { id: 'UP_EXPORT_NOT_READ', sev: 'a', route: 'liaison',
    en_t: 'No solar export was credited on this bill', hi_t: 'इस बिल में सोलर एक्सपोर्ट का कोई क्रेडिट नहीं मिला', mr_t: 'या देयकात सौर एक्सपोर्टचे कोणतेही क्रेडिट मिळाले नाही',
    en: `The export reading did not change over these <b>${b.days} days</b>, so you were charged for all <b>${i} units</b> you took from the grid. Either the export meter was not read or no solar power reached the grid. Check your SolarSquare App for this period: if the plant was generating, ask ${a.bill.discomName} to read the export meter again. We can help you raise it.`,
    hi: `इन <b>${b.days} दिनों</b> में एक्सपोर्ट रीडिंग बदली ही नहीं, इसलिए ग्रिड से ली गई पूरी <b>${i} यूनिट</b> का चार्ज लगा। या तो एक्सपोर्ट मीटर पढ़ा नहीं गया, या सोलर बिजली ग्रिड तक पहुँची ही नहीं। इस अवधि के लिए SolarSquare App देखें: अगर प्लांट बिजली बना रहा था, तो ${a.bill.discomName} से एक्सपोर्ट मीटर दोबारा पढ़ने को कहें। इसे उठाने में हम मदद कर सकते हैं।`,
    mr: `या <b>${b.days} दिवसांत</b> एक्सपोर्ट रीडिंग बदललेच नाही, त्यामुळे ग्रिडमधून घेतलेल्या सर्व <b>${i} युनिट</b>चा आकार लागला. एकतर एक्सपोर्ट मीटर वाचले गेले नाही, किंवा सौर वीज ग्रिडपर्यंत पोहोचलीच नाही. या कालावधीसाठी SolarSquare App पहा: संच वीज तयार करत असल्यास ${a.bill.discomName} ला एक्सपोर्ट मीटर पुन्हा वाचायला सांगा. हे मांडण्यात आम्ही मदत करू शकतो.` };
}

/* Findings about the cycle itself, most useful first. */
function upCycle(a) {
  const b = a.bill, c = b.charges, cl = b.closures || {}, out = [], u = upN(a.totalUnits);
  const core = upSum([c.energyPrinted, c.fixed, c.penalty, c.fuel, c.minimum, c.lowPF, c.duty]);
  if (b.exp > 0 && a.totalUnits > 0) {
    const share = Math.round(c.energyPrinted / core * 100), left = Math.round((b.imp - b.exp) * 100) / 100, old = b.openingSurplus > 0 ? upN(b.openingSurplus) : null;
    const whole = !old && left !== a.totalUnits;
    out.push({ id: 'UP_NET_UNITS', sev: 'b', route: 'l1',
      en_t: `You were charged for ${u} units after your solar was set off`, hi_t: `सोलर घटाने के बाद आपसे ${u} यूनिट का चार्ज लिया गया`, mr_t: `सौर वीज वजा केल्यावर तुम्हाला ${u} युनिटचे देयक लागले`,
      en: `You took <b>${upN(b.imp)} units</b> from the grid and sent <b>${upN(b.exp)}</b> back${old ? `, and <b>${old}</b> surplus units from earlier were also set off` : ''}. That leaves <b>${u}</b> units to pay for${whole ? ` (${a.bill.discomName} bills whole units)` : ''}. They cost <b>${upRs(c.energyPrinted)}</b>, which is ${share}% of this cycle's electricity charges.`,
      hi: `आपने ग्रिड से <b>${upN(b.imp)} यूनिट</b> लीं और <b>${upN(b.exp)}</b> भेजीं${old ? `, और पहले की <b>${old}</b> अतिरिक्त यूनिट भी घटाई गईं` : ''}। इसलिए <b>${u}</b> यूनिट का पैसा देना है${whole ? ` (${a.bill.discomName} पूरी यूनिट में बिल बनाती है)` : ''}। इनकी क़ीमत <b>${upRs(c.energyPrinted)}</b> है, जो इस चक्र के बिजली चार्ज का ${share}% है।`,
      mr: `तुम्ही ग्रिडमधून <b>${upN(b.imp)} युनिट</b> घेतली आणि <b>${upN(b.exp)}</b> पाठवली${old ? `, आणि आधीची <b>${old}</b> अतिरिक्त युनिटही वजा झाली` : ''}. त्यामुळे <b>${u}</b> युनिटचे पैसे द्यायचे आहेत${whole ? ` (${a.bill.discomName} पूर्ण युनिटमध्ये देयक काढते)` : ''}. त्यांची किंमत <b>${upRs(c.energyPrinted)}</b> आहे, म्हणजे या चक्राच्या वीज आकाराच्या ${share}%.` });
  } else if (b.exp > 0) {
    const keep = b.closingSurplus > 0 ? upN(b.closingSurplus) : null;
    out.push({ id: 'UP_NO_NET_UNITS', sev: 'g', route: 'l1',
      en_t: 'Your solar covered everything you took from the grid', hi_t: 'आपके सोलर ने ग्रिड से ली गई पूरी बिजली की भरपाई कर दी', mr_t: 'तुमच्या सौर विजेने ग्रिडमधून घेतलेली सर्व वीज भरून काढली',
      en: `You took <b>${upN(b.imp)} units</b> from the grid and sent <b>${upN(b.exp)}</b>, so there are no units to pay for.${keep ? ` The bill shows <b>${keep}</b> surplus solar units at the end of this cycle.` : ''} What is left is mainly the demand charge and the duty on it.`,
      hi: `आपने ग्रिड से <b>${upN(b.imp)} यूनिट</b> लीं और <b>${upN(b.exp)}</b> भेजीं, इसलिए किसी यूनिट का पैसा नहीं देना है।${keep ? ` बिल में इस चक्र के अंत में <b>${keep}</b> अतिरिक्त सोलर यूनिट दिखाई गई हैं।` : ''} जो बचा वह मुख्य रूप से डिमांड शुल्क और उस पर लगा कर है।`,
      mr: `तुम्ही ग्रिडमधून <b>${upN(b.imp)} युनिट</b> घेतली आणि <b>${upN(b.exp)}</b> पाठवली, त्यामुळे कोणत्याही युनिटचे पैसे द्यायचे नाहीत.${keep ? ` देयकात या चक्राच्या शेवटी <b>${keep}</b> अतिरिक्त सौर युनिट दाखवली आहेत.` : ''} उरले ते मुख्यतः मागणी आकार आणि त्यावरील वीज शुल्क.` });
  }

  /* Every bill seen says the customer can raise the load online. */
  if (c.penalty > 0 && b.peakKw > b.kw) {
    const pk = upN(b.peakKw), sl = upN(b.kw), past = b.hist.filter(h => h.kw != null), n = past.filter(h => h.kw > b.kw).length, m = past.length;
    out.push({ id: 'UP_DEMAND_PENALTY', sev: 'a', route: 'l1',
      en_t: `Your load went above your ${sl} kW limit, which added a ${upRs(c.penalty)} penalty`,
      hi_t: `आपका लोड ${sl} kW की सीमा से ऊपर गया, इसलिए ${upRs(c.penalty)} की पेनल्टी लगी`,
      mr_t: `तुमचा भार ${sl} kW च्या मर्यादेपेक्षा जास्त गेला, म्हणून ${upRs(c.penalty)} दंड लागला`,
      en: `Your connection is sanctioned for <b>${sl} kW</b>, but the meter recorded a peak of <b>${pk} kW</b>. ${a.bill.discomName} charges ₹${UP_FIXED_PER_KW} for each kW of the peak and ₹${UP_FIXED_PER_KW} again for each kW above the limit.${n ? ` ${n === m ? `The same happened in all <b>${m}</b> earlier months shown on this bill.` : `It also happened in <b>${n}</b> of the <b>${m}</b> earlier months shown on this bill.`}` : ''} Running the AC, geyser and pump at different times lowers the peak.${n >= 2 ? ` If you cannot bring it down, raising your sanctioned load to cover it removes the penalty. You can do that yourself on www.uppcl.org or in the UPPCL Consumer App. Ask ${a.bill.discomName} what it will cost first.` : ''}`,
      hi: `आपका कनेक्शन <b>${sl} kW</b> के लिए स्वीकृत है, पर मीटर ने <b>${pk} kW</b> का अधिकतम लोड दर्ज किया। ${a.bill.discomName} अधिकतम लोड के हर kW पर ₹${UP_FIXED_PER_KW} लेती है, और सीमा से ऊपर के हर kW पर ₹${UP_FIXED_PER_KW} और।${n ? ` ${n === m ? `इस बिल में दिखे पिछले सभी <b>${m}</b> महीनों में भी यही हुआ।` : `इस बिल में दिखे पिछले <b>${m}</b> में से <b>${n}</b> ${n === 1 ? 'महीने' : 'महीनों'} में भी ऐसा हुआ।`}` : ''} AC, गीज़र और पंप अलग-अलग समय पर चलाने से अधिकतम लोड घटता है।${n >= 2 ? ` अगर लोड कम नहीं हो सकता, तो स्वीकृत भार उतना बढ़ाने से पेनल्टी हट जाती है। यह आप ख़ुद www.uppcl.org या UPPCL Consumer App पर कर सकते हैं। पहले ${a.bill.discomName} से पूछ लें कि इसमें कितना ख़र्च आएगा।` : ''}`,
      mr: `तुमची जोडणी <b>${sl} kW</b> साठी मंजूर आहे, पण मीटरने <b>${pk} kW</b> कमाल भार नोंदवला. ${a.bill.discomName} कमाल भाराच्या प्रत्येक kW ला ₹${UP_FIXED_PER_KW} घेते, आणि मर्यादेवरील प्रत्येक kW ला आणखी ₹${UP_FIXED_PER_KW}.${n ? ` ${n === m ? `या देयकात दिसणाऱ्या मागील सर्व <b>${m}</b> महिन्यांतही असेच झाले.` : `या देयकात दिसणाऱ्या मागील <b>${m}</b> पैकी <b>${n}</b> ${n === 1 ? 'महिन्यातही' : 'महिन्यांतही'} असे झाले.`}` : ''} AC, गीझर आणि पंप वेगवेगळ्या वेळी चालवल्यास कमाल भार कमी होतो.${n >= 2 ? ` भार कमी करता येत नसेल, तर मंजूर भार तेवढा वाढवल्यास दंड टळतो. हे तुम्ही स्वतः www.uppcl.org वर किंवा UPPCL Consumer App मध्ये करू शकता. त्यासाठी किती खर्च येईल ते आधी ${a.bill.discomName} ला विचारा.` : ''}` });
  }

  if (cl.other === true && Math.abs(c.other) >= 50) {
    const list = k => b.otherItems.map(i => `${UP_OTHER_NAMES[i.key][k]} <b>${i.amount < 0 ? '− ' : ''}${upRs(Math.abs(i.amount))}</b>`).join('; ');
    const up = c.other > 0, t = upRs(Math.abs(c.other));
    out.push({ id: 'UP_OTHER_CHARGES', sev: up ? 'a' : 'g', route: 'l1',
      en_t: up ? `${t} of this bill is not for electricity` : `Adjustments took ${t} off this bill`,
      hi_t: up ? `इस बिल में ${t} बिजली के नहीं हैं` : `समायोजन से इस बिल में ${t} कम हुए`,
      mr_t: up ? `या देयकातील ${t} विजेचे नाहीत` : `समायोजनामुळे या देयकात ${t} कमी झाले`,
      en: `Table 3 of your bill lists these separately: ${list(0)}.`, hi: `आपके बिल के टेबल 3 में ये अलग से लिखे हैं: ${list(1)}।`, mr: `तुमच्या देयकातील टेबल 3 मध्ये हे वेगळे दिले आहेत: ${list(2)}.` });
  }

  if (b.days < 25) out.push({ id: 'UP_SHORT_PERIOD', sev: 'b', route: 'l1',
    en_t: `This bill covers only ${b.days} days`, hi_t: `यह बिल सिर्फ़ ${b.days} दिन का है`, mr_t: `हे देयक फक्त ${b.days} दिवसांचे आहे`,
    en: `The units are for ${b.days} days, and the slab limits were reduced to match, so you reached the higher rates sooner.${cl.fixed === true ? ` The demand charge was not reduced: <b>${upRs(c.fixed)}</b> is the rate for a full month.` : ''}`,
    hi: `यूनिट ${b.days} दिन की हैं और स्लैब की सीमाएँ भी उसी हिसाब से घटाई गईं, इसलिए ऊँची दरें जल्दी लग गईं।${cl.fixed === true ? ` डिमांड शुल्क नहीं घटाया गया: <b>${upRs(c.fixed)}</b> पूरे महीने की दर है।` : ''}`,
    mr: `युनिट ${b.days} दिवसांची आहेत आणि टप्प्यांच्या मर्यादाही त्यानुसार कमी केल्या, त्यामुळे वरचे दर लवकर लागले.${cl.fixed === true ? ` मागणी आकार कमी केला नाही: <b>${upRs(c.fixed)}</b> हा पूर्ण महिन्याचा दर आहे.` : ''}` });

  if (cl.fuel === true && Math.abs(b.fuelPct) >= 5) {
    const up = b.fuelPct > 0, p = Math.abs(b.fuelPct), t = upRs(Math.abs(c.fuel));
    out.push({ id: 'UP_FPPA', sev: up ? 'b' : 'g', route: 'l1',
      en_t: up ? `The fuel adjustment added ${t}` : `The fuel adjustment took ${t} off`,
      hi_t: up ? `ईंधन समायोजन से ${t} बढ़े` : `ईंधन समायोजन से ${t} घटे`, mr_t: up ? `इंधन समायोजनामुळे ${t} वाढले` : `इंधन समायोजनामुळे ${t} कमी झाले`,
      en: `${a.bill.discomName} ${up ? 'added' : 'gave back'} <b>${p}%</b> on the energy and demand charges this time. This percentage changes every month and can go up or down, so the same units can cost a different amount next month.`,
      hi: `इस बार ${a.bill.discomName} ने ऊर्जा और डिमांड शुल्क पर <b>${p}%</b> ${up ? 'जोड़ा' : 'घटाया'}। यह प्रतिशत हर महीने बदलता है और ऊपर या नीचे जा सकता है, इसलिए उतनी ही यूनिट अगले महीने अलग रकम की हो सकती हैं।`,
      mr: `यावेळी ${a.bill.discomName} ने वीज आणि मागणी आकारावर <b>${p}%</b> ${up ? 'वाढवले' : 'कमी केले'}. ही टक्केवारी दर महिन्याला बदलते आणि वर किंवा खाली जाऊ शकते, त्यामुळे तेवढीच युनिट पुढच्या महिन्यात वेगळ्या रकमेची असू शकतात.` });
  }

  if (cl.slabTable === false && upBasis(b) === 'rates') {
    const t = upRs(upSum(b.slabTable.map(s => s.net)));
    out.push({ id: 'UP_SLAB_TABLE', sev: 'b', route: 'l1',
      en_t: 'The slab table on this bill does not match the energy charge', hi_t: 'इस बिल की स्लैब टेबल ऊर्जा शुल्क से मेल नहीं खाती', mr_t: 'या देयकातील टप्प्यांचा तक्ता वीज आकाराशी जुळत नाही',
      en: `The slab amounts in Table 2 add up to <b>${t}</b>, but you were charged <b>${upRs(c.energyPrinted)}</b> for energy. The charge is the figure that matches the rates on other ${a.bill.discomName} bills, so the total you are asked to pay is consistent.`,
      hi: `टेबल 2 की स्लैब रकमें जोड़ने पर <b>${t}</b> बनते हैं, पर आपसे ऊर्जा शुल्क <b>${upRs(c.energyPrinted)}</b> लिया गया। दूसरे ${a.bill.discomName} बिलों की दरों से लिया गया शुल्क ही मेल खाता है, इसलिए माँगी गई कुल रकम सही बैठती है।`,
      mr: `टेबल 2 मधील टप्प्यांच्या रकमांची बेरीज <b>${t}</b> होते, पण तुम्हाला वीज आकार <b>${upRs(c.energyPrinted)}</b> लागला. इतर ${a.bill.discomName} देयकांतील दरांशी लागलेला आकारच जुळतो, त्यामुळे मागितलेली एकूण रक्कम सुसंगत आहे.` });
  }
  return out;
}

/* The standing note: what solar does not remove. */
function upStanding(a) {
  const b = a.bill, c = b.charges, min = Math.round(UP_MIN_DEMAND * b.kw * 100) / 100, floor = upRs(Math.round(min * UP_FIXED_PER_KW * 100) / 100);
  return [{ id: 'UP_CHARGE_FLOOR', sev: 'g', route: 'l1',
    en_t: 'What solar does not remove', hi_t: 'सोलर से क्या नहीं हटता', mr_t: 'सौर ऊर्जेमुळे काय कमी होत नाही',
    en: `The demand charge (<b>${upRs(c.fixed)}</b> here) depends on the highest load your home draws in the month, not on units. It is ₹${UP_FIXED_PER_KW} a month for each kW, counted on at least 75% of your sanctioned load. For your <b>${upN(b.kw)} kW</b> connection that is at least <b>${floor}</b> a month. Electricity duty of 5% is added on top.`,
    hi: `डिमांड शुल्क (यहाँ <b>${upRs(c.fixed)}</b>) यूनिट पर नहीं, महीने में आपके घर के सबसे ऊँचे लोड पर निर्भर है। यह हर kW पर ₹${UP_FIXED_PER_KW} महीना है, और कम से कम स्वीकृत भार के 75% पर गिना जाता है। आपके <b>${upN(b.kw)} kW</b> कनेक्शन के लिए यह महीने में कम से कम <b>${floor}</b> है। इस पर 5% विद्युत कर अलग लगता है।`,
    mr: `मागणी आकार (इथे <b>${upRs(c.fixed)}</b>) युनिटवर नाही, तर महिन्यातील तुमच्या घराच्या कमाल भारावर अवलंबून असतो. तो प्रत्येक kW ला महिना ₹${UP_FIXED_PER_KW} आहे, आणि किमान मंजूर भाराच्या 75% वर मोजला जातो. तुमच्या <b>${upN(b.kw)} kW</b> जोडणीसाठी तो महिन्याला किमान <b>${floor}</b> आहे. त्यावर 5% वीज शुल्क वेगळे लागते.` }];
}

/* Answers for the Q&A block, each [en, hi, mr]. */
function upQuestions(a) {
  const b = a.bill, c = b.charges, f = upRs(c.fixed), fp = upRs(Math.abs(c.fuel)), s = b.days / 30;
  const one = Math.round(150 * s), two = Math.round(300 * s), up = c.fuel >= 0, known = upBasis(b) === 'rates';
  return {
    zero: b.payable <= 0
      ? ['This time there is nothing to pay. Credit from earlier bills covered the charges you see.', 'इस बार कुछ भरना नहीं है। जो चार्ज दिख रहे हैं, वे पिछले बिलों की जमा से पूरे हो गए।', 'यावेळी काहीही भरायचे नाही. दिसणारे आकार मागील देयकांच्या जमेतून भागले.']
      : [`${a.totalUnits > 0 ? `You took <b>${upN(a.totalUnits)}</b> more units from the grid than you sent, and those are charged. ` : ''}The demand charge (<b>${f}</b>) applies either way, because it depends on your highest load in the month rather than on units.`,
        `${a.totalUnits > 0 ? `आपने ग्रिड को जितनी यूनिट भेजीं, उससे <b>${upN(a.totalUnits)}</b> ज़्यादा लीं, और उनका चार्ज लगता है। ` : ''}डिमांड शुल्क (<b>${f}</b>) हर हाल में लगता है, क्योंकि वह यूनिट पर नहीं, महीने के सबसे ऊँचे लोड पर निर्भर है।`,
        `${a.totalUnits > 0 ? `तुम्ही ग्रिडला पाठवलेल्यापेक्षा <b>${upN(a.totalUnits)}</b> युनिट जास्त घेतली, आणि त्यांचा आकार लागतो. ` : ''}मागणी आकार (<b>${f}</b>) कसेही लागतोच, कारण तो युनिटवर नाही तर महिन्यातील कमाल भारावर अवलंबून असतो.`],
    extraQ: ['What is the FPPA surcharge?', 'FPPA सरचार्ज क्या है?', 'FPPA अधिभार म्हणजे काय?'],
    extra: [`It passes on changes in what ${a.bill.discomName} pays for fuel and power. The percentage changes every month and can be a charge or a reduction. On this bill it ${up ? 'added' : 'took off'} <b>${fp}</b>.`,
      `${a.bill.discomName} को ईंधन और बिजली की ख़रीद में जो बदलाव पड़ता है, वह इसमें आता है। इसका प्रतिशत हर महीने बदलता है और यह चार्ज भी हो सकता है, कटौती भी। इस बिल में इससे <b>${fp}</b> ${up ? 'जुड़े' : 'घटे'}।`,
      `${a.bill.discomName} च्या इंधन व वीज खरेदी खर्चातील बदल यातून येतो. याची टक्केवारी दर महिन्याला बदलते आणि तो आकारही असू शकतो, कपातही. या देयकात यामुळे <b>${fp}</b> ${up ? 'वाढले' : 'कमी झाले'}.`],
    steps: [`There are two usual reasons. The rate rises in steps: ${known ? `on this bill the first <b>${one}</b> units cost ₹5.50 each, units up to <b>${two}</b> cost ₹6.00, and the rest ₹6.50, before fuel adjustment and duty` : 'units past each step cost more'}. The demand charge also follows your highest load, so one evening with everything switched on can raise the bill without adding many units.`,
      `आम तौर पर दो वजहें होती हैं। रेट सीढ़ियों में बढ़ता है: ${known ? `इस बिल में पहली <b>${one}</b> यूनिट ₹5.50 की, <b>${two}</b> तक की ₹6.00 की और बाकी ₹6.50 की हैं, ईंधन समायोजन और कर से पहले` : 'हर सीढ़ी के आगे की यूनिट महँगी होती है'}। डिमांड शुल्क सबसे ऊँचे लोड पर चलता है, इसलिए एक शाम सब कुछ साथ चलाने से यूनिट ज़्यादा बढ़े बिना भी बिल बढ़ सकता है।`,
      `सहसा दोन कारणे असतात. दर टप्प्यांनी वाढतो: ${known ? `या देयकात पहिली <b>${one}</b> युनिट ₹5.50 ची, <b>${two}</b> पर्यंतची ₹6.00 ची आणि उरलेली ₹6.50 ची आहेत, इंधन समायोजन आणि वीज शुल्कापूर्वी` : 'प्रत्येक टप्प्यापुढची युनिट महाग असतात'}. मागणी आकार कमाल भारावर चालतो, त्यामुळे एका संध्याकाळी सर्व काही एकत्र चालवल्यास युनिट फार न वाढताही देयक वाढू शकते.`]
  };
}

/* [term, as printed on the bill, meaning] */
const UP_GLOSSARY = {
  en: [
    ['Energy charge', 'Energy Charges', 'The cost of your net units: what you took from the grid minus what you sent. Table 2 prints a higher rate and takes a “cross subsidy” off it. What you pay is the difference{R}.'],
    ['Demand charge', 'Fixed/Demand Charges', '₹110 a month for each kW of “Billed Demand”. That is the highest load your meter recorded, or 75% of your sanctioned load if that is higher.'],
    ['Excess demand penalty', 'Excess Demand Penalty', 'Another ₹110 for each kW by which your highest load went above your sanctioned load.'],
    ['Fuel adjustment', 'FPPA Surcharge', 'Passes on changes in {D}’s fuel and power costs. It is a percentage that changes every month. A minus figure reduces your bill.'],
    ['Electricity duty', 'Electricity Duty', 'A state tax of 5% on the charges above.'],
    ['Other charges', 'Other Charges (As per Table 3)', 'One-off items such as a security deposit, interest paid to you on that deposit, or corrections. Table 3 lists each one.'],
    ['Previous dues', 'Previous Dues / Arrear Amount', 'The balance from earlier bills. It is added to this cycle’s charge.'],
    ['Late payment surcharge', 'LPSC', 'Added when an earlier bill was paid after its due date.'],
    ['Due-date rebate', 'Due Date Rebate', 'About 1% off if you pay by the due date. The lower amount is printed as “Payable by Due Date”.']
  ],
  hi: [
    ['ऊर्जा शुल्क', 'Energy Charges', 'आपकी नेट यूनिट की क़ीमत: ग्रिड से ली गई में से भेजी गई घटाकर। टेबल 2 में ऊँची दर छपती है और उसमें से “क्रॉस सब्सिडी” घटती है। आप अंतर भरते हैं{R}।'],
    ['डिमांड शुल्क', 'Fixed/Demand Charges', '“Billed Demand” के हर kW पर ₹110 महीना। यह मीटर में दर्ज सबसे ऊँचा लोड है, या स्वीकृत भार का 75%, जो भी ज़्यादा हो।'],
    ['अधिक डिमांड पेनल्टी', 'Excess Demand Penalty', 'आपका सबसे ऊँचा लोड स्वीकृत भार से जितने kW ऊपर गया, उस हर kW पर ₹110 और।'],
    ['ईंधन समायोजन', 'FPPA Surcharge', '{D} की ईंधन और बिजली की लागत में बदलाव। यह हर महीने बदलने वाला प्रतिशत है। माइनस रकम से बिल घटता है।'],
    ['विद्युत कर', 'Electricity Duty', 'ऊपर के शुल्कों पर 5% राज्य कर।'],
    ['अन्य शुल्क', 'Other Charges (As per Table 3)', 'एक बार की मदें, जैसे जमानत राशि, उस पर आपको मिला ब्याज, या सुधार। टेबल 3 में हर मद अलग लिखी है।'],
    ['पिछला बकाया', 'Previous Dues / Arrear Amount', 'पिछले बिलों की बाकी रकम। यह इस चक्र के चार्ज में जुड़ती है।'],
    ['विलंब भुगतान अधिभार', 'LPSC', 'पिछला बिल देय तारीख़ के बाद भरने पर जुड़ता है।'],
    ['समय पर भुगतान की छूट', 'Due Date Rebate', 'देय तारीख़ तक भरने पर लगभग 1% कम। घटी हुई रकम “Payable by Due Date” में छपी होती है।']
  ],
  mr: [
    ['वीज आकार', 'Energy Charges', 'तुमच्या निव्वळ युनिटची किंमत: ग्रिडमधून घेतलेल्यातून पाठवलेली वजा करून. टेबल 2 मध्ये जास्त दर छापला जातो आणि त्यातून “क्रॉस सबसिडी” वजा होते. तुम्ही फरक भरता{R}.'],
    ['मागणी आकार', 'Fixed/Demand Charges', '“Billed Demand” च्या प्रत्येक kW ला महिना ₹110. हा मीटरने नोंदवलेला कमाल भार, किंवा मंजूर भाराच्या 75%, यांपैकी जे जास्त ते.'],
    ['जास्त मागणी दंड', 'Excess Demand Penalty', 'तुमचा कमाल भार मंजूर भारापेक्षा जितके kW जास्त गेला, त्या प्रत्येक kW ला आणखी ₹110.'],
    ['इंधन समायोजन', 'FPPA Surcharge', '{D} च्या इंधन व वीज खर्चातील बदल. ही दर महिन्याला बदलणारी टक्केवारी आहे. वजा रक्कम देयक कमी करते.'],
    ['वीज शुल्क', 'Electricity Duty', 'वरील आकारांवर 5% राज्य कर.'],
    ['इतर आकार', 'Other Charges (As per Table 3)', 'एकदाच लागणाऱ्या बाबी, जसे सुरक्षा ठेव, त्यावर तुम्हाला मिळालेले व्याज, किंवा दुरुस्त्या. टेबल 3 मध्ये प्रत्येक बाब वेगळी दिली आहे.'],
    ['मागील थकबाकी', 'Previous Dues / Arrear Amount', 'मागील देयकांची उरलेली रक्कम. ती या चक्राच्या आकारात जोडली जाते.'],
    ['विलंब अधिभार', 'LPSC', 'मागील देयक देय तारखेनंतर भरल्यास जोडला जातो.'],
    ['वेळेवर भरण्याची सवलत', 'Due Date Rebate', 'देय तारखेपर्यंत भरल्यास सुमारे 1% कमी. कमी झालेली रक्कम “Payable by Due Date” मध्ये छापलेली असते.']
  ]
};

/* {D} is the company; {R} the rates, given only when they reproduced this bill. */
const UP_RATE_TEXT = { en: ': ₹5.50, ₹6.00 or ₹6.50 a unit', hi: ': ₹5.50, ₹6.00 या ₹6.50 प्रति यूनिट', mr: ': प्रति युनिट ₹5.50, ₹6.00 किंवा ₹6.50' };
const upGlossary = (a, lang) => UP_GLOSSARY[lang].map(r => r.map(t => t.replace('{D}', a.bill.discomName).replace('{R}', upBasis(a.bill) === 'rates' ? UP_RATE_TEXT[lang] : '')));

module.exports = { upChargeRows, upInCredit, upArrears, upNotRead, upCycle, upStanding, upQuestions, upGlossary, UP_GLOSSARY };
