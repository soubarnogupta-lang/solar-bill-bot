const { SLABS, FAC_A, FAC_B, WHEEL, FIXED, DUTY, telescopic, dutyOf } = require('../engine/tariff.js');

/* ============================================================
   MSEDCL PDF PARSER
   Layout-anchored numeric extraction. Devanagari body text
   extracts as mojibake on these bills, so nothing depends on it.
   Every result is checked by rebuilding the bill and looking for
   our own total among the numbers printed on the page.
   ============================================================ */
const MONTHS_EN=['January','February','March','April','May','June','July','August','September','October','November','December'];

/* Maharashtra PIN-code district prefixes, used only as a fallback for city
   detection (see the "S/DN./" comment near where this is used). Indian PIN
   codes are a fixed, publicly assigned scheme — far more stable than any
   bill's own text layout — but we only list prefixes independently
   confirmed against a real bill's own printed city text, rather than
   guessing at the full range. Extend this as new circles show up; an
   unrecognised prefix keeps the honest generic fallback instead of a guess. */
const PIN_PREFIX_CITY={'440':'Nagpur','441':'Nagpur','422':'Nasik','425':'Jalgaon','411':'Pune'};

const isNum=s=>/^-?\d{1,7}(\.\d{1,3})?$/.test(s.replace(/,/g,''));
const toNum=s=>parseFloat(s.replace(/,/g,''));

/* items on the same printed line, to the right of an exact label */
function anchors(items,label,page){ return items.filter(i=>i.p===page&&i.s===label); }
function rowRight(items,label,page,limit,pick,maxX){
  const c=anchors(items,label,page); if(!c.length) return null;
  const a=c[Math.min(pick||0,c.length-1)];
  const r=items.filter(i=>i.p===page&&Math.abs(i.y-a.y)<5&&i.x>(a.x1||a.x)-1&&(maxX==null||i.x<maxX))
               .sort((u,v)=>u.x-v.x).slice(0,limit||12);
  return {a,r};
}
/* When a bill's Generation row has no real current/previous reading printed
   (the solar sub-meter simply wasn't read that cycle), the row is nearly
   empty — and an unbounded "everything to the right of the label" search can
   drift clear across the page and pick up unrelated numbers from the
   12-month history grid sitting at a coincidentally nearby y. Bounding the
   search to the meter table's own known width (using the printed
   "Consumption" column header as a real, per-bill anchor) keeps it inside
   the table it's reading. Then, independently, require the row to actually
   reconcile — consumption must equal (current - previous) × the meter
   factor — the same "cross-check against an independently printed number"
   approach used everywhere else in this file; a row that doesn't reconcile
   isn't really three columns of the same reading, no matter where its
   numbers came from. */
function meterRow(items,label,page,pick){
  const consHdr=items.find(i=>i.p===page&&i.s==='Consumption');
  const maxX=consHdr?consHdr.x+60:undefined;
  const g=rowRight(items,label,page,6,pick,maxX); if(!g) return null;
  const n=g.r.filter(i=>isNum(i.s)).map(i=>toNum(i.s)).slice(0,4);
  if(n.length<3) return null;
  const tail=n.slice(2);
  const mf=tail.find(v=>Math.abs(v-1)<=0.001);
  const rest=tail.filter(v=>Math.abs(v-1)>0.001);   // drop the MF column
  if(!rest.length) return null;
  const curr=n[0], prev=n[1], cons=rest[0];
  /* prev===0 also covers a meter change mid-cycle (see `continuity` below) —
     MSEDCL's own printed consumption there includes units carried over from
     the replaced meter, which curr-prev alone can't see, so the reconciliation
     check doesn't apply to that legitimate case. */
  if(prev!==0 && Math.abs((curr-prev)*(mf!==undefined?mf:1)-cons)>1) return null;
  return {curr, prev, cons, y:g.a.y};
}
const CURRENCY=/^[\d,]+\.\d{2}$/, DATEISH=/^\d{2}-\d{2}-\d{4}$/;

/* The page-2 breakdown prints its amounts in one right-hand column, in a
   fixed order that has held on every real bill seen:

     0 fixed charge      1 energy        2 wheeling   3 fuel adjustment
     4 electricity duty  5 sales tax     6 other charges ("इतर आकार")
     7 this cycle's own charge ("चालू वीज देयक")

   Reading it gives something no search can: eight figures the bill printed
   itself, in a known order, which either reconcile against our rebuild or
   do not. That is what makes the "other charges" line safe to pick up —
   see the closure block. Currency shape excludes the HSN code and the
   bare integers elsewhere in the column's x-range; the caller anchors the
   window by checking row 0 against the fixed charge it already solved. */
