/* Print rendered sections of one bill as plain text, to read by eye.
     node tools/read.js <snapshot.json> <part-of-name> <en|hi|mr> [ids]
   Useful ids: amount ledger dx chg ladder recon pay prov qa wu-body talk */
const o=require(require('path').resolve(process.argv[2]));const [,,,f,l,...ids]=process.argv;const t=s=>s.replace(/<\/(tr|div|p|h3|details|summary|li)>/g,'\n').replace(/<\/(td|th|span)>/g,' | ').replace(/<[^>]+>/g,'').replace(/[ |]*\n[\n |]*/g,'\n').replace(/\| +\|/g,'|');
const x=o[Object.keys(o).find(k=>k.includes(f))][l];for(const i of ids.length?ids:['amount','ledger','dx','chg','ladder','recon','pay','prov','qa','wu-body'])console.log('--'+i+'\n'+t(x[i]||'(empty)').trim());
