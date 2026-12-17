const { inr0 } = require('../util.js');
const { schemeTierRJ, RJ_DUTY_PER_UNIT, RJ_CESS_PER_UNIT } = require('../engine/tariff-rj.js');

/* ============================================================
   RAJASTHAN COPY — everything said only to a JVVNL customer.

   Kept in one place because the Rajasthan bill works differently in
   ways customers ask about: surplus units are paid for in money rather
   than banked, duty is charged on solar used at home, and the free-
   electricity scheme changes sharply at 100 and 200 units a month.
   ============================================================ */
const rjN = v => v.toLocaleString('en-IN');
const rjRs = v => '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/* the scheme paid for everything on line 18 */
const rjAllWaived = c => c.subsidy > 0 && Math.abs(c.subsidy - c.total18) <= 0.02;

/* Charge rows shared by the on-screen ledger, the email and the
   provenance table, so the three cannot drift apart. Each is
   [en, hi, mr, amount, note en, note hi, note mr]. Zero rows are
   dropped, and the rest always add up to this cycle's charge. */
function rjChargeRows(a) {
  const R = a.recon, b = a.bill, odd = b.bp !== 1, bp = b.bp.toFixed(2);
  const rate = b.closures && b.closures.surplusRate, printed = ['as printed', 'जैसा छपा है', 'छापल्याप्रमाणे'];
  return [
    ['Energy charge', 'ऊर्जा शुल्क', 'वीज आकार', R.energy,
      `${rjN(a.totalUnits)} units${odd ? ', billing period ' + bp : ''}`,
      `${rjN(a.totalUnits)} यूनिट${odd ? ', बिलिंग अवधि ' + bp : ''}`,
      `${rjN(a.totalUnits)} युनिट${odd ? ', देयक कालावधी ' + bp : ''}`],
    ['Fixed charge', 'स्थायी शुल्क', 'स्थिर आकार', R.fixed, ...printed],
    ['Fuel surcharge', 'फ्यूल सरचार्ज', 'इंधन अधिभार', R.fuel, ...printed],
    ['Electricity duty', 'विद्युत शुल्क', 'वीज शुल्क', R.duty, ...(b.dutyUnits == null ? printed : [
      `${rjN(b.dutyUnits)} units used at home × ₹0.40`,
      `घर में खपत ${rjN(b.dutyUnits)} यूनिट × ₹0.40`,
      `घरातील वापर ${rjN(b.dutyUnits)} युनिट × ₹0.40`])],
    ['Urban cess', 'नगरीय उपकर', 'नागरी उपकर', R.cess,
      `${rjN(b.imp)} units imported × ₹0.15`, `इम्पोर्ट ${rjN(b.imp)} यूनिट × ₹0.15`, `इम्पोर्ट ${rjN(b.imp)} युनिट × ₹0.15`],
    ['Other charges and rebates', 'अन्य शुल्क एवं छूट', 'इतर आकार व सवलत', R.other, ...printed],
    ['Free-electricity scheme', 'निशुल्क बिजली योजना', 'मोफत वीज योजना', -R.subsidy, 'line 21', 'लाइन 21', 'ओळ 21'],
    ['Surplus solar bought by JVVNL', 'JVVNL द्वारा ख़रीदी अतिरिक्त सोलर', 'JVVNL ने विकत घेतलेली अतिरिक्त सौर वीज', -R.solarCredit,
      ...(rate ? [`${rjN(b.surplus)} units × ₹${rate.toFixed(2)}`, `${rjN(b.surplus)} यूनिट × ₹${rate.toFixed(2)}`, `${rjN(b.surplus)} युनिट × ₹${rate.toFixed(2)}`]
        : ['line 20', 'लाइन 20', 'ओळ 20'])]
  ].filter(r => r[3]);
}

