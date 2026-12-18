const { state } = require('./state.js');
const { $, inr, inr2, T, P } = require('./dom.js');
const { analyse } = require('../engine/analyse.js');
const { marginalRate, YIELD_MAX, yieldOf, facOf, fixedOf } = require('../engine/tariff.js');
const { engineOf } = require('../engine/engines.js');
const { rjChargeRows, rjQuestions, RJ_GLOSSARY } = require('../copy/rj.js');
const { upChargeRows, upQuestions, upGlossary } = require('../copy/up.js');
/* Who actually issued this bill. MSEDCL is the fallback only because
   bills parsed before the MP work carry no discomName. */
const DNAME=a=>(a&&a.bill&&a.bill.discomName)||'MSEDCL';
/* A negative payable means the DISCOM owes the customer; "₹-5,512" as a
   headline reads as a misprint. */
const payText=v=>v<0?inr(-v)+' '+P('credit','जमा','जमा'):inr(v);
const { mLabel, niceDate, monthYear } = require('../util.js');
const { L } = require('../copy/index.js');
const { writeup } = require('../engine/writeup.js');
const { remarkContext } = require('../engine/remark.js');

/* ============================================================
   RENDER
   ============================================================ */
function render(){
  const a=analyse(state.CUR), b=state.CUR, l=L[state.LANG];
  $('eyebrow').textContent=l.eyebrow;
  ['dx','chg','lad','rec','hist','qa'].forEach(k=>$('h-'+k).textContent=l[k]);
  $('amount').textContent=payText(b.payable);
  /* b.month stays the English short form on the bill object (the fixtures
     assert on it); only the display is localised. */
  const mon=monthYear(b.month,state.LANG), days=P('days','दिन','दिवस');
  $('meta').innerHTML=`${mon} · <b>${b.days}</b> ${days} · ${b.city} · <b>${b.kw.toFixed(2)}</b> kW`;

  $('billcard').innerHTML=`<div style="font-size:13.5px;font-weight:600">${b.name}</div>
    <div style="font-size:11.5px;color:var(--ink-3);margin-top:2px">${b.city} · ${b.kw.toFixed(2)} kW · ${mon}</div>
    <div class="num" style="font-size:22px;font-weight:600;margin:10px 0 12px">${payText(b.payable)}</div>
    <button class="wide" onclick="backToUpload()">${l.another}</button>`;

  /* Read top to bottom as a running calculation: generation, minus what
     went to the grid, leaves what the home used directly; plus what was
     drawn from the grid gives total home usage. "Billed for" is a
     separate, final figure — net-metering billing, not physical usage. */
  /* the parenthetical is the standard meter/billing term (matches the
     IMP/EXP/GEN columns in the 12-month history table below), shown
     alongside the plain-English label so the two vocabularies map
     directly onto each other for anyone used to either. */
  const rows = a.genPlausible
    ? [['☀️','', l.made, 'Generation', a.gen.current],
       ['↗️','−', l.sent, 'Export', b.exp],
       /* "Self Consumption from Solar", not bare "Self Consumption":
          customers read a 100-unit generation figure and expect all 100
          to show as exported, so the row has to say where these units
          came from, not just where they went. */
       ['🏠','=', l.selfUse, 'Self Consumption from Solar', a.selfUse],
       ['↘️','+', l.took, 'Import', b.imp],
       ['🏠','=', l.used, '', a.consumption]]
    : [['↗️','', l.sent, 'Export', b.exp],
       ['↘️','', l.took, 'Import', b.imp]];
  $('ledger').innerHTML=rows.map(r=>`<div class="lrow${r[4]===null?' na':''}">
      <span class="ico">${r[0]}</span><span class="lbl">${r[1]?'<span class=\"op\">'+r[1]+'</span> ':''}${r[2]}${r[3]?' <span class=\"tech\">('+r[3]+')</span>':''}</span>
      <span class="val">${r[4]===null?l.na:r[4].toLocaleString('en-IN')+'<span class="un">'+l.units+'</span>'}</span></div>`).join('')
    + `<div class="lrow hl"><span class="ico">🧾</span><span class="lbl">${l.billed}</span>
       <span class="val">${a.totalUnits.toLocaleString('en-IN')}<span class="un">${l.units}</span></span></div>` + gloss(a);

  $('dx').innerHTML=a.dx.map((d,i)=>`<div class="dx ${d.sev}${i?' sm':''}">
    ${i===0?'<div class="tag">'+P('Main reason','मुख्य कारण','मुख्य कारण')+'</div>':''}
    <h3>${T(d,'t')}</h3><p>${T(d)}</p></div>`).join('');

  renderChange(a); renderLadder(a); renderRecon(a); renderPay(a); renderProv(a); renderWriteup(a);
  renderGlossary(a); renderPayHistory(a); renderRemarks(a); renderHist(a); renderQA(a); renderActs(a);
  renderFeedback();
  if(state.VIEW==='agent') renderRail(a);
}

function gloss(a){
  const b=a.bill;
  if(!a.genPlausible) return `<p class="gloss">${P(
    "We can't work out what your home actually used, because this bill doesn't carry usable generation data. We can only show what moved to and from the grid.",
    'इस बिल से आपके घर की असली खपत नहीं निकाली जा सकती, क्योंकि जनरेशन का भरोसेमंद आँकड़ा नहीं है। हम सिर्फ़ ग्रिड की आवाजाही दिखा सकते हैं।',
    'या देयकावरून तुमच्या घराचा प्रत्यक्ष वापर काढता येत नाही, कारण त्यावर वापरण्यायोग्य जनरेशनचा आकडा नाही. आम्ही फक्त ग्रिडकडे गेलेली आणि ग्रिडमधून आलेली वीज दाखवू शकतो.')}</p>`;
  /* Rebuild the counterfactual with the bill's OWN tariff. Running
     MSEDCL's reconstruct() on an MP bill quoted a rupee figure built
     from a wheeling charge and a 16% duty that MP does not levy. */
  const ws=engineOf(b).withoutSolar(b,a.consumption);
  if(!ws) return '';
  const would=ws.total;
  const q=ws.atLeast?['at least','कम से कम','किमान']:['about','लगभग','सुमारे'];
  const u=a.totalUnits.toLocaleString('en-IN');
  const d=DNAME(a);
  return `<p class="gloss">${P(
    `Without solar this same month would have cost ${q[0]} <b>${inr(would)}</b>. The <b>${u}</b> units you were billed for is a separate figure from the usage above — ${d} nets what you sent to the grid directly against what you took from it.`,
    `सोलर के बिना यही महीना ${q[1]} <b>${inr(would)}</b> का पड़ता। आपको जिन <b>${u}</b> यूनिट का बिल मिला, वह ऊपर की गणना से अलग संख्या है — ${d} आपकी भेजी यूनिट सीधे आपकी ली यूनिट में से घटा देती है।`,
    `सौर ऊर्जेशिवाय हाच महिना ${q[2]} <b>${inr(would)}</b> चा पडला असता. ज्या <b>${u}</b> युनिटचे तुम्हाला देयक लागले तो वरील वापरापेक्षा वेगळा आकडा आहे — ${d} तुम्ही ग्रिडला पाठवलेली युनिट थेट तुम्ही घेतलेल्या युनिटमधून वजा करते.`)}</p>`;
}

