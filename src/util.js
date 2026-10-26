const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/* Month names per language. The bill object always stores months in the
   English short form (fixtures assert on it), so these are display-only —
   nothing downstream parses what comes out of here. Without them a
   Marathi letter reads "26 May 2026", which is neither language. */
const MON_L={
  en:MON,
  hi:['जन','फ़र','मार्च','अप्रैल','मई','जून','जुलाई','अग','सित','अक्तू','नव','दिस'],
  mr:['जाने','फेब्रु','मार्च','एप्रिल','मे','जून','जुलै','ऑग','सप्टें','ऑक्टो','नोव्हें','डिसें'],
};
const monNames=lang=>MON_L[lang]||MON;
/* "2026-07" -> "Jul 26" / "जुलै 26" */
const mLabel=(s,lang)=>{const [y,m]=String(s).split('-'); return monNames(lang)[+m-1]+' '+y.slice(2)};
/* "18-02-2025" -> "18 Feb 2025" / "18 फेब्रु 2025". Payment dates are shown
   to customers, and a bare DD-MM-YYYY is ambiguous to anyone used to
   month-first dates. */
const niceDate=(s,lang)=>{const m=/^(\d{2})-(\d{2})-(\d{4})$/.exec(s||''); return m?`${+m[1]} ${monNames(lang)[+m[2]-1]} ${m[3]}`:(s||'')};
/* "Jun 2026" -> "जून 2026" */
const monthYear=(s,lang)=>{const [mon,yr]=String(s||'').split(' '); const i=MON.indexOf(mon); return i<0?String(s||''):monNames(lang)[i]+' '+yr};
const inr0=v=>v==null?'—':Math.round(v).toLocaleString('en-IN');

module.exports = { MON, mLabel, niceDate, monthYear, inr0 };