/* The bill is settled by credit and JVVNL owes the customer. */
function rjInCredit(a) {
  const b = a.bill, owed = inr0(-b.payable), old = b.charges.arrears < 0 ? inr0(-b.charges.arrears) : null;
  return { id: 'RJ_ACCOUNT_CREDIT', sev: 'g', route: 'l1',
    en_t: 'Nothing to pay — your account is ₹' + owed + ' in credit',
    hi_t: 'कुछ नहीं भरना है — आपके खाते में ₹' + owed + ' जमा हैं',
    mr_t: 'काहीही भरायचे नाही — तुमच्या खात्यावर ₹' + owed + ' जमा आहेत',
    en: `The minus sign on this bill means JVVNL owes you, not the other way round. <b>₹${owed}</b> is left in your favour after this bill was settled${old ? `. You came into it with <b>₹${old}</b> of credit from earlier bills` : ''}.`,
    hi: `इस बिल पर माइनस का निशान बताता है कि पैसा JVVNL को आपको देना है, आपको उसे नहीं। इस बिल का हिसाब होने के बाद <b>₹${owed}</b> आपके पक्ष में बचे हैं${old ? `। पिछले बिलों से <b>₹${old}</b> की जमा पहले से थी` : ''}।`,
    mr: `या देयकावरील वजा चिन्हाचा अर्थ JVVNL तुम्हाला देणे लागते, तुम्ही नाही. या देयकाचा हिशोब झाल्यावर <b>₹${owed}</b> तुमच्या बाजूने शिल्लक आहेत${old ? `. मागील देयकांतून <b>₹${old}</b> ची जमा आधीच होती` : ''}.` };
}