function chargeColumn(items,page){
  const col=items.filter(i=>i.p===page&&i.x>480&&/^-?[\d,]+\.\d{2}$/.test(i.s))
                 .sort((a,b)=>a.y-b.y);
  const rows=[];
  for(const i of col){
    if(rows.length && Math.abs(i.y-rows[rows.length-1].y)<3) continue;  // same printed line
    rows.push({v:toNum(i.s), y:i.y});
    if(rows.length===8) break;
  }
  return rows.length===8 ? rows.map(r=>r.v) : null;
}

/* The payment box in the top-right of page 1, read by anchoring on its two
   dates rather than fixed coordinates: bill date, then the amount due, then
   the due date, then the amount payable after that date. The dates are the
   only language-independent landmarks in that box (everything labelling it
   is Devanagari, which extracts as mojibake), and the vertical offsets shift
   a few px between bill templates, so anchoring on them is what makes this
   hold across every real bill rather than just the common layout.

   Worth reading rather than inferring: on bills carrying a prompt-payment
   rebate, the discounted figure can be printed more often than the real
   amount due — so picking the payable by frequency silently understates
   what the customer actually owes. */
function dueBox(items){
  const col=items.filter(i=>i.p===1&&i.x>400&&i.y>55&&i.y<200).sort((a,b)=>a.y-b.y);
  const dates=col.filter(i=>DATEISH.test(i.s));
  if(dates.length<2) return null;
  const [d1,d2]=dates;
  const amountBetween=(y0,y1)=>{
    const c=col.find(i=>CURRENCY.test(i.s)&&i.y>y0+2&&i.y<y1-2&&i.x>470);
    return c?toNum(c.s):null;
  };
  return { billDate:d1.s, dueDate:d2.s,
           amount:amountBetween(d1.y,d2.y),
           afterDue:amountBetween(d2.y,d2.y+40) };
}

/* The last row of page 2's charge summary — the bill's own rounded total
   for this cycle. Read as the bottom-most figure of that right-hand
   column rather than at a fixed y, since the block shifts between
   templates.

   This is NOT the same number as the payment box on page 1: where the
   account carries arrears, page 1 shows the larger total owed and page 2
   shows only this cycle. It is used solely as the fallback for bills
   whose payment box prints no amount at all — and on those, there is by
   definition nothing extra to add, which is why the box is blank. */
function roundedPayable(items){
  const col=items.filter(i=>i.p===2&&i.x>480&&i.y>138&&i.y<246&&/^-?[\d,]+\.\d{2}$/.test(i.s))
                 .sort((u,v)=>u.y-v.y);
  return col.length ? toNum(col[col.length-1].s) : null;
}

/* The prompt-payment line on page 2: a date and the discounted amount share
   a row, with the rebate itself printed just below. Anchored on that
   date/amount pairing for the same reason as dueBox(). */
function promptRow(items){
  const p2=items.filter(i=>i.p===2);
  for(const d of p2.filter(i=>DATEISH.test(i.s)&&i.x>300&&i.x<430)){
    const amt=p2.find(i=>CURRENCY.test(i.s)&&i.x>470&&Math.abs(i.y-d.y)<5);
    if(!amt) continue;
    const reb=p2.find(i=>CURRENCY.test(i.s)&&i.x>420&&i.x<500&&i.y>d.y+4&&i.y<d.y+20);
    return { promptDate:d.s, promptAmount:toNum(amt.s), rebate:reb?toNum(reb.s):null };
  }
  return null;
}

/* The PAYMENT HISTORY block, which the bill prints as a RECEIPT DATE /
   PAID pair of columns. A bill can read as unexplainably high simply
   because earlier bills went unpaid, and that is invisible from this
   cycle's figures alone — the gap between the payable and this cycle's
   charge shows the size of what's owed but says nothing about when
   money last came in.

   Anchored on the printed "PAID" and "RECEIPT" headers rather than
   coordinates: those are plain ASCII on every bill (most of the page is
   Devanagari that extracts as mojibake), and the column's x varies by
   template — 498, 517 and 529 all appear across real bills. Rows stop at
   the first band missing either half, so the scan can't wander past the
   table into unrelated numbers further down the page. */
