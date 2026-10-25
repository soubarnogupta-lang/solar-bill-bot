const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const mLabel=s=>{const [y,m]=s.split('-');return MON[+m-1]+' '+y.slice(2)};
/* "18-02-2025" -> "18 Feb 2025". Payment dates are shown to customers, and
   a bare DD-MM-YYYY is ambiguous to anyone used to month-first dates. */
const niceDate=s=>{const m=/^(\d{2})-(\d{2})-(\d{4})$/.exec(s||''); return m?`${+m[1]} ${MON[+m[2]-1]} ${m[3]}`:(s||'')};
const inr0=v=>v==null?'—':Math.round(v).toLocaleString('en-IN');

module.exports = { MON, mLabel, niceDate, inr0 };
