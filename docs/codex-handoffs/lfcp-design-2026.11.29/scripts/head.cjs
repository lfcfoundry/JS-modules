// size the headstart metadata: start head (schema+plan), page headers, column facts (incl. word counts), and optional ready-made sort orders
const fs=require('fs'),z=require('zlib'),M=require('../../../../modules/memory-compression/memory-compression.js');
const mc=a=>{const p=M.pack(Float64Array.from(a),{mode:'balanced'});return p.byteLength??p.length};
const zs=b=>z.zstdCompressSync(Buffer.from(b)).length;const PAGE=65536;const isN=v=>v==null||(typeof v=='number'&&v!==v);
(async()=>{if(M.init)await M.init();const F=JSON.parse(fs.readFileSync(process.env.F));
for(const name of process.argv.slice(2)){const js=JSON.parse(fs.readFileSync(`work/out/${name}.cols.json`));const K=Object.keys(js),n=js[K[0]].v.length,np=Math.ceil(n/PAGE);
 const total=F[name].total;let head=24,pages=0,facts=0,counts=0,perms=[];
 for(const k of K){const v=js[k].v;head+=Buffer.byteLength(k)+12; // name, type, unit/format, nullable, link source, scale
  const nn=v.filter(x=>!isN(x));const d=new Map();for(const x of nn)d.set(x,(d.get(x)||0)+1);
  pages+=np*(js[k].num?28:20); // rows, enc, len, check(4), nulls, distinct, sorted/ascii flags, min,max (8+8 numbers; text min/max as word codes)
  facts+=40+(js[k].num?0:8); // whole-column min,max,nulls,distinct,sorted,unique,max length, decimals
  if(!js[k].num&&d.size<n/2){const words=[...d.keys()].sort();counts+=mc(words.map(w=>d.get(w)));}
  // ready-made order: row numbers in sorted order of this column (stable), stored through memory-compression
  const idx=Array.from({length:n},(_,i)=>i);idx.sort((a,b)=>{const x=v[a],y=v[b];if(isN(x)&&isN(y))return a-b;if(isN(x))return 1;if(isN(y))return -1;return x<y?-1:x>y?1:a-b;});perms.push([k,mc(idx)]);}
 const pz=perms.map(p=>p[1]).sort((a,b)=>a-b);const pt=pz.reduce((a,b)=>a+b,0);
 console.log(`${name}: file ${total} | start head ${head} (${(head/total*100).toFixed(2)}%) | page headers ${pages} (${(pages/total*100).toFixed(2)}%) | column facts ${facts} + word counts ${counts} (${((facts+counts)/total*100).toFixed(2)}%) | one ready-made sort order median ${pz[pz.length>>1]} B = ${(pz[pz.length>>1]/n).toFixed(2)} B/row (${(pz[pz.length>>1]/total*100).toFixed(1)}%), all columns ${(pt/total*100).toFixed(0)}%`);}
process.exit(0)})();
