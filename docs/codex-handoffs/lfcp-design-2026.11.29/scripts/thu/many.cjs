// Copyright (c) 2026 LFC Foundry. MIT License
const fs=require('fs');const L=require(process.env.LIB||'../../../../../modules/lfc-pack/lfc-pack.js');
(async()=>{await L.init();const js=JSON.parse(fs.readFileSync('work/out/ecom.cols.json'));
const mk=()=>{const c={};for(const [k,v] of Object.entries(js))c[k]=v.num?Float64Array.from(v.v,x=>x==null?NaN:x):v.v.slice();return c};
const base=(await L.packColumnsParallel(mk(),{})).length;let seed=7;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x80000000};
for(const k of Object.keys(js)){for(const N of [10,100]){const c=mk(),n=c[k].length;for(let j=0;j<N;j++){c[k][(rnd()*n)|0]=c[k][(rnd()*n)|0];}
 const s=(await L.packColumnsParallel(c,{})).length;console.log(k,N,'copies of other rows',s-base);}}
process.exit(0)})();