/* Findings about the cycle itself, most useful first. */
function rjCycle(a) {
  const b = a.bill, c = b.charges, rate = (b.closures || {}).surplusRate, out = [];
  if (b.surplus > 0) {
    const sold = c.solarCredit > 0, s = rjN(b.surplus), r = rate ? rate.toFixed(2) : null;
    out.push({ id: 'RJ_NET_EXPORT', sev: 'g', route: 'l1',
      en_t: 'You sent ' + s + ' more units to the grid than you took',
      hi_t: 'आपने ग्रिड से जितनी लीं, उससे ' + s + ' यूनिट ज़्यादा भेजीं',
      mr_t: 'तुम्ही घेतलेल्यापेक्षा ' + s + ' युनिट जास्त ग्रिडला पाठवली',
      en: `Your solar sent <b>${rjN(b.exp)} units</b> to the grid and you took <b>${rjN(b.imp)}</b> back, so there is no energy charge.`
        + (sold ? ` JVVNL bought the extra <b>${s} units</b>${r ? ` at <b>₹${r}</b> each` : ''} and took <b>${rjRs(c.solarCredit)}</b> off this bill. The surplus is paid for in money, not carried forward as units.` : '')
        + (rjAllWaived(c) ? ' The other charges were waived under the free-electricity scheme.' : ' What is left is the fixed charge and the levies.'),
      hi: `आपके सोलर ने ग्रिड को <b>${rjN(b.exp)} यूनिट</b> भेजीं और आपने <b>${rjN(b.imp)}</b> वापस लीं, इसलिए कोई एनर्जी चार्ज नहीं है।`
        + (sold ? ` JVVNL ने बची हुई <b>${s} यूनिट</b>${r ? ` <b>₹${r}</b> प्रति यूनिट पर` : ''} ख़रीदीं और इस बिल से <b>${rjRs(c.solarCredit)}</b> घटाए। अतिरिक्त यूनिट का पैसा मिलता है, वे यूनिट के रूप में आगे नहीं जातीं।` : '')
        + (rjAllWaived(c) ? ' बाकी चार्ज निशुल्क बिजली योजना में माफ़ हो गए।' : ' जो बचा वह स्थायी शुल्क और कर हैं।'),
      mr: `तुमच्या सौर संचाने ग्रिडला <b>${rjN(b.exp)} युनिट</b> पाठवली आणि तुम्ही <b>${rjN(b.imp)}</b> परत घेतली, त्यामुळे वीज आकार नाही.`
        + (sold ? ` JVVNL ने उरलेली <b>${s} युनिट</b>${r ? ` प्रत्येकी <b>₹${r}</b> दराने` : ''} विकत घेतली आणि या देयकातून <b>${rjRs(c.solarCredit)}</b> वजा केले. अतिरिक्त युनिटचे पैसे मिळतात, ती युनिट म्हणून पुढे जात नाहीत.` : '')
        + (rjAllWaived(c) ? ' इतर आकार मोफत वीज योजनेत माफ झाले.' : ' उरले ते स्थिर आकार आणि कर.') });
  } else if (a.totalUnits > 0) {
    const u = rjN(a.totalUnits), share = Math.round(c.energyPrinted / c.total18 * 100);
    out.push({ id: 'RJ_NET_UNITS', sev: 'b', route: 'l1',
      en_t: 'You were charged for ' + u + ' units after your solar was set off',
      hi_t: 'सोलर घटाने के बाद आपसे ' + u + ' यूनिट का चार्ज लिया गया',
      mr_t: 'सौर वीज वजा केल्यावर तुम्हाला ' + u + ' युनिटचे देयक लागले',
      en: `You took <b>${rjN(b.imp)} units</b> from the grid and sent <b>${rjN(b.exp)}</b> back, leaving <b>${u}</b> to pay for. Those units cost <b>${rjRs(c.energyPrinted)}</b>, which is ${share}% of this cycle's charges before any scheme benefit.`,
      hi: `आपने ग्रिड से <b>${rjN(b.imp)} यूनिट</b> लीं और <b>${rjN(b.exp)}</b> भेजीं, इसलिए <b>${u}</b> यूनिट का पैसा देना है। इनकी क़ीमत <b>${rjRs(c.energyPrinted)}</b> है, जो योजना की छूट से पहले इस चक्र के चार्ज का ${share}% है।`,
      mr: `तुम्ही ग्रिडमधून <b>${rjN(b.imp)} युनिट</b> घेतली आणि <b>${rjN(b.exp)}</b> पाठवली, त्यामुळे <b>${u}</b> युनिटचे पैसे द्यायचे आहेत. त्यांची किंमत <b>${rjRs(c.energyPrinted)}</b> आहे, म्हणजे योजनेच्या सवलतीपूर्वी या चक्राच्या आकाराच्या ${share}%.` });
  }
  if (b.unseenImport > 1) {
    const seen = rjN(Math.round((b.imp - b.unseenImport) * 100) / 100), gap = rjN(b.unseenImport);
    out.push({ id: 'RJ_METER_READINGS', sev: 'a', route: 'liaison',
      en_t: 'The meter readings do not cover all the units billed',
      hi_t: 'मीटर रीडिंग से सारी यूनिट नहीं निकलतीं',
      mr_t: 'मीटर रीडिंगमधून सर्व युनिट निघत नाहीत',
      en: `The import readings printed here account for <b>${seen}</b> units, but the bill counts <b>${rjN(b.imp)}</b>. The other <b>${gap}</b> are not shown in any reading. A meter replaced mid-cycle would explain it, with the old meter's units added in, but the bill does not say so. JVVNL can confirm it.`,
      hi: `यहाँ छपी इम्पोर्ट रीडिंग से <b>${seen}</b> यूनिट निकलती हैं, पर बिल में <b>${rjN(b.imp)}</b> गिनी गई हैं। बाकी <b>${gap}</b> किसी रीडिंग में नहीं दिखतीं। बीच में मीटर बदला हो और पुराने मीटर की यूनिट जुड़ी हों तो ऐसा हो सकता है, पर बिल यह नहीं बताता। JVVNL इसकी पुष्टि कर सकता है।`,
      mr: `इथे छापलेल्या इम्पोर्ट रीडिंगमधून <b>${seen}</b> युनिट निघतात, पण देयकात <b>${rjN(b.imp)}</b> मोजली आहेत. उरलेली <b>${gap}</b> कोणत्याही रीडिंगमध्ये दिसत नाहीत. मध्येच मीटर बदलून जुन्या मीटरची युनिट जोडली असल्यास असे होऊ शकते, पण देयक तसे सांगत नाही. JVVNL याची खात्री करू शकते.` });
  }
  return out;
}