function paymentHistory(items){
  const paid=items.find(i=>i.s==='PAID'), rec=items.find(i=>i.s==='RECEIPT');
  if(!paid||!rec||paid.p!==rec.p) return [];
  const P=paid.p, out=[];
  const inPaidCol=i=>CURRENCY.test(i.s)&&Math.abs(i.x-paid.x)<30;
  const ys=[...new Set(items.filter(i=>i.p===P&&i.y>paid.y+3&&inPaidCol(i)).map(i=>Math.round(i.y)))].sort((a,b)=>a-b);
  const bands=[]; ys.forEach(y=>{ if(!bands.some(b=>Math.abs(b-y)<5)) bands.push(y); });
  for(const y of bands.slice(0,12)){
    const amt=items.find(i=>i.p===P&&Math.abs(i.y-y)<5&&inPaidCol(i));
    /* the date sits under RECEIPT DATE, left of the paid column — bounded
       on both sides so a date elsewhere on the row can't be picked up */
    const dt=items.find(i=>i.p===P&&Math.abs(i.y-y)<6&&DATEISH.test(i.s)&&i.x<paid.x-20&&i.x>paid.x-110);
    if(!amt||!dt) break;
    out.push({date:dt.s, amount:toNum(amt.s)});
  }
  return out;
}

/* "Export" appears twice — the meter row, and the "Export offset" label below it.
   The meter row is the one sitting between Import and Generation. */
function exportRow(items,page,impRow,genRow){
  const n=anchors(items,'Export',page).length;
  for(let k=0;k<n;k++){
    const c=meterRow(items,'Export',page,k);
    if(c&&impRow&&genRow&&c.y>impRow.y-2&&c.y<genRow.y+2) return c;
  }
  for(let k=0;k<n;k++){ const c=meterRow(items,'Export',page,k); if(c) return c; }
  return null;
}
/* Fallback for bills with no machine-readable "Export:.. Adjusted:.." footer:
   read the "Export offset / Solar" cell directly (two-line header, value
   printed below it) — this is how MSEDCL shows banked-export bills like
   the one above when that footer text isn't present. */
function exportOffsetLabel(items,page){
  const candidates=items.filter(i=>i.p===page&&i.s==='Export');
  for(const a of candidates){
    const b=items.find(i=>i.p===page&&i.s==='offset'&&Math.abs(i.y-a.y)<3&&i.x>a.x&&i.x<a.x+60);
    if(!b) continue;
    const v=items.find(i=>i.p===page&&isNum(i.s)&&i.y>b.y+8&&i.y<b.y+40&&Math.abs(i.x-b.x)<20);
    if(v) return toNum(v.s);
  }
  return null;
}

