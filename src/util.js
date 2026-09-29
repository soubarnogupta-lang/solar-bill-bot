const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const mLabel=s=>{const [y,m]=s.split('-');return MON[+m-1]+' '+y.slice(2)};

module.exports = { MON, mLabel };