/* What the scheme did, said only when its rule reproduced line 21. */
function rjSchemeRule(a) {
  const b = a.bill, c = b.charges, tier = schemeTierRJ(a.totalUnits, b.bp), odd = b.bp !== 1;
  const m = odd ? [' a month on average', ' (मासिक औसत)', ' (मासिक सरासरी)'] : ['', '', ''];
  if (tier === 'full') return [
    ` Your net use was 100 units or less${m[0]}, so the whole of this cycle's charge was waived.`,
    ` आपकी नेट खपत 100 यूनिट या उससे कम${m[1]} रही, इसलिए इस चक्र का पूरा चार्ज माफ़ हुआ।`,
    ` तुमचा निव्वळ वापर 100 युनिट किंवा कमी${m[2]} होता, म्हणून या चक्राचा संपूर्ण आकार माफ झाला.`];
  if (tier === 'mid') return [
    ` Your net use was between 100 and 200 units${m[0]}, so it covered the first 100 units and also waived the fixed charge, fuel surcharge, duty and cess.`,
    ` आपकी नेट खपत 100 से 200 यूनिट${m[1]} के बीच रही, इसलिए पहली 100 यूनिट के साथ स्थायी शुल्क, फ्यूल सरचार्ज, विद्युत शुल्क और उपकर भी माफ़ हुए।`,
    ` तुमचा निव्वळ वापर 100 ते 200 युनिट${m[2]} होता, म्हणून पहिल्या 100 युनिटसह स्थिर आकार, इंधन अधिभार, वीज शुल्क आणि उपकरही माफ झाले.`];
  /* close enough to 200 that shifting use into daylight could get there */
  const near = a.totalUnits / b.bp <= 300, x = rjRs(Math.round((c.total18 - c.energyPrinted) * 100) / 100);
  return [
    ` Your net use was above 200 units${m[0]}, so it covered only the energy charge on the first 100.` + (near ? ` At 200 units a month or fewer it also waives the fixed charge, fuel surcharge, duty and cess, which came to <b>${x}</b> on this bill.` : ''),
    ` आपकी नेट खपत 200 यूनिट से ज़्यादा${m[1]} रही, इसलिए सिर्फ़ पहली 100 यूनिट का एनर्जी चार्ज माफ़ हुआ।` + (near ? ` महीने में 200 यूनिट या कम होने पर स्थायी शुल्क, फ्यूल सरचार्ज, विद्युत शुल्क और उपकर भी माफ़ होते हैं, जो इस बिल में <b>${x}</b> थे।` : ''),
    ` तुमचा निव्वळ वापर 200 युनिटपेक्षा जास्त${m[2]} होता, म्हणून फक्त पहिल्या 100 युनिटचा वीज आकार माफ झाला.` + (near ? ` महिन्याला 200 युनिट किंवा कमी असल्यास स्थिर आकार, इंधन अधिभार, वीज शुल्क आणि उपकरही माफ होतात, जे या देयकात <b>${x}</b> होते.` : '')];
}

