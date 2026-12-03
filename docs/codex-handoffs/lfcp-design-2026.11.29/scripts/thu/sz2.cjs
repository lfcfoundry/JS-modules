// Copyright (c) 2026 LFC Foundry. MIT License
// Setup: cp ../../../../../modules/lfc-pack/lfc-pack.js scripts/thu/L3.js && sed 's/PAGE = 65536, LEVEL = 3,/PAGE = 65536, LEVEL = 19,/' scripts/thu/L3.js > scripts/thu/L19.js ; run from the handoff folder: LVS=L3,L19 node scripts/thu/sz2.cjs ecom wiki
const fs=require('fs');const OUT='work/out';
const R=JSON.parse(fs.readFileSync(OUT+'/rivals.json'));
(async()=>{const res={};for(const lv of (process.env.LVS||'L3,L19').split(',')){const L=require(process.env.LIB||'../../../../../modules/lfc-pack/lfc-pack.js');await L.init();
for(const name of process.argv.slice(2)){const js=JSON.parse(fs.readFileSync(`${OUT}/${name}.cols.json`));const cols={};
 for(const [k,c] of Object.entries(js)) cols[k]=c.num?Float64Array.from(c.v,x=>x==null?NaN:x):c.v;
 for(const idle of [false,true]){const t=Date.now();const f=await L.packColumnsParallel(cols,{pairs:idle,templates:idle,workers:0});
  // round trip
  const back=L.unpackColumns(f)[0].cols;let bad=0;for(const k in cols){const a=cols[k],b=back[k];for(let i=0;i<a.length;i++){const x=a[i],y=b[i];if(!(x===y||(x!==x&&y!==y)||(x==null&&(y==null||y!==y))))bad++;}}
  res[`${name}|${lv}|${idle?'idle':'save'}`]=f.length;console.log(name,lv,idle?'idle':'save',f.length,'bad',bad,'pq3',R[name].pqn||R[name].parquet,'pq19',R[name].pq19||'-',(Date.now()-t)+'ms node');}
}}fs.writeFileSync('sizes-'+(process.env.LVS||'all')+'.json',JSON.stringify(res,null,1));process.exit(0)})();