/* "01/11 - 30/11" from two DD-MM-YYYY strings; the year is added only
   when the period crosses one, to keep a table header short.

   Deliberately numeric rather than "1-30 Nov": it needs no month names
   in three languages, and it matches how both DISCOMs print dates on
   the bill itself, so an agent can check it against the page.

   This exists because the month label cannot be trusted on its own.
   MSEDCL names the month the bill was ISSUED, and on 26 of 28 real
   bills only about a fifth of the period falls in it -- on five, none
   of it does. Rather than relabel a live product, the real dates are
   shown beside the label and the reader can see for themselves. */
function periodLabel(from,to){
  if(!from||!to) return '';
  const f=from.split('-'), t=to.split('-');
  if(f.length!==3||t.length!==3) return '';
  return f[2]===t[2] ? f[0]+'/'+f[1]+' – '+t[0]+'/'+t[1]
                     : f[0]+'/'+f[1]+'/'+f[2].slice(2)+' – '+t[0]+'/'+t[1]+'/'+t[2].slice(2);
}

function renderChange(a){
  const b=a.bill,p=a.prev&&{...a.prev,...engineOf(b).prevRow(a.prev,b)};
  /* a month with nothing printed is nothing to compare against */
  if(!p||[p.g,p.i,p.e,p.billed].every(v=>v==null)){$('sec-chg').style.display='none';return} $('sec-chg').style.display='';
  /* A percentage off a near-empty month is noise dressed as a finding:
     one real bill showed "+41100%" against a previous month that had
     recorded 1 unit of generation. Both figures are still shown side by
     side, so nothing is hidden — only the meaningless ratio is. */
  const PCT_MIN_BASE=10;
  /* a UP catch-up bill covers many months; a ratio against one month is
     not a change (a 202-day bill showed +957%) */
  const span=b.engine==='up'&&b.days>45;
  const pc=(c,q)=>{
    if(span||q==null||c==null||q<PCT_MIN_BASE) return['—','flat'];
    const d=Math.round((c/q-1)*100);
    return[(d>0?'+':'')+d+'%',d>4?'up':d<-4?'down':'flat'];
  };
  const R=[[P('Solar generation','सोलर जनरेशन','सौर जनरेशन'), a.genPlausible?a.gen.current:null, a.genPlausible?p.g:null],
           [P('Taken from grid','ग्रिड से लीं','ग्रिडमधून घेतली'), b.imp, p.i],
           [P('Sent to grid','ग्रिड को भेजीं','ग्रिडला पाठवली'), b.exp, p.e],
           [P('Units billed','बिल की यूनिट','देयकाची युनिट'), a.totalUnits, p.billed]];
  const cRec=a.recon.total, pRec=p.charge;
  /* the period each column covers, where the bill gives us the dates.
     MSEDCL's past months come from a units grid with no reading dates,
     so the previous column simply carries none rather than an invented
     one. */
  const t_=b.terms||{};
  const curSpan=periodLabel(t_.periodFrom,t_.periodTo);
  const prevSpan=periodLabel(p.from,p.to);
  const sub=x=>x?`<span class="span">${x}</span>`:'';
  $('chg').innerHTML=`<table class="chg"><thead><tr><th>${P('Item','मद','तपशील')}</th><th>${mLabel(p.m,state.LANG)}${sub(prevSpan)}</th><th>${monthYear(b.month,state.LANG).split(' ')[0]}${sub(curSpan)}</th><th>${P('Change','बदलाव','बदल')}</th></tr></thead><tbody>`
   + R.map(r=>{const[t,c]=pc(r[1],r[2]);return `<tr><td>${r[0]}</td><td>${r[2]==null?'—':r[2].toLocaleString('en-IN')}</td><td>${r[1]==null?'—':r[1].toLocaleString('en-IN')}</td><td class="${c}">${t}</td></tr>`}).join('')
   + (pRec?`<tr class="strong"><td>${P('Energy bill','बिजली का चार्ज','वीज आकार')}</td><td>${inr(pRec)}</td><td>${inr(cRec)}</td><td class="${pc(cRec,pRec)[1]}">${pc(cRec,pRec)[0]}</td></tr>`:'')
   + `</tbody></table>`;
}