/* Standing notes: the scheme, then what solar cannot remove. */
function rjStanding(a) {
  const b = a.bill, c = b.charges, out = [];
  if (c.subsidy > 0) {
    const say = b.closures && b.closures.subsidy === true ? rjSchemeRule(a) : ['', '', ''], off = inr0(c.subsidy);
    out.push({ id: 'RJ_SCHEME', sev: 'g', route: 'l1',
      en_t: 'The free-electricity scheme took ₹' + off + ' off this bill',
      hi_t: 'निशुल्क बिजली योजना से इस बिल में ₹' + off + ' कम हुए',
      mr_t: 'मोफत वीज योजनेमुळे या देयकात ₹' + off + ' कमी झाले',
      en: `Line 21 of your bill is the state's Mukhya Mantri Nishulk Bijli Yojana.${say[0]}`,
      hi: `आपके बिल की लाइन 21 मुख्यमंत्री निशुल्क बिजली योजना की है।${say[1]}`,
      mr: `तुमच्या देयकातील ओळ 21 ही मुख्यमंत्री निशुल्क बिजली योजनेची आहे.${say[2]}` });
  } else if (!b.schemeRegistered) out.push({ id: 'RJ_SCHEME_NOT_REGISTERED', sev: 'b', route: 'l1',
    en_t: 'No free-electricity benefit on this bill',
    hi_t: 'इस बिल में निशुल्क बिजली योजना का लाभ नहीं है',
    mr_t: 'या देयकात मोफत वीज योजनेचा लाभ नाही',
    en: 'Your bill shows no "Mehngai Rahat Reg. No.", and no Mukhya Mantri Nishulk Bijli Yojana benefit was given. Bills that carry that number get a deduction on line 21. Ask JVVNL whether your connection is eligible.',
    hi: 'आपके बिल पर "Mehngai Rahat Reg. No." नहीं है, और मुख्यमंत्री निशुल्क बिजली योजना का लाभ नहीं मिला। जिन बिलों पर यह नंबर होता है, उनमें लाइन 21 पर छूट मिलती है। JVVNL से पूछें कि आपका कनेक्शन इसके योग्य है या नहीं।',
    mr: 'तुमच्या देयकावर "Mehngai Rahat Reg. No." नाही, आणि मुख्यमंत्री निशुल्क बिजली योजनेचा लाभ मिळालेला नाही. ज्या देयकांवर हा क्रमांक असतो त्यांना ओळ 21 वर सवलत मिळते. तुमची जोडणी पात्र आहे का ते JVVNL कडे विचारा.' });

  const duty = RJ_DUTY_PER_UNIT.toFixed(2), cess = RJ_CESS_PER_UNIT.toFixed(2), du = b.dutyUnits, waived = rjAllWaived(c);
  out.push({ id: 'RJ_CHARGE_FLOOR', sev: 'g', route: 'l1',
    en_t: 'What solar does not remove', hi_t: 'सोलर से क्या नहीं हटता', mr_t: 'सौर ऊर्जेमुळे काय कमी होत नाही',
    en: `The fixed charge (<b>${rjRs(c.fixed)}</b> here) does not depend on this month's units. Electricity duty is ₹${duty} on every unit your home used, including solar you used directly${du != null ? `: <b>${rjN(du)}</b> units, <b>${rjRs(c.duty)}</b>` : ''}.`
      + (c.urbanCess > 0 ? ` Urban cess is ₹${cess} on every unit you took from the grid, before your export is set off: <b>${rjRs(c.urbanCess)}</b>.` : '') + (waived ? ' This time the scheme covered all of them.' : ''),
    hi: `स्थायी शुल्क (यहाँ <b>${rjRs(c.fixed)}</b>) इस महीने की यूनिट पर निर्भर नहीं है। विद्युत शुल्क घर में खपी हर यूनिट पर ₹${duty} है, सीधे इस्तेमाल हुई सोलर समेत${du != null ? `: <b>${rjN(du)}</b> यूनिट, <b>${rjRs(c.duty)}</b>` : ''}।`
      + (c.urbanCess > 0 ? ` नगरीय उपकर ग्रिड से ली गई हर यूनिट पर ₹${cess} है, एक्सपोर्ट घटाने से पहले: <b>${rjRs(c.urbanCess)}</b>।` : '') + (waived ? ' इस बार योजना ने ये सब माफ़ कर दिए।' : ''),
    mr: `स्थिर आकार (इथे <b>${rjRs(c.fixed)}</b>) या महिन्याच्या युनिटवर अवलंबून नाही. वीज शुल्क घरात वापरलेल्या प्रत्येक युनिटवर ₹${duty} आहे, थेट वापरलेल्या सौर विजेसह${du != null ? `: <b>${rjN(du)}</b> युनिट, <b>${rjRs(c.duty)}</b>` : ''}.`
      + (c.urbanCess > 0 ? ` नागरी उपकर ग्रिडमधून घेतलेल्या प्रत्येक युनिटवर ₹${cess} आहे, एक्सपोर्ट वजा करण्यापूर्वी: <b>${rjRs(c.urbanCess)}</b>.` : '') + (waived ? ' यावेळी योजनेने हे सर्व माफ केले.' : '') });
  return out;
}

