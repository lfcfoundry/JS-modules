// size of a compact quick-look part: per number column 317 quantile points + 512 chart bins (min,max,count); per text column top 16 labels + counts + distinct
const fs=require('fs'),z=require('zlib'),M=require('../../../../modules/memory-compression/memory-compression.js');
const Zs=b=>z.zstdCompressSync(Buffer.from(b),{params:{[z.constants.ZSTD_c_compressionLevel]:3}}).length;
const mc=a=>{const p=M.pack(Float64Array.from(a),{mode:'balanced'});return p.byteLength??p.length};
(async()=>{if(M.init)await M.init();const tot={};
for(const name of process.argv.slice(2)){const js=JSON.parse(fs.readFileSync(`work/out/${name}.cols.json`));let q=0,b=0,t=0;
 for(const [k,c] of Object.entries(js)){const v=c.v;if(c.num){const nn=v.filter(x=>x!=null&&x===x).sort((a,b)=>a-b);if(!nn.length)continue;const qs=[];for(let i=0;i<=256;i++)qs.push(nn[Math.min(nn.length-1,Math.floor(i/256*(nn.length-1)))]);for(let j=0;j<60;j++)qs.push(nn[Math.floor(Math.pow(2,-(j%30)/2-6)*(nn.length-1))]);q+=mc(qs);
   const B=Math.min(512,Math.ceil(v.length/16)),per=Math.ceil(v.length/B),mn=[],mx=[],ct=[];for(let s=0;s<v.length;s+=per){let a=Infinity,bb=-Infinity,cc=0;for(let i=s;i<Math.min(v.length,s+per);i++){const x=v[i];if(x!=null&&x===x){cc++;if(x<a)a=x;if(x>bb)bb=x;}}mn.push(cc?a:NaN);mx.push(cc?bb:NaN);ct.push(cc);}b+=mc(mn)+mc(mx)+mc(ct);}
  else{const m=new Map();for(const x of v)if(x!=null)m.set(x,(m.get(x)||0)+1);const top=[...m.entries()].sort((a,b)=>b[1]-a[1]).slice(0,16);t+=Zs(JSON.stringify(top))+8;}}
 const f=JSON.parse(fs.readFileSync(`work/cs/${process.env.F}`))[name];console.log(name,'quantiles',q,'bins',b,'labels',t,'total',q+b+t,'share of clean-slate file',((q+b+t)/f.total*100).toFixed(2)+'%');}
process.exit(0)})();
