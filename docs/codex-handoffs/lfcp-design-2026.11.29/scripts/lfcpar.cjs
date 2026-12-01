const L=require('../../../../modules/lfc-pack/lfc-pack.js'),fs=require('fs'),anat=require('./anat.cjs');
const OUT='work/out';
(async()=>{await L.init();
for(const name of process.argv.slice(2)){
  const js=JSON.parse(fs.readFileSync(`${OUT}/${name}.cols.json`));const cols={};
  for(const [k,c] of Object.entries(js)){ cols[k]=c.num?Float64Array.from(c.v,x=>x==null?NaN:x):c.v; }
  let f; try{ f=await L.packColumnsParallel(cols,{}); }catch(e){console.log('par err',e.message);continue;}
  fs.writeFileSync(`${OUT}/${name}.par.lfc`,f);let a=null;try{a=anat(`${OUT}/${name}.par.lfc`);}catch(e){/* format 2 file: anat.cjs reads format 1 only */}
  console.log(name,'packColumnsParallel',f.length,a?('footer '+a.footerStored+' sections '+JSON.stringify(a.sections)):'(format 2)');
}process.exit(0)})();
