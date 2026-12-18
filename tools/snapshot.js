/* Render every bill through the BUILT bundle (run `node build.js` first)
   in all three languages, with a stub DOM, and save the result.

     node tools/snapshot.js <out.json> <folder> [more folders]

   Take one before a change and one after, then tools/compare.js.
   Output contains customer details: write it under E-Bills/ (ignored). */
const fs=require('fs'),path=require('path'),vm=require('vm');const P=path.join(__dirname,'..'),OUT=process.argv[2],DIRS=process.argv.slice(3);
const log=console.log;console.log=()=>{};console.warn=()=>{};
const pdfjs=require(P+'/node_modules/pdfjs-dist/legacy/build/pdf.js');pdfjs.GlobalWorkerOptions.workerSrc=require.resolve(P+'/node_modules/pdfjs-dist/legacy/build/pdf.worker.js');
const {extractItems}=require(P+'/src/parsers/extract.js');
const html=fs.readFileSync(P+'/dist/index.html','utf8');const js=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).sort((a,b)=>b.length-a.length)[0];
const els={};const mk=id=>({id,style:{},classList:{add(){},remove(){}},addEventListener(){},textContent:'',innerHTML:'',value:'',focus(){}});
const document={getElementById:id=>els[id]||(els[id]=mk(id)),querySelectorAll:()=>[],createElement:()=>mk('x'),body:mk('b')};
const ctx=vm.createContext({document,window:{scrollTo(){}},localStorage:{getItem:()=>null,setItem(){}},setTimeout:()=>0,console,navigator:{},performance,fetch:async()=>({}),Date,Math});ctx.window.document=document;
vm.runInContext(js,ctx);
(async()=>{const out={};for(const d of DIRS)for(const f of fs.readdirSync(d).filter(f=>/\.pdf$/i.test(f))){const key=path.basename(d)+'/'+f;
 try{const items=await extractItems(new Uint8Array(fs.readFileSync(path.join(d,f))),pdfjs);ctx.__i=items;vm.runInContext('state.CUR=parseFromItems(__i);state.CUR.id=0;state.VIEW="agent"',ctx);
  const b=vm.runInContext('state.CUR',ctx);out[key]={bill:JSON.parse(JSON.stringify(b)),dx:vm.runInContext('analyse(state.CUR).dx.map(d=>d.id).join()',ctx),delta:vm.runInContext('analyse(state.CUR).delta',ctx),conf:vm.runInContext('analyse(state.CUR).confidence',ctx)};
  for(const l of ['en','hi','mr']){for(const k in els)els[k].innerHTML=els[k].textContent='',els[k].style={};vm.runInContext(`state.LANG='${l}';render()`,ctx);out[key][l]=Object.fromEntries(Object.entries(els).filter(([k,e])=>e.innerHTML||e.textContent||e.style.display).map(([k,e])=>[k,(e.style.display==='none'?'[HIDDEN] ':'')+(e.innerHTML||e.textContent)]))}
 }catch(e){out[key]={err:e.code||String(e&&e.stack||e),diag:e.diag}}}
fs.writeFileSync(OUT,JSON.stringify(out,null,1));const v=Object.values(out);log(v.length,'bills',v.filter(x=>x.err).length,'rejected');})();
