const L=require('../../../../modules/lfc-pack/lfc-pack.js'),fs=require('fs');
const OUT='work/out';
(async()=>{await L.init();const res={};
for(const name of process.argv.slice(2)){
  const js=JSON.parse(fs.readFileSync(`${OUT}/${name}.cols.json`));const cols={};
  for(const [k,c] of Object.entries(js)){ if(c.num){cols[k]=Float64Array.from(c.v,x=>x==null?NaN:x);} else cols[k]=c.v; }
  const f=await L.packBlock(cols,{}); fs.writeFileSync(`${OUT}/${name}.lfc`,f);
  const st=L.stats(f); const per={}; let blocks=st.length, metaPlanes=0;
  for(const b of st){ if(!b.keys) continue; for(const k of b.keys){ const key=k.key??k.k??k.name; const sz=k.stored??k.bytes??k.size; per[key]=(per[key]||0)+(sz||0);} }
  const nf=await L.packBlock(cols,{summary:false}); 
  res[name]={size:f.length,blocks,per,sample:st[0]&&st[0].keys&&st[0].keys.slice(0,2),noSummary:nf.length};
  console.log(name,'lfc',f.length,'blocks',blocks,'no-summary',nf.length);
}
fs.writeFileSync(`${OUT}/lfc.json`,JSON.stringify(res,null,1));process.exit(0)})();