/* Answers for the Q&A block, each [en, hi, mr]. */
function rjQuestions(a) {
  const b = a.bill, c = b.charges, f = rjRs(c.fixed), d = rjRs(c.duty);
  return {
    zero: b.payable <= 0
      ? ['This time there is nothing to pay. The charges you still see are shown before the credits that covered them.',
        'इस बार कुछ भरना नहीं है। जो चार्ज दिख रहे हैं, वे उन्हें पूरा करने वाली जमा से पहले के हैं।',
        'यावेळी काहीही भरायचे नाही. दिसणारे आकार हे त्यांना भागवणाऱ्या जमेआधीचे आहेत.']
      : [`Solar reduces the units you are charged for, not every line. The fixed charge (<b>${f}</b>) does not depend on this month's units, and electricity duty (<b>${d}</b>) is charged even on solar you use at home.`,
        `सोलर चार्ज वाली यूनिट घटाता है, हर लाइन नहीं। स्थायी शुल्क (<b>${f}</b>) इस महीने की यूनिट पर निर्भर नहीं है, और विद्युत शुल्क (<b>${d}</b>) घर में इस्तेमाल हुई सोलर पर भी लगता है।`,
        `सौर ऊर्जा आकारली जाणारी युनिट कमी करते, प्रत्येक ओळ नाही. स्थिर आकार (<b>${f}</b>) या महिन्याच्या युनिटवर अवलंबून नाही, आणि वीज शुल्क (<b>${d}</b>) घरात वापरलेल्या सौर विजेवरही लागते.`],
    extraQ: ['What happens to the extra units I send to the grid?', 'जो अतिरिक्त यूनिट मैं ग्रिड को भेजता हूँ, उनका क्या होता है?', 'मी ग्रिडला पाठवलेल्या अतिरिक्त युनिटचे काय होते?'],
    extra: ['Each unit you send first cancels one you took in the same cycle. If you sent more than you took, JVVNL pays for the rest in money on that bill (line 20). The units themselves are not carried to the next month.',
      'भेजी गई हर यूनिट पहले उसी चक्र में ली गई एक यूनिट को काटती है। अगर ली गई से ज़्यादा भेजीं, तो बाकी का पैसा JVVNL उसी बिल में देता है (लाइन 20)। यूनिट अगले महीने नहीं जातीं।',
      'पाठवलेले प्रत्येक युनिट आधी त्याच चक्रात घेतलेले एक युनिट वजा करते. घेतलेल्यापेक्षा जास्त पाठवली असल्यास उरलेल्याचे पैसे JVVNL त्याच देयकात देते (ओळ 20). युनिट पुढच्या महिन्यात जात नाहीत.'],
    steps: ['The rate climbs in steps: the first 50 units a month are cheapest, the next 100 cost more, units after 150 more again, and those past 500 the most. If you get the free-electricity scheme, crossing 200 net units in a month also ends the waiver of the fixed charge, fuel surcharge, duty and cess, so the bill jumps there.',
      'रेट सीढ़ियों में बढ़ता है: महीने की पहली 50 यूनिट सबसे सस्ती, अगली 100 उससे महँगी, 150 के बाद की और महँगी, और 500 के ऊपर सबसे महँगी। अगर निशुल्क बिजली योजना मिलती है, तो महीने में 200 नेट यूनिट पार होते ही स्थायी शुल्क, फ्यूल सरचार्ज, विद्युत शुल्क और उपकर की माफ़ी भी ख़त्म हो जाती है, इसलिए वहाँ बिल अचानक बढ़ता है।',
      'दर टप्प्यांनी वाढतो: महिन्याची पहिली 50 युनिट सर्वात स्वस्त, पुढची 100 महाग, 150 नंतरची आणखी महाग, आणि 500 च्या पुढची सर्वात महाग. मोफत वीज योजना मिळत असल्यास महिन्याला 200 निव्वळ युनिट ओलांडताच स्थिर आकार, इंधन अधिभार, वीज शुल्क आणि उपकराची माफीही संपते, म्हणून तिथे देयक अचानक वाढते.']
  };
}