function renderLadder(a){
  const b=a.bill, E=engineOf(b), isMP=E.key==='mp', u=a.totalUnits;
  /* "One more unit costs you Rs X" is the most actionable thing on the
     page and the easiest to get wrong, so the whole section is withheld
     rather than shown on a rate we cannot defend. */
  /* Two gates for MP. The flag is the state-wide kill switch; the
     closure is the per-bill one. A bill whose printed energy charge we
     could not reproduce is a bill whose schedule we do not know, and
     quoting a per-unit figure off it would be a guess dressed as
     arithmetic. 13 of 33 sampled MP bills fail this and show no ladder. */
  if(!E.ladderAllowed(b)){ $('sec-lad').style.display='none'; return; }
  /* MP does not scale slab widths by the bill period and its boundaries
     are 50/150/300, not MSEDCL's 100/300/500. Drawing MSEDCL's rungs on
     an MP bill would label them with boundaries that bill does not have. */
  const bp=E.bandScale(b);
  const bands=E.bands(b);
  const rate=E.rate;
  const rates=bands.map(([lo])=>rate(lo*bp+1,b));
  /* A bill that cannot supply the inputs gets no ladder at all, rather
     than a row of blanks or a NaN. */
  if(rates.some(r=>r==null||!isFinite(r))){ $('sec-lad').style.display='none'; return; }
  $('sec-lad').style.display='';
  const max=Math.max(...rates), last=bands.length-1;
  $('ladder').innerHTML=bands.map(([lo,hi],i)=>{
    /* a band covers the units *after* the previous boundary, so the label
       starts one past it — otherwise the boundary unit reads as belonging
       to both rows (the bill itself prints them the same way: 0-100,
       101-300, 301-500). */
    const open=i===last;
    const st=Math.round(lo*bp), e=open?Infinity:Math.round(hi*bp);
    const here=u>st&&(open||u<=e);
    const from=i===0?0:st+1;
    return `<div class="rung${here?' here':''}"><span class="rg">${open?from+'+':from+'–'+e}</span>
      <span class="bar" style="width:${Math.round(rates[i]/max*54)}%"></span>
      <span class="rt">₹${rates[i].toFixed(2)}</span>
      ${here?`<span class="you">${P('You are here','आप यहाँ','तुम्ही इथे')}</span>`:''}</div>`}).join('')
   + `<p class="hint">${E.key==='rj'?P(
      `What one more net unit costs: the slab rate, plus ₹0.40 electricity duty${b.charges.urbanCess>0?' and ₹0.15 urban cess':''}. The fuel surcharge is left out because it does not simply follow this month's units.`,
      `एक और नेट यूनिट की क़ीमत: स्लैब दर, साथ में ₹0.40 विद्युत शुल्क${b.charges.urbanCess>0?' और ₹0.15 नगरीय उपकर':''}। फ्यूल सरचार्ज शामिल नहीं है, क्योंकि वह सीधे इस महीने की यूनिट से तय नहीं होता।`,
      `आणखी एका निव्वळ युनिटची किंमत: टप्पा-दर, त्यावर ₹0.40 वीज शुल्क${b.charges.urbanCess>0?' आणि ₹0.15 नागरी उपकर':''}. इंधन अधिभार यात नाही, कारण तो थेट या महिन्याच्या युनिटवरून ठरत नाही.`)
     :E.key==='up'?P(
      `What one more net unit costs: the slab rate, plus this bill's fuel adjustment and 5% duty. The demand charge is left out because it follows your highest load, not your units.`,
      `एक और नेट यूनिट की क़ीमत: स्लैब दर, साथ में इस बिल का ईंधन समायोजन और 5% कर। डिमांड शुल्क शामिल नहीं है, क्योंकि वह यूनिट पर नहीं, सबसे ऊँचे लोड पर चलता है।`,
      `आणखी एका निव्वळ युनिटची किंमत: टप्पा-दर, त्यावर या देयकातील इंधन समायोजन आणि 5% वीज शुल्क. मागणी आकार यात नाही, कारण तो युनिटवर नाही तर कमाल भारावर चालतो.`)
     :isMP?P(
      `All-in cost of one more unit taken from the grid — the slab rate, plus the fuel surcharge and duty at the shares your own bill shows, plus <b>₹2.00</b> of fixed charge. That last part surprises people: your fixed charge is not fixed. It rises ₹30 for every 15 units you import, so importing less lowers it too.`,
      `ग्रिड से ली गई एक और यूनिट की कुल लागत — स्लैब दर, साथ में आपके अपने बिल में दिख रहे अनुपात से फ्यूल सरचार्ज और ड्यूटी, और <b>₹2.00</b> फिक्स्ड चार्ज। आख़िरी बात चौंकाती है: आपका फिक्स्ड चार्ज फिक्स नहीं है। हर 15 यूनिट इम्पोर्ट पर यह ₹30 बढ़ता है, इसलिए इम्पोर्ट घटाने से यह भी घटता है।`,
      `ग्रिडमधून घेतलेल्या आणखी एका युनिटची एकूण किंमत — टप्पा-दर, तुमच्याच देयकात दिसणाऱ्या प्रमाणात इंधन अधिभार व वीज शुल्क, आणि <b>₹2.00</b> स्थिर आकार. शेवटचा भाग अनेकांना नवा असतो: तुमचा स्थिर आकार स्थिर नाही. दर 15 युनिट आयातीमागे तो ₹30 ने वाढतो, त्यामुळे आयात कमी केली की तोही कमी होतो.`)
     :P(
      `All-in cost of one more unit — energy, wheeling, fuel adjustment and 16% duty. Slab boundaries scale with the bill period (${bp.toFixed(2)}).`,
      `प्रति यूनिट कुल लागत — एनर्जी, व्हीलिंग, फ्यूल एडजस्टमेंट और 16% ड्यूटी मिलाकर। स्लैब की सीमाएँ बिल अवधि (${bp.toFixed(2)}) के हिसाब से बदलती हैं।`,
      `आणखी एका युनिटची एकूण किंमत — वीज, वहन, इंधन समायोजन आणि १६% वीज शुल्क मिळून. टप्प्यांच्या मर्यादा देयक कालावधीनुसार (${bp.toFixed(2)}) बदलतात.`)}</p>`;
}

/* The shared ledger body: both tariff engines produce a list of
   {label, localLabel, note, amount} rows and the same total/printed/
   difference footer, so only the rows themselves differ by state. */
function renderLedger(a,lines){
  const b=a.bill,R=a.recon;
  const has=!!b.charges, ok=has&&Math.abs(a.delta)<=1;
  $('recon').innerHTML=`<div class="rh"><span>${P('We rebuilt your bill','हमने आपका बिल दोबारा बनाया','आम्ही तुमचे देयक पुन्हा तयार केले')}</span><span>${monthYear(b.month,state.LANG)}</span></div>`
   + lines.map(L_=>`<div class="rrow"><span class="k">${state.LANG==='en'?L_[0]:L_[1]}<em>${L_[2]}</em></span><span>${inr2(L_[3])}</span></div>`).join('')
   + `<div class="rrow tot"><span class="k">${P('Our calculation','हमारी गणना','आमची गणना')}</span><span>${inr2(R.total)}</span></div>`
   + (has?`<div class="rrow printed"><span class="k">${P('Printed on your bill','बिल पर छपा','देयकावर छापलेले')}${b.engine==='rj'?'<em>'+P('line 18 − 20 − 21','लाइन 18 − 20 − 21','ओळ 18 − 20 − 21')+'</em>':''}</span><span>${inr2(b.charges.current)}</span></div>`:'')
   + (has?`<div class="delta ${ok?'ok':'bad'}" id="delta"><span class="lab">${P('Difference','अंतर','फरक')}</span><span>${inr2(Math.abs(a.delta))}</span></div>`
        :`<div class="delta bad" id="delta"><span class="lab">${P('Charge page missing','चार्ज पेज नहीं मिला','आकारांचे पान मिळाले नाही')}</span><span>${P('units verified','यूनिट सत्यापित','युनिट पडताळली')}</span></div>`)
  /* A gap this small is MSEDCL rounding the payable to the nearest ₹10,
     not money carried over — label it for what it is rather than calling
     ₹3 an unpaid due (the diagnosis engine draws the same line). */
   + (has&&Math.abs(b.charges.arrears)>1?
       (b.engine!=='rj' && b.engine!=='up' && Math.abs(b.charges.arrears)<=5
         ? `<div class="rrow" style="margin-top:11px;border-top:1px solid #2C3B57;padding-top:9px"><span class="k">${P('Rounding','पूर्णांकन','पूर्णांक')}<em>${P('to the nearest ₹10','निकटतम ₹10','जवळच्या ₹१० वर')}</em></span><span>${inr2(b.charges.arrears)}</span></div>`
         : `<div class="rrow" style="margin-top:11px;border-top:1px solid #2C3B57;padding-top:9px"><span class="k">${P('Previous dues','पुराना बकाया','मागील थकबाकी')}<em>${b.charges.arrears>0?P('carried over','बकाया','पुढे आलेली'):P('credit','जमा','जमा')}</em></span><span>${inr2(b.charges.arrears)}</span></div>`)
        + `<div class="rrow tot"><span class="k">${P('Total payable','कुल देय','एकूण देय')}</span><span>${b.payable<0?payText(b.payable):inr2(b.payable)}</span></div>`
     : '');
  const rows=[...document.querySelectorAll('#recon .rrow')];
  rows.forEach((r,i)=>setTimeout(()=>r.classList.add('on'),90+i*95));
  setTimeout(()=>$('delta')?.classList.add('on'),140+rows.length*95);
}

function renderRecon(a){
  const b=a.bill,R=a.recon,u=a.totalUnits,bp=b.bp;
  /* The second label is MSEDCL's own Marathi term, which the bill prints —
     so Hindi and Marathi readers both see the words on their own copy. */
  /* MP's bill is built from different components entirely — there is no
     wheeling charge, the duty is not a flat 16%, and there are fuel
     surcharge, CCB and rebate lines MSEDCL has no equivalent of. The
     second label here is Hindi rather than Marathi, because that is the
     language MP bills and MP customers actually use. Rows are omitted
     when zero so the visible lines always add up to the stated total. */
  if(b.engine==='rj' || b.engine==='up'){
    const k=state.LANG==='mr'?2:state.LANG==='hi'?1:0;
    renderLedger(a,(b.engine==='up'?upChargeRows:rjChargeRows)(a).map(r=>[r[0],r[k||1],r[4+k],r[3]]));
    return;
  }
  if(b.engine==='mp'){
    const c=b.charges||{};
    const mpLines=[
      /* Not "by sanctioned load" — MP derives it from import. */
      ['Fixed charge','स्थिर शुल्क',P('₹30 per 15 units imported','हर 15 यूनिट इम्पोर्ट पर ₹30'),R.fixed],
      ['Energy charge','ऊर्जा शुल्क',P(`${u} units · slabs 50/150/300`,`${u} यूनिट · स्लैब 50/150/300`),R.energy],
      ['Fuel & power purchase surcharge','ईंधन एवं पावर परचेज़ अधिभार',P('FPPAS','FPPAS'),R.fppas],
      ['Electricity duty','विद्युत शुल्क',P('on units supplied','आपूर्ति यूनिट पर'),R.duty]
    ];
    if(R.ccb) mpLines.push(['CCB adjustment','CCB समायोजन',P('as printed','जैसा छपा है'),R.ccb]);
    if(R.rebates) mpLines.push(['Rebates & charges','छूट एवं शुल्क',
      P('rebates, incentives, instalments','छूट, प्रोत्साहन, किस्तें'),R.rebates]);
    if(R.subsidy) mpLines.push(['Government subsidy','सरकारी सब्सिडी',P('M.P. Govt.','म.प्र. सरकार'),R.subsidy]);
    renderLedger(a,mpLines);
    return;
  }
  const lines=[['Fixed charge','स्थिर आकार',P('flat','एकमुश्त','ठरलेला'),R.fixed],
    ['Energy charge','वीज आकार',P(`${u} units, slabs × ${bp.toFixed(2)}`,`${u} यूनिट, स्लैब × ${bp.toFixed(2)}`,`${u} युनिट, टप्पे × ${bp.toFixed(2)}`),R.energy],
    ['Wheeling charge','वहन आकार',`${u} × ₹1.60`,R.wheeling],
    ['Fuel adjustment','इंधन समायोजन आकार',P('slab-based','स्लैब के हिसाब से','टप्प्यांनुसार'),R.fuel],
    ['Electricity duty','वीज शुल्क','16%',R.duty]];
  /* MSEDCL prints an "इतर आकार" row between the duty line and this cycle's
     total — a one-time fee, a debit adjustment, a rounding correction. It is
     inside R.total, so without a row of its own the five rows above would
     visibly fail to add up to our own stated figure. Shown only when the
     bill actually carries one, and named for the row it came from rather
     than for a composition the bill never states. */
  if(R.other>0) lines.push(['Other charges','इतर आकार',
    P('one-time or adjustment','एकमुश्त या समायोजन','एकवेळ किंवा समायोजन'),R.other]);
  renderLedger(a,lines);
}

/* Payment terms, shown only where the bill itself prints them — the due
   date and the two figures either side of it. Every number here is read
   off the bill rather than derived, which is why the section hides
   entirely rather than estimating when a bill doesn't carry them. */
function renderPay(a){
  const b=a.bill, t=b.terms, l=L[state.LANG];
  if(!t||!t.dueDate||b.payable<0){ $('sec-pay').style.display='none'; return } $('sec-pay').style.display='';
  $('h-pay').textContent=l.pay;
  const d=s=>s?s.replace(/-/g,'/'):'';
  const row=(cls,lab,amt,foot)=>`<div class="prow2 ${cls}">
    <span class="pl">${lab}</span><span class="pa">${inr(amt)}</span>
    <span class="pf">${foot||''}</span></div>`;
  let h='';
  if(t.promptAmount!=null)
    h+=row('early',`${l.payEarly} <b>${d(t.promptDate)}</b>`,t.promptAmount,`${l.paySave} ${inr2(t.rebate)}`);
  /* Kanpur's rebate runs to the due date, so the full amount is what is
     owed after it, not by it. */
  if(t.promptAmount!=null&&t.promptDate===t.dueDate)
    h+=row('due',`${l.payLate} <b>${d(t.dueDate)}</b>`,b.payable,'');
  else h+=row('due',`${l.payDue} — ${l.payBy} <b>${d(t.dueDate)}</b>`,b.payable,'');
  if(t.afterDue!=null)
    h+=row('late',`${l.payLate} <b>${d(t.dueDate)}</b>`,t.afterDue,`+${inr2(t.lateFee)} ${l.payExtra}`);
  $('pay').innerHTML=h+`<p class="hint">${l.payNote(DNAME(a))}</p>`;
}

/* Plain definitions of every charge line, placed straight after the
   breakdown that uses them. Each carries the Marathi term MSEDCL prints,
   so a customer can match the explanation to the words on their own
   copy rather than to our translation of them. */
function renderGlossary(a){
  const l=L[state.LANG];
  $('h-gloss').textContent=l.gloss;
  /* MP bills carry none of MSEDCL's charges and print their labels in
     English rather than Marathi, so the two states get different
     glossaries. Showing a customer an explanation of a wheeling charge
     their bill does not have is worse than showing nothing. */
  const key=engineOf(a.bill).key;
  const sub=key==='msedcl'?l.glossSub:l.glossSubMP, entries=key==='up'?upGlossary(a,state.LANG):key==='rj'?RJ_GLOSSARY[state.LANG]:key==='mp'?l.glossaryMP:l.glossary;
  $('gloss').innerHTML=`<p class="gl-sub">${sub}</p>`
    + entries.map(([term,native,def])=>`<div class="glrow">
        <div class="glt">${term}${state.LANG==='en'&&native!==term?` <span class="gln">${native}</span>`:''}</div>
        <div class="gld">${def}</div></div>`).join('');
}

/* The bill's own payment rows. Shown on every bill, not only when a
   lapse is the headline — an agent looking at a high bill wants to see
   when money last came in regardless of whether the rule fired. */
function renderPayHistory(a){
  const p=a.pay, l=L[state.LANG];
  if(!p||!p.available){ $('sec-ph').style.display='none'; return } $('sec-ph').style.display='';
  $('h-ph').textContent=l.ph;
  const stale=p.monthsSince!=null && p.monthsSince>=3;
  const rows=p.rows.map((r,i)=>`<div class="phrow${i===0?' last':''}">
      <span class="phd">${niceDate(r.date,state.LANG)}</span><span class="pha">${inr(r.amount)}</span></div>`).join('');
  $('ph').innerHTML=`<p class="ph-sub">${l.phSub}</p>`
    + `<div class="ph-head"><span>${l.phDate}</span><span>${l.phPaid}</span></div>` + rows
    + (p.monthsSince!=null
        ? `<p class="hint${stale?' warn':''}">${stale?l.phGap(p.monthsSince):l.phLast(p.monthsSince)}</p>` : '');
}

/* Separates what the bill states from what we derived from it, and from
   what neither can settle. Without this an agent reading the screen has
   no way to tell "your bill says 333 units" from "we worked out 333
   units" — and only one of those is safe to say to a customer. */
function renderProv(a){
  const p=a.prov, l=L[state.LANG];
  /* per-field English fallback, same rule as T() */
  const T_=x=>x[state.LANG] ?? x.en, F_=x=>(state.LANG==='mr'?x.fromMr:state.LANG==='hi'?x.fromHi:x.from) ?? x.from;
  $('h-prov').textContent=l.prov;
  const group=(cls,title,sub,rows)=>rows.length?`<div class="pgrp ${cls}">
      <p class="pgh">${title}<em>${sub}</em></p>${rows}</div>`:'';
  const kv=list=>list.map(x=>`<div class="pkv"><span class="pk">${T_(x)}${
      x.from?`<em>${F_(x)}</em>`:''}</span><span class="pv">${x.v}</span></div>`).join('');
  const notes=list=>list.map(x=>`<div class="pnote">${T_(x)}</div>`).join('');
  $('prov').innerHTML=
      group('bill',l.provBill,l.provBillS,kv(p.bill))
    + group('ours',l.provOurs,l.provOursS,kv(p.ours))
    + group('verify',l.provVerify(DNAME(a)),l.provVerifyS,notes(p.verify))
    + `<p class="pdis">${l.provDisclaim(DNAME(a))}</p>`;
}

/* The closure note, rendered as plain text an agent can copy straight
   into WhatsApp or email. Kept in a <pre> so what's on screen is exactly
   what gets sent — no markup to strip, nothing that reflows differently
   once pasted. */
function renderWriteup(a){
  const l=L[state.LANG];
  $('h-wu').textContent=l.wu; $('wu-sub').textContent=l.wuSub;
  $('wu-copy').textContent=l.wuCopy;
  $('wu-body').textContent=writeup(a,state.LANG);
}

/* The synchronous textarea copy is the primary path, not a fallback, for
   two reasons: navigator.clipboard needs a secure context, which a
   plain-http LAN host isn't — and in a tab that doesn't have focus the
   async API can sit unsettled indefinitely instead of rejecting, which
   would leave the button giving no feedback at all. This one either
   works or returns false immediately. */
function copyWriteup(){
  const l=L[state.LANG], btn=$('wu-copy'), text=$('wu-body').textContent;
  const done=()=>{ btn.textContent=l.wuCopied; btn.classList.add('ok');
    setTimeout(()=>{btn.textContent=l.wuCopy; btn.classList.remove('ok')},1800); };
  if(execCopy(text)){ done(); return; }
  if(navigator.clipboard && window.isSecureContext){
    navigator.clipboard.writeText(text).then(done,()=>selectWriteup());
  } else selectWriteup();
}
function execCopy(text){
  const ta=document.createElement('textarea');
  ta.value=text; ta.setAttribute('readonly','');
  ta.style.cssText='position:fixed;top:-1000px;opacity:0';
  document.body.appendChild(ta); ta.select();
  let ok=false;
  try{ ok=document.execCommand('copy'); }catch(e){ ok=false; }
  document.body.removeChild(ta);
  return ok;
}
/* Last resort: if nothing can write to the clipboard, select the note so
   the agent can copy it by hand rather than being left with a dead button. */
function selectWriteup(){
  const el=$('wu-body'), r=document.createRange();
  r.selectNodeContents(el);
  const s=window.getSelection(); s.removeAllRanges(); s.addRange(r);
}

/* ---- agent remarks ----------------------------------------------
   Set REMARKS_ENDPOINT to a URL and every remark is also POSTed there.
   Until one exists, remarks are kept in this browser and can be
   downloaded as a file — so a pilot can start collecting feedback
   before any backend does, and nothing is lost in the meantime.

   What gets stored is the remark plus this bill's FIGURES only. Name,
   consumer number and agreement number are deliberately never included:
   they are what would make this file a customer-data store rather than
   a bug report, and none of them help fix anything.
------------------------------------------------------------------- */
const REMARKS_ENDPOINT='https://script.google.com/macros/s/AKfycbwIuBT5WIoZLsOytVSxwERQ2Z1g_fU45vjEmmn2A4aTtL5LJaQpUyQi6gFCUew75m58yQ/exec';
const REMARKS_KEY='sbb.remarks.v1';

function loadRemarks(){
  try{ return JSON.parse(localStorage.getItem(REMARKS_KEY)||'[]'); }catch(e){ return []; }
}
function renderRemarks(a){
  const l=L[state.LANG], ta=$('rm-text');
  $('h-rm').textContent=l.rm; $('rm-sub').textContent=l.rmSub;
  ta.placeholder=l.rmPlace; ta.value='';
  $('rm-save').textContent=l.rmSave;
  $('rm-export').textContent=l.rmExport;
  paintRemarkCount();
}
function paintRemarkCount(){
  const l=L[state.LANG], n=loadRemarks().length;
  $('rm-count').textContent=n?(REMARKS_ENDPOINT?l.rmSent(n):l.rmCount(n)):'';
  $('rm-export').style.display=n?'':'none';
}
/* Everything the team collects goes through here — a typed remark and a
   helpfulness rating are the same kind of record and land in the same
   sheet. Written to this browser first, then sent: the send can’t be
   confirmed (see below), so the local copy is what makes "Download all"
   a real backstop rather than a convenience. */
function recordFeedback(entry){
  const all=loadRemarks(); all.push(entry);
  try{ localStorage.setItem(REMARKS_KEY,JSON.stringify(all)); }catch(e){ /* quota — the POST below may still carry it */ }
  if(REMARKS_ENDPOINT){
    /* text/plain, not application/json, on purpose: a JSON content-type
       makes the browser send a CORS preflight, and a Google Apps Script
       web app doesn't answer OPTIONS — every remark would fail to send
       while still looking fine on screen. text/plain is a "simple
       request", so it goes straight through; the script parses the body
       as JSON at the other end.

       no-cors because Apps Script sends no Access-Control-Allow-Origin,
       so the reply is unreadable either way. Saying so explicitly keeps
       a harmless CORS error out of the agent's console. It does mean a
       failed send can't be detected — which is why the remark is written
       to localStorage first, and why "Download all" still exists. */
    fetch(REMARKS_ENDPOINT,{method:'POST',mode:'no-cors',
      headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(entry)})
      .catch(()=>{ /* kept locally regardless; the download is the backstop */ });
  }
  paintRemarkCount();
}

function saveRemark(){
  const l=L[state.LANG], ta=$('rm-text'), btn=$('rm-save'), text=ta.value.trim();
  if(!text){ btn.textContent=l.rmEmpty; setTimeout(()=>btn.textContent=l.rmSave,1500); return; }
  recordFeedback({ at:new Date().toISOString(), verdict:'remark', remark:text,
                   bill:remarkContext(analyse(state.CUR)) });
  ta.value=''; btn.textContent=l.rmSaved; btn.classList.add('ok');
  setTimeout(()=>{btn.textContent=l.rmSave; btn.classList.remove('ok')},1600);
}

/* ---- did this help? ----------------------------------------------
   Asked of the agent, at the end of the agent view, once they have read
   the whole thing. Both answers are recorded, not only the bad ones: a
   reason tells you what went wrong on one bill, the ratio tells you how
   often anything goes wrong at all, and without the yes side the sheet
   only ever shows failures.

   "No" is the answer that has to carry a reason — a bare thumbs-down is
   the one piece of feedback nothing can be done with.
-------------------------------------------------------------------- */
function renderFeedback(){
  const l=L[state.LANG];
  $('h-fb').textContent=l.fb; $('fb-q').textContent=l.fbQ;
  $('fb-yes').textContent=l.fbYes; $('fb-no').textContent=l.fbNo;
  $('fb-label').textContent=l.fbWhy; $('fb-text').placeholder=l.fbPlace;
  $('fb-send').textContent=l.fbSend;
  /* a new bill is a new question — never carry the last bill's answer */
  $('fb-yes').ariaPressed='false'; $('fb-no').ariaPressed='false';
  $('fb-why').hidden=true; $('fb-done').hidden=true;
  $('fb-text').value=''; $('fb-note').textContent='';
  $('fb-send').classList.remove('ok');
}

function rateHelpful(){
  const l=L[state.LANG];
  $('fb-yes').ariaPressed='true'; $('fb-no').ariaPressed='false';
  $('fb-why').hidden=true; $('fb-note').textContent='';
  /* The marker stays English whatever language the agent is working in:
     it is a value in a spreadsheet column, read alongside headline
     reason and confidence, which are English too. */
  recordFeedback({ at:new Date().toISOString(), verdict:'helpful', remark:'Helpful',
                   bill:remarkContext(analyse(state.CUR)) });
  $('fb-done').textContent=l.fbThanks; $('fb-done').hidden=false;
}

function rateNotHelpful(){
  $('fb-no').ariaPressed='true'; $('fb-yes').ariaPressed='false';
  $('fb-done').hidden=true; $('fb-why').hidden=false;
  $('fb-text').focus();
}

function sendRating(){
  const l=L[state.LANG], ta=$('fb-text'), btn=$('fb-send'), text=ta.value.trim();
  /* Refused rather than disabled. A greyed-out button says nothing about
     why it will not work; this says what is missing. */
  if(!text){ $('fb-note').textContent=l.fbEmpty; ta.focus(); return; }
  $('fb-note').textContent='';
  recordFeedback({ at:new Date().toISOString(), verdict:'not_helpful', remark:text,
                   bill:remarkContext(analyse(state.CUR)) });
  btn.classList.add('ok'); btn.textContent=l.fbSent;
  $('fb-why').hidden=true;
  $('fb-done').textContent=l.fbThanks; $('fb-done').hidden=false;
}
function exportRemarks(){
  const blob=new Blob([JSON.stringify(loadRemarks(),null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url; a.download='solar-bill-bot-remarks.json';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function renderHist(a){
  const b=a.bill,H=[...b.hist].reverse(), onlyImp=b.engine==='up';
  if(onlyImp) $('h-hist').textContent=P(`Grid import, last ${H.length} bills`,`पिछले ${H.length} बिलों में ग्रिड से ली गई यूनिट`,`मागील ${H.length} देयकांतील ग्रिड इम्पोर्ट`);
  const vis=g=>yieldOf(g,b.kw,30)>0&&yieldOf(g,b.kw,30)<=YIELD_MAX?g:0;
  const max=Math.max(...H.flatMap(h=>[h.i,h.e,vis(h.g)]),1);
  $('hist').innerHTML=`<div class="hgrid">`+H.map(h=>{
    const zero=a.zeroMonths.includes(h.m), g=vis(h.g);
    return `<div class="hcol${zero?' zero':''}"><div class="hbars">
      <i style="height:${h.i/max*96}px;background:var(--c-import)"></i>
