// reorder rows by columns from fewest to most distinct values (text order), write NAME_sorted.cols.json
const fs=require('fs');for(const name of process.argv.slice(2)){const js=JSON.parse(fs.readFileSync(`work/out/${name}.cols.json`));const K=Object.keys(js),n=js[K[0]].v.length;
const dc=K.map(k=>[k,new Set(js[k].v).size]).filter(x=>x[1]>1&&x[1]<n*0.5).sort((a,b)=>a[1]-b[1]).map(x=>x[0]);
const idx=Array.from({length:n},(_,i)=>i);const cmp=(a,b)=>{for(const k of dc){const x=js[k].v[a],y=js[k].v[b];if(x===y)continue;if(x==null)return 1;if(y==null)return -1;return x<y?-1:1;}return a-b;};idx.sort(cmp);
const out={};for(const k of K)out[k]={num:js[k].num,v:idx.map(i=>js[k].v[i])};fs.writeFileSync(`work/out/${name}_sorted.cols.json`,JSON.stringify(out));console.log(name,'sorted by',dc.length,'columns');}
