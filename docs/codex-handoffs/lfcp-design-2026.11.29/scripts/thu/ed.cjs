// Copyright (c) 2026 LFC Foundry. MIT License
// edit-in-place measurement on lfc-pack format 2 (real edit code). Sizes only; no Node times quoted.
const fs=require('fs');const OUT='work/out';const L=require(process.env.LIB||'../../../../../modules/lfc-pack/lfc-pack.js');
let seed=12345;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x80000000};
(async()=>{await L.init();const T=L.tables;const res=[];
for(const name of process.argv[2].split(',')){
 const js=JSON.parse(fs.readFileSync(`${OUT}/${name}.cols.json`));const cols={};
 for(const [k,c] of Object.entries(js)) cols[k]=c.num?Float64Array.from(c.v,x=>x==null?NaN:x):c.v.slice();
 const K=Object.keys(cols),n=cols[K[0]].length,cells=n*K.length;
 for(const [share,saves] of [[0.001,10],[0.01,30],[0.1,100]]){
  seed=12345;const cur={};for(const k of K)cur[k]=cols[k].slice();
  let f=await L.packColumnsParallel(cur,{});const fresh0=f.length;const trace=[];let written=0,repacks=0;
  const per=Math.max(1,Math.round(cells*share/saves));
  for(let s=0;s<saves;s++){const e=T.edit(f);
   for(let j=0;j<per;j++){const k=K[(rnd()*K.length)|0],r=(rnd()*n)|0,col=cur[k],num=col instanceof Float64Array;
    let v;const src=col[(rnd()*n)|0];
    if(rnd()<0.7) v=src; else if(num) v=(src===src?Math.round(src*(1+rnd()*0.1)*100)/100:Math.round(rnd()*1000)); else v=(src==null?'x':src)+' '+((rnd()*1000)|0);
    if(num&&v!==v) v=null; e.set(k,r,v); col[r]=v===null?(num?NaN:null):v;}
   let f2=e.save();written+=e.head()+(f2.length-e.kept());
   if(e.needsRepack()){f2=T.edit(f2).save({compact:true});repacks++;written+=f2.length;}
   f=f2;trace.push([f.length,T.edit(f).dead()]);}
  // round trip
  const back=L.unpackColumns(f)[0].cols;let bad=0;for(const k of K){const a=cur[k],b=back[k];for(let i=0;i<n;i++){const x=a[i],y=b[i];if(!(x===y||(x!==x&&y!==y)||(x==null&&(y==null||y!==y))))bad++;}}
  const compact=T.edit(f).save({compact:true}).length;const fresh=(await L.packColumnsParallel(cur,{})).length;
  const r={name,share,saves,perSave:per,start:fresh0,end:f.length,maxSize:Math.max(...trace.map(t=>t[0])),endDead:trace[trace.length-1][1],repacks,avgWritten:Math.round(written/saves),compact,fresh,bad};
  res.push(r);console.log(JSON.stringify(r));}
}fs.writeFileSync('edit-'+process.argv[2].replace(/,/g,'+')+'.json',JSON.stringify(res,null,1));process.exit(0)})();