/* [term, as printed on the bill, meaning] */
const RJ_GLOSSARY = {
  en: [
    ['Energy charge', 'Energy Charges', 'The cost of your net units: what you took from the grid minus what you sent. The rate rises in steps. When a bill covers more or less than a month, JVVNL prices the monthly average and multiplies it by the billing period.'],
    ['Fixed charge', 'Fixed Charges', 'A monthly charge for having the connection. It does not depend on this month’s units. The bill does not show how it was set, so we use the printed figure.'],
    ['Fuel surcharge', 'Fuel Surcharge', 'Passes on JVVNL’s fuel and power purchase costs. Newer bills combine it with a regulatory surcharge. It differs from bill to bill and can appear even with no net units, so we use the printed figure.'],
    ['Electricity duty', 'Electricity Duty', 'A state levy of ₹0.40 on every unit used in your home, including solar used directly. The unit count is printed as “Total Consumption for ED Calculation”.'],
    ['Urban cess', 'Urban Cess (UC)', '₹0.15 on every unit taken from the grid, before your export is set off. It is not charged on rural connections.'],
    ['Previous balance', 'Outstanding Amount of Previous Bill', 'The balance from earlier bills. A minus figure is credit in your favour.'],
    ['Solar power bought', 'Amount of Solar Power Purchased', 'What JVVNL pays for units you sent beyond what you took. It reduces this bill.'],
    ['Free-electricity scheme', 'Mukhya Mantri Nishulk Bijli Yojana', 'The state’s scheme. The benefit depends on your net units for the month: up to 100, up to 200, or above 200.'],
    ['Late payment charge', 'LPS/DPS', 'Added if you pay after the due date.']
  ],
  hi: [
    ['ऊर्जा शुल्क', 'Energy Charges', 'आपकी नेट यूनिट की क़ीमत: ग्रिड से ली गई में से भेजी गई घटाकर। रेट सीढ़ियों में बढ़ता है। बिल एक महीने से कम या ज़्यादा का हो तो JVVNL मासिक औसत पर क़ीमत लगाकर उसे बिलिंग अवधि से गुणा करता है।'],
    ['स्थायी शुल्क', 'Fixed Charges', 'कनेक्शन का मासिक शुल्क। यह इस महीने की यूनिट पर निर्भर नहीं है। यह कैसे तय हुआ, बिल नहीं बताता, इसलिए हम छपी रकम लेते हैं।'],
    ['फ्यूल सरचार्ज', 'Fuel Surcharge', 'JVVNL की ईंधन और बिजली ख़रीद की लागत। नए बिलों में इसमें रेगुलेटरी सरचार्ज भी जुड़ा है। यह हर बिल में अलग होता है और नेट यूनिट शून्य होने पर भी आ सकता है, इसलिए हम छपी रकम लेते हैं।'],
    ['विद्युत शुल्क', 'Electricity Duty', 'घर में खपी हर यूनिट पर ₹0.40 का राज्य शुल्क, सीधे इस्तेमाल हुई सोलर समेत। यूनिट की गिनती बिल पर “Total Consumption for ED Calculation” में छपी है।'],
    ['नगरीय उपकर', 'Urban Cess (UC)', 'ग्रिड से ली गई हर यूनिट पर ₹0.15, एक्सपोर्ट घटाने से पहले। ग्रामीण कनेक्शन पर नहीं लगता।'],
    ['पिछला बकाया', 'Outstanding Amount of Previous Bill', 'पिछले बिलों का हिसाब। माइनस का मतलब आपके पक्ष में जमा है।'],
    ['ख़रीदी गई सोलर बिजली', 'Amount of Solar Power Purchased', 'ली गई से ज़्यादा भेजी यूनिट के लिए JVVNL जो पैसा देता है। इससे यह बिल घटता है।'],
    ['निशुल्क बिजली योजना', 'Mukhya Mantri Nishulk Bijli Yojana', 'राज्य की योजना। लाभ महीने की नेट यूनिट पर निर्भर है: 100 तक, 200 तक, या 200 से ऊपर।'],
    ['विलंब शुल्क', 'LPS/DPS', 'देय तारीख़ के बाद भरने पर जुड़ता है।']
  ],
  mr: [
    ['वीज आकार', 'Energy Charges', 'तुमच्या निव्वळ युनिटची किंमत: ग्रिडमधून घेतलेल्यातून पाठवलेली वजा करून. दर टप्प्यांनी वाढतो. देयक एका महिन्यापेक्षा कमी-जास्त काळाचे असल्यास JVVNL मासिक सरासरीवर किंमत काढून ती देयक कालावधीने गुणते.'],
    ['स्थिर आकार', 'Fixed Charges', 'जोडणीचा मासिक आकार. तो या महिन्याच्या युनिटवर अवलंबून नाही. तो कसा ठरला हे देयक सांगत नाही, म्हणून आम्ही छापलेली रक्कम घेतो.'],
    ['इंधन अधिभार', 'Fuel Surcharge', 'JVVNL चा इंधन व वीज खरेदीचा खर्च. नव्या देयकांत यात नियामक अधिभारही आहे. तो प्रत्येक देयकात वेगळा असतो आणि निव्वळ युनिट शून्य असतानाही येऊ शकतो, म्हणून आम्ही छापलेली रक्कम घेतो.'],
    ['वीज शुल्क', 'Electricity Duty', 'घरात वापरलेल्या प्रत्येक युनिटवर ₹0.40 राज्य शुल्क, थेट वापरलेल्या सौर विजेसह. युनिटची संख्या “Total Consumption for ED Calculation” मध्ये छापली आहे.'],
    ['नागरी उपकर', 'Urban Cess (UC)', 'ग्रिडमधून घेतलेल्या प्रत्येक युनिटवर ₹0.15, एक्सपोर्ट वजा करण्यापूर्वी. ग्रामीण जोडणीवर लागत नाही.'],
    ['मागील शिल्लक', 'Outstanding Amount of Previous Bill', 'मागील देयकांची शिल्लक. वजा आकडा म्हणजे तुमच्या बाजूची जमा.'],
    ['विकत घेतलेली सौर वीज', 'Amount of Solar Power Purchased', 'घेतलेल्यापेक्षा जास्त पाठवलेल्या युनिटसाठी JVVNL देते ते पैसे. यामुळे हे देयक कमी होते.'],
    ['मोफत वीज योजना', 'Mukhya Mantri Nishulk Bijli Yojana', 'राज्याची योजना. लाभ महिन्याच्या निव्वळ युनिटवर ठरतो: 100 पर्यंत, 200 पर्यंत, किंवा 200 च्या वर.'],
    ['विलंब आकार', 'LPS/DPS', 'देय तारखेनंतर भरल्यास लागतो.']
  ]
};

module.exports = { rjChargeRows, rjInCredit, rjCycle, rjStanding, rjQuestions, RJ_GLOSSARY };
