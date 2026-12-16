const { state } = require('./state.js');

const $=id=>document.getElementById(id);
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const inr2=n=>'₹'+n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
/* Falls back to English per-field, not per-object: a rule that has Marathi
   for its body but not its title should show the Marathi it has rather
   than reverting both. Keeps a half-translated string visible instead of
   silently blank. */
const LANGS=['en','hi','mr'];
/* Inline three-way pick for strings built in the renderer rather than held
   in the copy files. English is the fallback, so a language missing one
   string shows English there instead of blank. */
const P=(en,hi,mr)=>state.LANG==='mr'?(mr??en):state.LANG==='hi'?(hi??en):en;
const T=(o,k)=>{
  const suffix=k?'_'+k:'';
  return o[state.LANG+suffix] ?? o['en'+suffix];
};

/* Every screen must be listed here, or show() leaves it hidden and the
   app goes blank rather than erroring — which is exactly what happened
   when screen-gen was added and not registered. */
const SCREENS=['screen-upload','screen-proc','screen-gen','screen-fail','screen-result'];
function show(screen){
  if(SCREENS.indexOf(screen)<0) throw new Error('show(): unknown screen '+screen);
  SCREENS.forEach(s=>$(s).hidden = s!==screen);
  $('seg-view').style.display = screen==='screen-result' ? 'flex' : 'none';
  window.scrollTo(0,0);
}

module.exports = { $, inr, inr2, T, show, SCREENS, LANGS, P };