function parseDates(text){
  const out=[]; const re=/\b(\d{2})-(\d{2})-(\d{4})\b/g; let m;
  while((m=re.exec(text))) out.push(new Date(+m[3],+m[2]-1,+m[1]));
  return out;
}
/* the current/previous reading dates are the pair ~30×billPeriod days apart */
const dmyOf = d => d ? String(d.getDate()).padStart(2,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+d.getFullYear() : null;

function readingDates(dates,bp){
  let best=null;
  for(const a of dates) for(const b of dates){
    const d=(a-b)/86400000; if(d<20||d>80) continue;
    const err=Math.abs(d-30*bp);
    if(!best||err<best.err) best={curr:a,prev:b,days:Math.round(d),err};
  }
  return best;
}

function parseMSEDCL(items){
  const text=items.map(i=>i.s).join(' ');
  const diag={};
  if(!/MSEDCL|mahadiscom|MAHAVITARAN/i.test(text)) throw {code:'NOT_MSEDCL',diag};

  const kwM=text.match(/\(\s*(\d{1,2}(?:\.\d{1,2})?)\s*KW\s*\)/i);
  const bpM=text.match(/Bill\s*Period\s*:?\s*([\d.]+)/i);
  const agM=text.match(/SOLAR\s+AGREEMENT\s+DATE\s*:?\s*(\d{2}-\d{2}-\d{4})/i);
  if(!kwM) throw {code:'NO_SOLAR_BLOCK',diag:{...diag,found:text.slice(0,400)}};
  const kw=parseFloat(kwM[1]), bp=bpM?parseFloat(bpM[1]):1.0;
  diag.kw=kw; diag.billPeriod=bp;

  /* residential (LT-I Res) vs commercial/industrial (LT-II Comm, etc.) —
     different fixed-charge structure, duty rate and an extra Electricity
     Sales Tax line, so a wrong category must fail loudly rather than
     silently apply residential rates. Missing/unrecognised category text
     is not treated as a rejection — only a positive non-Res match is. */
  const catM=text.match(/LT\s*-?\s*(I{1,3}|IV)\s+(Res|Comm|Ind)/i);
  diag.category=catM?catM[0]:null;
  if(catM && catM[2].toLowerCase()!=='res') throw {code:'NOT_RESIDENTIAL',diag};

  /* meter table */
  const P=items.filter(i=>i.p===1).length?1:2;
  const imp=meterRow(items,'Import',P), gen=meterRow(items,'Generation',P);
  const exp=exportRow(items,P,imp,gen);
  diag.meter={imp,exp,gen};
  if(!imp||!exp) throw {code:'NO_METER_TABLE',diag};

  /* machine-readable footer, when MSEDCL prints it; else the "Export
     offset / Solar" label cell; else fall back to this cycle's raw
     export (correct only when nothing was drawn from or added to bank) */
  const foot=text.match(/Export\s*:\s*(\d+)\s*Import\s*:\s*(\d+)\s*Adjusted\s*:\s*(\d+)\s*Bank\s*:\s*(\d+)/i);
  const offsetLabel = foot ? null : exportOffsetLabel(items,P);
  const adjustedExport = foot ? +foot[3] : (offsetLabel!==null ? offsetLabel : exp.cons);
  const bankOpening = Math.max(0, adjustedExport - exp.cons);
  diag.footer = foot ? foot[0] : (offsetLabel!==null ? 'label:'+offsetLabel : null);

  const continuity = !(imp.prev===0 && imp.cons>0);
  let totalUnits = imp.cons - adjustedExport;

  /* tariff, read off the bill where possible */
  /* slabTable stays null unless the bill's own energy-rate row was
     actually read, so downstream consumers (reconstruct, the cost ladder)
     can tell "read off this bill" from "fell back to our reference table"
     — the same distinction facTable already carries. */
  let slabs=SLABS, fac=null, vintage=null, facTable=null, slabTable=null;
  let eRow=null, eAnchor=null;
  /* `3.96` is the slab-1 energy rate, but it is not a unique string on the
     page: one real bill printed a per-unit figure of exactly 3.96 higher up
     page 2, earlier in document order than the rate table. Taking the first
     match anchored the whole tariff read on that stray token, which has no
     rate row to its right — so BOTH the slab table and the FAC table below
     it silently fell back to our hardcoded references, nothing threw, and
     the bill failed closure by the difference between the real FAC and the
     guessed one. Identify the anchor by what it is the start of instead of
     by being first: a real rate row carries four more rates to its right.
     Same lesson as the meter-row and history-grid bleeds — qualify a
     positional anchor against the structure it is supposed to introduce. */
  for(const pg of [1,2,3,4]){
    const n=anchors(items,'3.96',pg).length;
    for(let k=0;k<n;k++){
      const g=rowRight(items,'3.96',pg,8,k);
      if(!g) continue;
      const row=[3.96,...g.r.filter(i=>isNum(i.s)).map(i=>toNum(i.s))].filter(v=>v>1&&v<40).slice(0,5);
      if(row.length===5){
        eRow=g.r; eAnchor=g.a;
        slabTable=[[100,row[0]],[200,row[1]],[200,row[2]],[500,row[3]],[Infinity,row[4]]];
        slabs=slabTable;
        break;
      }
    }
    if(eAnchor) break;
  }
  /* the fuel-adjustment-charge row is printed directly below the energy
     slab row, same columns, on every bill we've seen — read it the same
     way instead of matching a fixed enumeration of known FAC vintages.
     MSEDCL revises this table periodically; a rate combination outside
     our two hardcoded references is expected, not a parsing failure. */
  if(eAnchor){
    const facRow=items.filter(i=>i.p===eAnchor.p&&i.y>eAnchor.y+6&&i.y<eAnchor.y+30&&i.x>eAnchor.x-10)
      .sort((u,v)=>u.x-v.x);
    const fn=facRow.filter(i=>isNum(i.s)).map(i=>toNum(i.s)).filter(v=>v>=0&&v<3).slice(0,5);
    if(fn.length===5){ facTable=[[100,fn[0]],[200,fn[1]],[200,fn[2]],[500,fn[3]],[Infinity,fn[4]]]; fac=facTable; vintage='read'; }
  }
  if(!fac){
    if(/0\.200/.test(text)&&/0\.550/.test(text)) {fac=FAC_A; vintage='A';}
    else if(/0\.150/.test(text)&&/0\.350/.test(text)) {fac=FAC_B; vintage='B';}
  }
  /* FAC rates live in this range on every bill we've seen; surfaced so a
     NO_CLOSURE failure can be debugged without needing the source PDF —
     no name/address/consumer-number ever lands in diag. */
  const facCandidates=[...new Set(items.filter(i=>isNum(i.s)&&/\.\d/.test(i.s))
    .map(i=>toNum(i.s)).filter(v=>v>0&&v<2))].sort((a,b)=>a-b);
  diag.tariff={slabs:slabs.map(s=>s[1]),vintage,facCandidates};

  /* every number printed anywhere on the bill */
  const printed=new Set(items.filter(i=>isNum(i.s)).map(i=>Math.round(toNum(i.s)*100)));
  /* currency-shaped numbers (charge lines, totals) for debugging a closure
     failure without the source PDF — no name/address/consumer-number here. */
  diag.currencyCandidates=[...new Set(items.filter(i=>/^-?\d{2,6}\.\d{2}$/.test(i.s)).map(i=>toNum(i.s)))].sort((a,b)=>a-b);
  const build=(u,f,fixedCharge,other)=>{
    const fx=fixedCharge===undefined?FIXED:fixedCharge;
    const o=other||0;
    const e=telescopic(u,slabs,bp), w=Math.round(u*WHEEL*100)/100, fu=telescopic(u,f,bp);
    const d=dutyOf(u,fx,e,w,fu);
    return {energy:e,wheeling:w,fuel:fu,duty:d,other:o,
            total:Math.round((fx+e+w+fu+d+o)*100)/100};
  };
  const hit=v=>{const k=Math.round(v*100); return printed.has(k)||printed.has(k+1)||printed.has(k-1)};

  /* verify by searching for our own total among the printed numbers.

     FAC_A/FAC_B are deliberately NOT candidates here. They were the two
     vintages in the original sample, and every real bill checked since
     carries a table matching neither (0.250/0.450/0.650/0.700/0.700 and
     0.250/0.500/0.650/0.700/0.700 both seen, on bills issued weeks apart).
     MSEDCL revises FAC often enough that an enumeration of known tables is
     always behind, and guessing one is worse than refusing: it lets a bill
     fail by a couple of rupees, which reads as an arithmetic bug, instead
     of saying plainly that the FAC row could not be read. They stay in
     tariff.js only as facOf()'s fallback for demo bills, which set
     facVintage explicitly and never reach this code. */
  let closed=null;
  const vintages = fac?[[fac,vintage]]:[];
  if(!vintages.length) throw {code:'NO_FAC_TABLE',diag};
  /* Strongest evidence first: the bill's own printed breakdown column.
     Matching five computed charges against five printed rows IN THE PRINTED
     ORDER, on a column that adds up to its own stated total, is a real
     reconciliation. The searches below are weaker — they ask only whether
     our total turns up somewhere among the printed numbers, which a bill
     can satisfy by coincidence: a net-exporter bill whose whole energy
     block is zero "closed" on ₹140.00 because the fixed-charge row happens
     to print that very figure, which left the ₹1,930 other-charges line
     unread and reported a ₹2,500 bill as ₹140. So try the column first,
     and fall through unchanged when it cannot be read. */
  if(totalUnits>=0){
    const col=chargeColumn(items,P===1?2:P);
    if(col){
      const near=(a,b)=>Math.abs(a-b)<=0.01;
      /* The column has to reconcile with itself first: row 7 is the sum of
         rows 0-6 on a genuine breakdown, and if it isn't then this isn't the
         breakdown column and nothing read from it can be trusted. */
      const sum=Math.round(col.slice(0,7).reduce((t,v)=>t+v,0)*100)/100;
      if(near(sum,col[7])){
        outer4: for(const [f,v] of vintages) for(const fx of [col[0]]){
          const b=build(totalUnits,f,fx);
          /* and then with us: five computed charges landing on five printed
             figures, in the printed order, is not a coincidence — so the
             only thing left unexplained is row 6, the other-charges line. */
          if(near(b.energy,col[1])&&near(b.wheeling,col[2])&&
             near(b.fuel,col[3])&&near(b.duty,col[4])){
            closed={u:totalUnits,f,v,fixed:fx,other:col[6]}; break outer4;
          }
        }
      }
    }
  }

  outer: for(const [f,v] of vintages){
    if(!closed && totalUnits>=0 && hit(build(totalUnits,f).total)){ closed={u:totalUnits,f,v,fixed:FIXED}; break outer; }
  }
  /* the wheeling charge is an exact, independent check on unit count —
     wheeling is always totalUnits × ₹1.60, nothing else on the bill can
     coincidentally equal it for the right units. When it's confirmed
     printed, the derived unit count is correct even though the total
     didn't close above, so the mismatch must be elsewhere (fixed charge,
     or a line item we don't model) — never a different unit count. */
  const unitsConfirmed = totalUnits>0 && hit(Math.round(totalUnits*WHEEL*100)/100);
  if(!closed && totalUnits>=0){
    /* the fixed/connection charge isn't always our default ₹140 either —
       MSEDCL scales it with sanctioned load, and we've seen ₹130 and
       ₹435 on real bills. Solve for it directly rather than guessing:
       a candidate is only accepted when it's an independently printed
       number AND the duty AND total it implies are *also* independently
       printed — three unrelated numbers agreeing is not a coincidence. */
    const candidates=[...new Set(items.filter(i=>/^\d{2,4}\.00$/.test(i.s)).map(i=>toNum(i.s)))]
      .filter(v=>v>=50&&v<=2000);
    outer3: for(const [f,v] of vintages) for(const fx of candidates){
      const b=build(totalUnits,f,fx);
      if(hit(b.duty)&&hit(b.total)){ closed={u:totalUnits,f,v,fixed:fx}; break outer3; }
    }
  }
  /* A bill can carry an "इतर आकार" (other charges) line — a one-time fee,
     a rounding correction — between the duty line and this cycle's own
     total, and MSEDCL never prints the subtotal that comes before it. Our
     rebuild is then right to the paisa and still cannot be found among the
     printed numbers, so the bill is refused for a charge we simply hadn't
     read. Solve for it, with the same discipline as the fixed charge: only
     accept a candidate once all four computed charge components are
     themselves independently printed, because four unrelated figures
     agreeing is not a coincidence — then the only unknown left is the fee,
     and it must be a printed number that carries our subtotal onto another
     printed number. */
  if(!closed && !unitsConfirmed){                // solve for total units (catches retro-adjusted bills)
    outer2: for(const [f,v] of vintages)
      for(let u=1;u<=6000;u++){ if(hit(build(u,f).total)){ closed={u,f,v,fixed:FIXED}; break outer2; } }
  }
  diag.closure = closed ? {units:closed.u, vintage:closed.v, fixed:closed.fixed, other:closed.other||0} : null;
  if(!closed) throw {code:'NO_CLOSURE',diag:{...diag,derivedUnits:totalUnits}};

  const facUsed=closed.f; totalUnits=closed.u; const fixedUsed=closed.fixed;
  const otherUsed=closed.other||0;
  const built=build(totalUnits,facUsed,fixedUsed,otherUsed);

  /* split retro-adjusted units off the top summary box, if the bill shows one */
  let billedUnits=imp.cons-adjustedExport, adjusted=0;
  const top=items.filter(i=>i.p===P&&i.y<i.h*0.45&&isNum(i.s)).map(i=>({v:toNum(i.s),x:i.x,y:i.y}));
  for(const a of top) for(const b of top) for(const c of top){
    if(Math.abs(a.y-b.y)>5||Math.abs(b.y-c.y)>5) continue;
    if(!(a.x<b.x&&b.x<c.x)) continue;
    if(b.v>0 && Math.abs(a.v+b.v-c.v)<0.5 && Math.abs(c.v-totalUnits)<0.5){ billedUnits=a.v; adjusted=b.v; }
  }
  if(!adjusted) billedUnits=totalUnits;
  diag.units={billedUnits,adjusted,totalUnits};

  /* 12-month IMP / EXP / GEN grid. The three value columns sit only ~37-40px
     apart, each a few px right of its header — a wide "within 32px of the
     header" match window lets a neighbouring column's number win (e.g. the
     EXP value regularly reads as ~31px from the GEN header, closer than the
     32px cutoff, so GEN could silently duplicate EXP's figure). Use the
     nearest match within a tight radius instead, and stop as soon as a row
     can't supply all three columns — the real table is contiguous directly
     below the header, so a row that fails is not a genuine gap, it's the
     table having ended and later "matches" being unrelated numbers further
     down the page (e.g. the payment barcode block). */
  const hdr=['IMP','EXP','GEN'].map(l=>items.find(i=>i.p===P&&i.s===l));
  const hist=[];
  if(hdr.every(Boolean)){
    /* A number belongs to a column only when that column's header is the
       closest of the three — which needs no radius tuned to one layout.
       A fixed window can't do this job: the offset between a header and
       its own values varies between bill templates (+4px on some, +16px
       on others), so any radius tight enough to stop a neighbouring
       column bleeding in on one layout silently drops a real column on
       another. The outer bound only rejects far-away page noise. */
    const hx=hdr.map(h=>h.x);
    const ownerOf=x=>{ let own=0,od=Math.abs(x-hx[0]);
      for(let k=1;k<3;k++){ const d=Math.abs(x-hx[k]); if(d<od){ od=d; own=k; } } return own; };
    const nearestAt=(ci,y)=>{
      let best=null,bestD=40;
      for(const it of items){
        if(it.p!==P||Math.abs(it.y-y)>=5||!isNum(it.s)) continue;
        const d=Math.abs(it.x-hx[ci]);
        if(d<bestD && ownerOf(it.x)===ci){ best=it; bestD=d; }
      }
      return best;
    };
    const ys=[...new Set(items.filter(i=>i.p===P&&i.y>hdr[0].y+4&&isNum(i.s)&&
      hdr.some(h=>Math.abs(i.x-h.x)<40)).map(i=>Math.round(i.y)))].sort((a,b)=>a-b);
    const bands=[]; ys.forEach(y=>{ const b=bands.find(b=>Math.abs(b-y)<5); if(b===undefined) bands.push(y); });
    for(const y of bands.slice(0,12)){
      /* Import and export are what make a row a row; a bill that carries
         no generation history at all (the same bills that carry no
         generation reading) still has a real import/export history worth
         showing. Losing both of those is what marks the end of the table
         — past it lie unrelated numbers elsewhere on the page. */
      const ci=nearestAt(0,y), ce=nearestAt(1,y), cg=nearestAt(2,y);
      if(!ci||!ce) break;
      hist.push({i:toNum(ci.s), e:toNum(ce.s), g:cg?toNum(cg.s):0});
    }
  }
  diag.historyRows=hist.length;

  /* dates */
  const allDates=parseDates(text);
  const rd=readingDates(allDates,bp);
  const days=rd?rd.days:Math.round(30*bp);
  const cur=rd?rd.curr:new Date();
  /* the bill is issued a few days after the reading, and the bill month follows
     the issue date — a reading on 30 July belongs to the August bill */
  const after=allDates.filter(d=>d>cur).sort((a,b)=>a-b);
  const billDate=after.length?after[0]:new Date(cur.getTime()+7*86400000);
  const month=MONTHS_EN[billDate.getMonth()].slice(0,3)+' '+billDate.getFullYear();
  hist.forEach((h,idx)=>{ const d=new Date(billDate.getFullYear(),billDate.getMonth()-1-idx,1);
    h.m=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); });

  /* payable, from the bill's own figures only — never guessed.
     1. the page-1 payment box: literally the figure the customer is asked
        to pay, and the only one that includes arrears
     2. the amount encoded in the payment barcode
     3. page 2's rounded total for this cycle, for bills whose box prints
        no amount at all

     There used to be a fourth step that picked whichever currency-shaped
     number appeared most often on the page. On a real bill whose box is
     blank because nothing is due, that chose the ₹5,800 SECURITY DEPOSIT
     as the amount payable — which then produced ₹5,159 of arrears out of
     nothing and accused the customer of months of non-payment. A number
     of roughly the right size is not evidence; if the bill doesn't state
     an amount anywhere, failing is the only honest outcome. */
  const box=dueBox(items), prompt=promptRow(items);
  const plausible=v=>v!=null&&v>built.total*0.5&&v<built.total*10;
  let payable=plausible(box&&box.amount)?box.amount:null, payableSource=payable!==null?'box':null;
  const bc=text.match(/\d{40,}/g);
  if(payable===null&&bc) for(const s of bc){ const m=s.match(/\d{8}(\d{10})/); if(m){ const v=+m[1]/10;
    if(v>50&&v<500000&&plausible(v)){ payable=v; payableSource='barcode'; break; } } }
  if(payable===null){
    /* A blank box means nothing was added on top, so this cycle's own
       rounded total is the whole of it — including when that total is
       zero because the account is in credit. Zero is a real answer here,
       so it isn't held to the "at least half the computed charge" bound
       the guesswork above needed. */
    const rp=roundedPayable(items);
    if(rp!=null && rp>=0 && rp<built.total*10){ payable=rp; payableSource='page2'; }
  }
  /* Last resort: our own rebuild of this cycle, which only gets here
     having already reconciled against the charge printed on the bill. It
     is this cycle's charge and nothing more, so it cannot evidence
     arrears — those are suppressed below rather than derived from a
     figure the bill never stated. Still better than refusing to explain
     a bill we can otherwise read completely. */
  if(payable===null){ payable=Math.round(built.total); payableSource='reconstructed'; }
  diag.payable=payable; diag.payableSource=payableSource;
  diag.dueBox=box;

  /* The payment terms, kept only where the bill itself prints them: the due
     date, what's payable after it (and therefore the late-payment charge),
     and any prompt-payment rebate. Each stays null when absent rather than
     being inferred — several real bills carry no rebate line at all. */
  const afterDue = plausible(box&&box.afterDue)&&box.afterDue>payable ? box.afterDue : null;
  const promptAmount = prompt&&plausible(prompt.promptAmount)&&prompt.promptAmount<payable ? prompt.promptAmount : null;
  const terms={
    dueDate: box?box.dueDate:null,
    billDate: box?box.billDate:null,
    /* The period the meter actually measured, so the UI can show it
       instead of relying on the month label. MSEDCL's label is the
       ISSUE month -- see the comment where `month` is derived -- and on
       26 of 28 real bills only about a fifth of the period falls in it,
       on five of them none at all. The label is left alone because
       agents have used it since launch; the dates below are what make
       it unambiguous. A reading is an instant, so the period ends the
       day before the closing one. */
    periodFrom: rd ? dmyOf(rd.prev) : null,
    periodTo: rd ? dmyOf(new Date(rd.curr.getFullYear(), rd.curr.getMonth(), rd.curr.getDate() - 1)) : null,
    afterDue,
    lateFee: afterDue!==null ? Math.round((afterDue-payable)*100)/100 : null,
    promptDate: promptAmount!==null?prompt.promptDate:null,
    promptAmount,
    rebate: promptAmount!==null ? Math.round((payable-promptAmount)*100)/100 : null,
  };
  diag.terms=terms;

  /* payable can legitimately exceed this cycle's own charge (built.total)
     by more than rounding — that gap is unpaid dues carried over from
     earlier bills (or, if negative, a credit balance). We don't parse a
     separate "arrears" line (no reliable English-language anchor for it
     on these bills); it's derived, which is exact as long as built.total
     itself reconciled against the bill's own current-cycle line above. */
  /* Only a payable the bill actually stated can evidence arrears. When we
     fell back to our own rebuild, payable and the charge are the same
     number by construction, so any "gap" would be an artefact. */
  const arrears = payableSource==='reconstructed' ? 0 : Math.round((payable-built.total)*100)/100;

  const cnos={}; (text.match(/\b\d{12}\b/g)||[]).forEach(c=>cnos[c]=(cnos[c]||0)+1);
  const cno=Object.keys(cnos).sort((a,b)=>cnos[b]-cnos[a])[0]||'—';

  /* City: "S/DN./<circle name>" is printed on most bills, and for the two
     circles seen most (Nagpur, Nasik) the circle name doubles as the city.
     Some bills print a different marker ("SUB-DN./<circle>") whose circle
     name is a sub-division, not the city (e.g. "SUB-DN./NAGAR" for a Pune
     customer) — using that would confidently show the wrong place, so it's
     deliberately not treated as a city source. When the S/DN. marker isn't
     present at all, fall back to the customer's own printed PIN code: it's
     always the topmost Maharashtra-range 6-digit number on page 1,
     immediately after the address (positionally stable across every real
     bill checked), mapped through PIN_PREFIX_CITY. */
  const cityM=text.match(/S\/DN\.\/\s*([A-Z][A-Z\s.]{2,30})/);
  let city;
  if(cityM){
    city=cityM[1].trim().split(/\s+/)[0].replace(/[.]/g,'');
  } else {
    const pin=items.filter(i=>i.p===1&&i.y<160&&/^4\d{5}$/.test(i.s)).sort((a,b)=>a.y-b.y)[0];
    city=(pin&&PIN_PREFIX_CITY[pin.s.slice(0,3)])||'Maharashtra';
  }

  const nameM=items.find(i=>i.p===P&&/^[A-Z][A-Z. ]{7,42}$/.test(i.s)&&
    !/MSEDCL|SOLAR|BILL|METER|GSTIN|IMPORT|EXPORT|CONSUMPTION|READINGS|SUPPLY|MONTH|BANK|CODE|STATE|INDIA|BRANCH|NAME|DISCLAIMER|PAYMENT|AGREEMENT/i.test(i.s));

  return {
    id:'UP'+Date.now(), name:nameM?nameM.s.replace(/\s+/g,' ').trim():'Your bill',
    cno, city:city.charAt(0)+city.slice(1).toLowerCase(), kw, month, bp, days,
    imp:imp.cons, exp:exp.cons, gen:gen?gen.cons:null,
    exportOffset:adjustedExport, bankOpening, billedUnits, adjusted, totalUnits,
    payable:Math.round(payable), terms, payments:paymentHistory(items),
    facVintage:closed.v, facTable, slabs:slabTable, continuity,
    agreement:agM?agM[1]:'—', yoy:{p:0,c:totalUnits,label:month.split(' ')[0]},
    charges:{fixed:fixedUsed,energy:built.energy,wheeling:built.wheeling,fuel:built.fuel,
             duty:built.duty,other:otherUsed,current:built.total,arrears,adj:0},
    hist, _diag:diag
  };
}

module.exports = { parseMSEDCL, MONTHS_EN };
