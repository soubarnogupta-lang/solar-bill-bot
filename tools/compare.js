/* What changed between two snapshots, by field.
     node tools/compare.js <before.json> <after.json> [folder name to list]
   Other DISCOMs must show no lines unless the change was intended. */
const path=require('path');const [,,A,B,LIST]=process.argv;const a=require(path.resolve(A)),b=require(path.resolve(B));const d={};
for(const k in a){if(!b[k]){console.log('MISSING',k);continue}if(a[k].err!==b[k].err)console.log('ERR CHANGED',k,a[k].err,b[k].err);
  for(const t of ['bill','dx','delta','conf','en','hi','mr']){const x=a[k][t],y=b[k][t];if(JSON.stringify(x)===JSON.stringify(y))continue;
    if(x&&typeof x=='object')for(const q in {...x,...y}){if(JSON.stringify(x[q])!==JSON.stringify(y[q])){const K=k.split('/')[0]+' '+t+'.'+q;(d[K]=d[K]||[]).push(k)}}else console.log('CHANGED',k,t,x,y)}}
for(const k in d)console.log('diff',k,d[k].length,d[k][0]);
for(const k in b)if(LIST&&k.startsWith(LIST+'/'))console.log(k,b[k].err?b[k].err+' '+JSON.stringify(b[k].diag||'').slice(0,200):b[k].dx+' d='+b[k].delta+' '+b[k].conf);
