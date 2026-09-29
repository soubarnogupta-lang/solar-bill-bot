const { state } = require('./state.js');
const { $, show } = require('./dom.js');
const { L } = require('../copy/index.js');
const FAIL_COPY = require('../copy/fail.js');
const { extractItems } = require('../parsers/extract.js');
const { parseFromItems } = require('../parsers/index.js');
const { render } = require('./render.js');

function setLang(l){state.LANG=l;$('lang-en').ariaPressed=l==='en';$('lang-hi').ariaPressed=l==='hi';paintStatic();if(state.CUR)render()}
function setView(v){state.VIEW=v;$('v-cust').ariaPressed=v==='cust';$('v-agent').ariaPressed=v==='agent';
  $('screen-result').className='shell'+(v==='agent'?' agent':'');if(state.CUR)render()}

function paintStatic(){
  const l=L[state.LANG];
  $('u-h1').textContent=l.h1; $('u-lede').textContent=l.lede;
  $('u-drop-t').textContent=l.dropt; $('u-formats').textContent=l.formats;
  $('u-privacy').textContent=l.privacy;
  $('proc-statust').textContent=l.p0;
  $('pr-gen-l').textContent=l.revGen; $('pr-exp-l').textContent=l.revExp;
  $('pr-self-l').textContent=l.revSelf; $('pr-imp-l').textContent=l.revImp;
  $('p-bill').textContent=l.bill;
}

/* ---- upload ---- */
const OK_EXT=/\.pdf$/i, MAX=10*1024*1024;
function validate(files){
  if(!files.length) return 'No file selected.';
  if(files.length>4) return 'Please send up to 4 pages at a time.';
  for(const f of files){
    if(!OK_EXT.test(f.name)) return `“${f.name}” isn’t a PDF. Upload the bill MSEDCL emails you, or the copy you download from mahadiscom.in.`;
    if(f.size>MAX) return `“${f.name}” is larger than 10 MB. Download the bill again from mahadiscom.in — that copy is well under the limit.`;
  }
  return null;
}

/* ---- animated reveal: the processing screen shows the bill's own
   Generation/Export/Self-consumption/Import numbers counting up as
   they're actually read, instead of generic "reading… checking…" text.
   Runs only once the real numbers are known (parsing is fast), so
   nothing shown here is ever a placeholder or a guess. ---- */
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function countUp(el,target,duration){
  return new Promise(resolve=>{
    let settled=false;
    /* Browsers pause requestAnimationFrame entirely while a tab is in the
       background. Since this promise is what advances the screen, letting
       the animation alone resolve it means a bill processed in a
       background tab hangs on the spinner forever — a timer has to be
       what guarantees completion, with the animation purely cosmetic. */
    const done=()=>{ if(settled) return; settled=true;
      el.textContent=Math.round(target).toLocaleString('en-IN'); resolve(); };
    if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches){ done(); return; }
    setTimeout(done,duration+80);
    const start=performance.now();
    (function tick(now){
      if(settled) return;
      const p=Math.min(1,(now-start)/duration), eased=1-Math.pow(1-p,3);
      el.textContent=Math.round(target*eased).toLocaleString('en-IN');
      if(p<1) requestAnimationFrame(tick); else done();
    })(start);
  });
}
async function revealRow(id,value){
  $(id).classList.add('on');
  await countUp($(id+'-v'),value,550);
}
function resetProc(){
  $('proc-statust').textContent=L[state.LANG].p0;
  ['pr-gen','pr-exp','pr-self','pr-imp'].forEach(id=>{
    $(id).classList.remove('on'); $(id).style.display='';
    $(id+'-v').textContent='0';
  });
}
async function revealBill(bill){
  const l=L[state.LANG], hasGen=bill.gen!=null && bill.gen>0;
  if(!hasGen){ $('pr-gen').style.display='none'; $('pr-self').style.display='none'; }
  $('proc-statust').textContent=l.p1;
  if(hasGen){
    await revealRow('pr-gen',bill.gen); await wait(140);
    await revealRow('pr-exp',bill.exp); await wait(140);
    await revealRow('pr-self',Math.max(0,bill.gen-bill.exp)); await wait(140);
  } else {
    await revealRow('pr-exp',bill.exp); await wait(140);
  }
  $('proc-statust').textContent=l.p2;
  await revealRow('pr-imp',bill.imp);
  await wait(320);
}

async function handleFiles(list){
  const files=[...list], err=validate(files), box=$('drop-err');
  if(err){box.textContent=err;box.classList.add('on');return}
  box.classList.remove('on');

  show('screen-proc');
  resetProc();

  try{
    const pdf=files.find(f=>/\.pdf$/i.test(f.name));
    if(!pdf) throw {code:'NOT_A_PDF'};
    const items=await extractItems(pdf);
    const bill=parseFromItems(items);
    await revealBill(bill);
    state.CUR=bill; render(); show('screen-result');
  }catch(e){
    console.warn('parse failed',e);
    await wait(900);
    showFail(e);
  }
}

function showFail(e){
  const code=(e&&e.code)||'UNKNOWN', c=FAIL_COPY[code]||FAIL_COPY.UNKNOWN;
  $('f-h2').textContent=c[0]; $('f-why').innerHTML=c[1];
  $('f-diag').textContent=JSON.stringify({code, ...(e&&e.diag?{read:e.diag}:{}),
    message:e&&e.message?e.message:undefined}, null, 2);
  show('screen-fail');
}

function backToUpload(){ $('drop-err').classList.remove('on'); show('screen-upload'); }

(function wireDrop(){
  const d=$('drop'), f=$('file');
  d.addEventListener('click',()=>f.click());
  d.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();f.click()}});
  f.addEventListener('change',e=>handleFiles(e.target.files));
  ['dragenter','dragover'].forEach(ev=>d.addEventListener(ev,e=>{e.preventDefault();d.classList.add('over')}));
  ['dragleave','drop'].forEach(ev=>d.addEventListener(ev,e=>{e.preventDefault();d.classList.remove('over')}));
  d.addEventListener('drop',e=>handleFiles(e.dataTransfer.files));
})();

paintStatic();
show('screen-upload');