${onlyImp?'':`      <i style="height:${h.e/max*96}px;background:var(--c-export)"></i>
      <i style="height:${g/max*96}px;background:var(--c-gen)"></i>`}
    </div><div class="hm">${mLabel(h.m,state.LANG)}</div></div>`}).join('')+`</div>
   <div class="legend"><span><b style="background:var(--c-import)"></b>${P('Import','आयात','इम्पोर्ट')}</span>
     ${onlyImp?'':`<span><b style="background:var(--c-export)"></b>${P('Export','निर्यात','एक्सपोर्ट')}</span>
     <span><b style="background:var(--c-gen)"></b>${P('Generation','जनरेशन','जनरेशन')}</span>`}</div>`
   + (a.zeroMonths.length?`<p class="hint" style="color:var(--red)">${P('Months shown in red had no reading recorded.','लाल महीनों में कोई रीडिंग दर्ज नहीं हुई।','लाल रंगातील महिन्यांची कोणतीही रीडिंग नोंदली गेली नाही.')}</p>`:'')
   + (b.hist.some(h=>yieldOf(h.g,b.kw,30)>YIELD_MAX)?`<p class="hint">${P('Some months report impossible generation figures and have been suppressed.','कुछ महीनों का जनरेशन आँकड़ा असंभव है — छिपा दिया गया।','काही महिन्यांचे जनरेशनचे आकडे अशक्य आहेत — ते वगळले आहेत.')}</p>`:'');
}

function renderQA(a){
  const b=a.bill,fx=fixedOf(b),floor=Math.round(fx*1.16),fac=facOf(b);
  /* Three of the questions below describe MSEDCL's wheeling charge and
     its flat 16% duty, and two quote marginal rates. None of that is true
     in MP, so they are answered from MP's own printed components
     instead — a confidently wrong answer about someone's bill is worse
     than a shorter list. */
  const isMP=b.engine==='mp', C=b.charges||{}, RQ=b.engine==='rj'?rjQuestions(a):b.engine==='up'?upQuestions(a):null;
  /* same rule as CONSUMPTION_GROWTH: only claimed for Rajasthan when true */
  const sameGen=(b.engine!=='rj'&&b.engine!=='up')||a.genInLine;
  /* [en, hi, mr] per question and answer */
  const Q=[
   {q:[`Why isn't my bill zero?`,'मेरा बिल शून्य क्यों नहीं है?','माझे देयक शून्य का नाही?'],
    a: RQ ? RQ.zero : isMP
      ? [`Because solar offsets the units, not the charges that sit on them. You still imported units after dark, and three separate lines are worked out from that import: the energy itself, electricity duty (<b>${inr2(C.duty||0)}</b> here) and the fuel &amp; power purchase surcharge (<b>${inr2(C.fppas||0)}</b>). The "fixed charges" line — <b>${inr2(C.fixed||0)}</b> — is worked out from your import too, at ₹30 per 15 units, so it is not a floor you cannot move. Importing less brings all four down together.`,
         `क्योंकि सोलर यूनिट घटाता है, उन पर लगने वाले चार्ज अपने आप नहीं हटते। अंधेरे के बाद आपने ग्रिड से यूनिट लीं, और उसी इम्पोर्ट से तीन अलग लाइनें बनती हैं: ख़ुद एनर्जी, बिजली ड्यूटी (यहाँ <b>${inr2(C.duty||0)}</b>) और फ्यूल एवं पावर परचेज़ सरचार्ज (<b>${inr2(C.fppas||0)}</b>)। "फिक्स्ड चार्ज" वाली लाइन — <b>${inr2(C.fixed||0)}</b> — भी आपके इम्पोर्ट से ही बनती है, हर 15 यूनिट पर ₹30, इसलिए वह कोई न हटने वाली हद नहीं है। इम्पोर्ट घटाने पर ये चारों साथ घटते हैं।`,
         `कारण सौर ऊर्जा युनिट कमी करते, त्यांवर लागणारे आकार आपोआप जात नाहीत. अंधार पडल्यावर तुम्ही ग्रिडमधून युनिट घेतली, आणि त्याच आयातीवरून तीन वेगळ्या ओळी ठरतात: वीज स्वतः, वीज शुल्क (येथे <b>${inr2(C.duty||0)}</b>) आणि इंधन व वीज खरेदी अधिभार (<b>${inr2(C.fppas||0)}</b>). "स्थिर आकार" ही ओळसुद्धा — <b>${inr2(C.fixed||0)}</b> — तुमच्या आयातीवरूनच ठरते, दर 15 युनिटमागे ₹30, त्यामुळे ती न हलणारी मर्यादा नाही. आयात कमी केल्यास या चारही कमी होतात.`]
      : [`Two reasons. A fixed charge of <b>₹${fx}</b> plus duty applies whatever you use — about <b>₹${floor}</b>. And a wheeling charge of <b>₹1.60</b> applies to every net unit you take from the grid, which came to <b>${inr2(a.recon.wheeling)}</b> here.`,
       `दो वजहें। <b>₹${fx}</b> फिक्स्ड चार्ज और ड्यूटी हर हाल में लगती है — लगभग <b>₹${floor}</b>। और ग्रिड से ली गई हर नेट यूनिट पर <b>₹1.60</b> व्हीलिंग चार्ज, जो यहाँ <b>${inr2(a.recon.wheeling)}</b> बना।`,
       `दोन कारणे. वापर कितीही असो, <b>₹${fx}</b> स्थिर आकार आणि त्यावरील वीज शुल्क लागतेच — सुमारे <b>₹${floor}</b>. आणि ग्रिडमधून घेतलेल्या प्रत्येक निव्वळ युनिटवर <b>₹1.60</b> वहन आकार, जो इथे <b>${inr2(a.recon.wheeling)}</b> झाला.`]},
   {q:['My solar generated electricity, so why did I import at all?','सोलर बिजली बना रहा था तो ग्रिड से क्यों ली?','सौर संच वीज तयार करत होता, मग ग्रिडमधून का घेतली?'],
    a: a.genPlausible
      ? [`Solar only makes electricity in daylight. Your plant made <b>${a.gen.current}</b> units; <b>${a.selfUse}</b> went straight into your house and <b>${b.exp}</b> was surplus that went to the grid. After dark you drew <b>${b.imp}</b> units back.`,
         `सोलर सिर्फ़ दिन में बिजली बनाता है। प्लांट ने <b>${a.gen.current}</b> यूनिट बनाईं; <b>${a.selfUse}</b> सीधे घर में लगीं और <b>${b.exp}</b> ग्रिड में गईं। रात में आपने <b>${b.imp}</b> यूनिट वापस लीं।`,
         `सौर ऊर्जा फक्त दिवसाउजेडी तयार होते. तुमच्या संचाने <b>${a.gen.current}</b> युनिट तयार केली; <b>${a.selfUse}</b> थेट घरात वापरली गेली आणि <b>${b.exp}</b> अतिरिक्त म्हणून ग्रिडला गेली. अंधार पडल्यावर तुम्ही <b>${b.imp}</b> युनिट परत घेतली.`]
      : [`Solar only makes electricity in daylight. After dark your house runs entirely on the grid, which is why you drew <b>${b.imp}</b> units.`,
         `सोलर सिर्फ़ दिन में बिजली बनाता है। रात में घर पूरी तरह ग्रिड पर चलता है, इसीलिए <b>${b.imp}</b> यूनिट ली गईं।`,
         `सौर ऊर्जा फक्त दिवसाउजेडी तयार होते. अंधार पडल्यावर घर पूर्णपणे ग्रिडवर चालते, म्हणूनच <b>${b.imp}</b> युनिट घेतली गेली.`]},
   RQ ? {q:RQ.extraQ,a:RQ.extra} : isMP
   ? {q:['What is the fuel & power purchase surcharge?','फ्यूल एवं पावर परचेज़ सरचार्ज क्या है?','इंधन व वीज खरेदी अधिभार म्हणजे काय?'],
      a:[`It passes on what it actually cost your DISCOM to buy power that month, so the rate moves month to month rather than being fixed. On this bill it came to <b>${inr2(C.fppas||0)}</b>. It is charged on the units you imported, so lowering your import lowers it too.`,
         `उस महीने आपकी बिजली कंपनी को बिजली खरीदने में जो वास्तविक लागत आई, वह इसमें जुड़ती है — इसलिए इसका रेट हर महीने बदलता है, तय नहीं होता। इस बिल में यह <b>${inr2(C.fppas||0)}</b> रहा। यह आपकी ली गई यूनिट पर लगता है, इसलिए इम्पोर्ट घटने पर यह भी घटता है।`,
         `त्या महिन्यात तुमच्या वीज कंपनीला वीज विकत घेण्यासाठी प्रत्यक्ष जो खर्च आला तो यात येतो, त्यामुळे याचा दर दर महिन्याला बदलतो. या देयकात तो <b>${inr2(C.fppas||0)}</b> होता. तो घेतलेल्या युनिटवर लागतो, त्यामुळे आयात कमी झाली की तोही कमी होतो.`]}
   : {q:['What is a wheeling charge?','व्हीलिंग चार्ज क्या है?','वहन आकार म्हणजे काय?'],
    a:[`It is what MSEDCL charges for carrying electricity to your home over its wires, at <b>₹1.60</b> per net unit. It is separate from the cost of the electricity itself and it does not go away with solar.`,
       `यह वह शुल्क है जो MSEDCL अपनी लाइनों से बिजली आपके घर तक पहुँचाने के लिए लेती है — <b>₹1.60</b> प्रति नेट यूनिट। यह बिजली की कीमत से अलग है और सोलर लगने पर भी लगता रहता है।`,
       `MSEDCL आपल्या वाहिन्यांवरून वीज तुमच्या घरापर्यंत पोहोचवण्यासाठी घेते तो आकार — प्रति निव्वळ युनिट <b>₹1.60</b>. तो विजेच्या स्वतःच्या किमतीपेक्षा वेगळा आहे आणि सौर संच असला तरी लागतोच.`]},
   RQ ? {q:['Why did my units go up a little but the bill go up a lot?','यूनिट थोड़ी बढ़ीं पर बिल बहुत बढ़ा, क्यों?','युनिट थोडी वाढली पण देयक खूप वाढले, असे का?'],a:RQ.steps} : isMP
   ? {q:['Why did my units go up a little but the bill go up a lot?','यूनिट थोड़ी बढ़ीं पर बिल बहुत बढ़ा, क्यों?','युनिट थोडी वाढली पण देयक खूप वाढले, असे का?'],
      a:[`Because the rate climbs in steps. The first 50 units are charged at the lowest rate, the next 100 higher, the next 150 higher again, and everything past 300 units at the top rate. Once you cross into a higher step, every extra unit is charged there — so the bill rises faster than the units do.`,
         `क्योंकि रेट सीढ़ियों में बढ़ता है। पहली 50 यूनिट सबसे सस्ती, अगली 100 उससे महँगी, अगली 150 और महँगी, और 300 के ऊपर सब सबसे ऊँचे रेट पर। एक बार ऊपर की सीढ़ी पर पहुँचने के बाद हर अतिरिक्त यूनिट वहीं गिनी जाती है — इसलिए बिल यूनिट से तेज़ बढ़ता है।`,
         `कारण दर टप्प्याटप्प्याने वाढतो. पहिली 50 युनिट सर्वात कमी दराने, पुढची 100 त्याहून जास्त, पुढची 150 आणखी जास्त, आणि 300 च्या पुढचे सर्व सर्वात वरच्या दराने. एकदा वरच्या टप्प्यात गेल्यावर प्रत्येक अतिरिक्त युनिट तिथेच मोजले जाते — म्हणून देयक युनिटपेक्षा वेगाने वाढते.`]}
   : {q:['Why did my units go up a little but the bill go up a lot?','यूनिट थोड़ी बढ़ीं पर बिल बहुत बढ़ा, क्यों?','युनिट थोडी वाढली पण देयक खूप वाढले, असे का?'],
    a:[`Because the rate climbs. Your first <b>${Math.round(100*b.bp)}</b> units cost about <b>₹${marginalRate(10,b).toFixed(2)}</b> each, all charges in. Past <b>${Math.round(500*b.bp)}</b> units each one costs about <b>₹${marginalRate(600*b.bp,b).toFixed(2)}</b> — more than three times as much.`,
       `क्योंकि रेट बढ़ता जाता है। पहली <b>${Math.round(100*b.bp)}</b> यूनिट लगभग <b>₹${marginalRate(10,b).toFixed(2)}</b> की पड़ती हैं। <b>${Math.round(500*b.bp)}</b> यूनिट के बाद हर यूनिट लगभग <b>₹${marginalRate(600*b.bp,b).toFixed(2)}</b> की — तीन गुना से ज़्यादा।`,
       `कारण दर वाढत जातो. तुमची पहिली <b>${Math.round(100*b.bp)}</b> युनिट सर्व आकारांसह प्रत्येकी सुमारे <b>₹${marginalRate(10,b).toFixed(2)}</b> पडतात. <b>${Math.round(500*b.bp)}</b> युनिटच्या पुढे प्रत्येक युनिट सुमारे <b>₹${marginalRate(600*b.bp,b).toFixed(2)}</b> ची — तिपटीहून जास्त.`]},
   {q:['Is my solar plant working properly?','क्या मेरा सोलर प्लांट ठीक चल रहा है?','माझा सौर संच व्यवस्थित चालू आहे का?'],
    a: !a.genPlausible
      ? [`We can't tell from this bill — it doesn't carry usable generation data. If you'd like us to check the plant itself, we'll arrange a visit.`,
         `इस बिल से नहीं बता सकते — इसमें जनरेशन का भरोसेमंद आँकड़ा नहीं है। आप कहें तो प्लांट की जाँच के लिए विज़िट लगा देंगे।`,
         `या देयकावरून सांगता येत नाही — त्यावर वापरण्यायोग्य जनरेशनचा आकडा नाही. तुम्ही म्हणालात तर संच तपासण्यासाठी भेट ठरवू.`]
      : a.dx.some(d=>d.id==='GEN_BELOW_BASELINE')
      ? [`Your generation this cycle is below your own recent level, so we'd rather check it than reassure you. We'll raise a visit.`,
         `इस बार जनरेशन आपके सामान्य स्तर से कम है, इसलिए भरोसा दिलाने के बजाय जाँच कराना बेहतर है। विज़िट लगाई जा रही है।`,
         `या चक्रात तुमची निर्मिती तुमच्याच नेहमीच्या पातळीपेक्षा कमी आहे, त्यामुळे नुसते आश्वासन देण्यापेक्षा तपासणी करणे योग्य. आम्ही भेट ठरवत आहोत.`]
      : [`Based on what this bill shows, we don't see an obvious sign of a generation problem — your plant made <b>${a.gen.current}</b> units${sameGen?', in line with your own recent months':''}. A bill can't confirm plant health though, so if you want it checked we'll arrange a visit.`,
         `इस बिल के आधार पर जनरेशन की कोई साफ़ दिक्कत नहीं दिखती — प्लांट ने <b>${a.gen.current}</b> यूनिट बनाईं${sameGen?', जो पिछले महीनों जैसी हैं':''}। बिल से प्लांट की सेहत पक्की नहीं होती, इसलिए कहें तो विज़िट लगा देंगे।`,
         `या देयकावरून जनरेशनची स्पष्ट अडचण दिसत नाही — संचाने <b>${a.gen.current}</b> युनिट तयार केली${sameGen?', जी तुमच्या मागील महिन्यांप्रमाणेच आहेत':''}. देयकावरून संचाची स्थिती नक्की ठरत नाही, त्यामुळे तुम्ही म्हणालात तर भेट ठरवू.`]}];
  const idx=state.LANG==='mr'?2:state.LANG==='hi'?1:0;
  const pick=arr=>arr[idx] ?? arr[0];
  $('qa').innerHTML=Q.map(x=>`<details><summary>${pick(x.q)}</summary><div class="ans">${pick(x.a)}</div></details>`).join('');
}

