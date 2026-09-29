const { state } = require('./state.js');

const $=id=>document.getElementById(id);
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const inr2=n=>'₹'+n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const T=(o,k)=>o[(state.LANG==='hi'?'hi':'en')+(k?'_'+k:'')];

function show(screen){
  ['screen-upload','screen-proc','screen-fail','screen-result'].forEach(s=>$(s).hidden = s!==screen);
  $('seg-view').style.display = screen==='screen-result' ? 'flex' : 'none';
  window.scrollTo(0,0);
}

module.exports = { $, inr, inr2, T, show };