const HELPLINE='9830003000';
/* Two actions, the same on every bill. The helpline is a real tel: link
   rather than a button that looks live and isn't — it's the one thing
   here that can actually do something without a backend. Where the bill
   needs a liaison or a site visit, that routing is still decided and
   still shown to the agent in the agent view; it just isn't offered to
   the customer as a button that nothing is wired to yet. */
function renderActs(a){
  const notClear = P(`Still not clear — reach us at ${HELPLINE}`,
                     `अब भी साफ़ नहीं — ${HELPLINE} पर कॉल करें`,
                     `अजूनही स्पष्ट नाही — ${HELPLINE} वर संपर्क करा`);
  $('acts').innerHTML=`<a class="primary" href="tel:${HELPLINE}">${notClear}</a>`
    + `<button>${P('This explained it','यह समझ आया','हे समजले')}</button>`;
}

function renderRail(a){
  const b=a.bill,cls={HIGH:'g',MEDIUM:'a',LOW:'r'}[a.confidence];
  const raw=b.imp-b.exportOffset, net=b.engine==='up'?Math.round(raw*100)/100:raw;
  $('conf').innerHTML=`<span class="badge ${cls}">${a.confidence} confidence</span>
    <table class="kv" style="margin-top:11px">
      <tr><td>Reconstruction Δ</td><td style="color:${a.delta===0?'var(--green)':'var(--amber)'}">${a.delta===null?'n/a':inr2(a.delta)}</td></tr>
      <tr><td>Unit identity</td><td>${b.imp} − ${b.exportOffset} = ${net}${net===b.billedUnits?' ✓':' ✗'}${b.engine==='up'&&b.totalUnits!==b.billedUnits?', billed as '+b.totalUnits:''}</td></tr>
      <tr><td>Generation</td><td>${a.gen.available?(a.genPlausible?'usable':'implausible ⚠'):'unavailable'}</td></tr>
      <tr><td>Yield kWh/kWp/d</td><td>${a.yield?a.yield.toFixed(2):'—'}</td></tr>
    </table>`
    + (a.fails.length?`<div class="warn"><b>Checks that failed</b><br>${a.fails.join('<br>')}</div>`:'')
    + (a.notes.length?`<div class="warn" style="background:var(--indigo-wash);border-color:#CBD5EE;color:var(--indigo)"><b>Noted on this bill</b><br>${a.notes.join('<br>')}</div>`:'');

  $('kv').innerHTML=[['Consumer no.',b.cno],['Circle',b.city],['Sanctioned',b.kw.toFixed(2)+' kW'],
    ['Solar agreement',b.agreement],['Bill period',b.bp.toFixed(2)+' ('+b.days+'d)'],
    ['Import',b.imp],['Export',b.exp],['Export offset',b.exportOffset],['Bank opening',b.bankOpening],
    ['Billed units',b.billedUnits],['Adjusted units',b.adjusted],['Total billed',a.totalUnits],
    ['Generation',a.gen.available?a.gen.current:'—'],['Derived consumption',a.genPlausible?a.consumption:'—'],
    ['Bill YoY box',`${b.yoy.label} ${b.yoy.p} → ${b.yoy.c}`],['Payable',payText(b.payable)]]
    .map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('');

  const t=[`Open with the number they already trust: their bill says <b>${payText(b.payable)}</b> and we agree${a.delta===0?' to the paisa':''}.`];
  if(a.genPlausible) t.push(`Correct the headline: their bill's usage box reads <b>${a.totalUnits}</b>, but the house actually used <b>${a.consumption}</b>. Solar covered <b>${a.gen.current}</b>.`);
  else t.push(`Do not claim anything about plant health — this bill has no usable generation data.`);
  t.push(`Lead with: <b>${a.dx[0].en_t}</b>.`);
  if(b.yoy.p>0 && b.yoy.p<b.yoy.c) t.push(`Pre-empt the YoY box on their bill (${b.yoy.label} ${b.yoy.p} → ${b.yoy.c}) — it compares net units, not household usage.`);
  $('talk').innerHTML=t.map(x=>`<li>${x}</li>`).join('');
}

module.exports = { render };
