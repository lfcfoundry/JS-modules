// shred JSON rows: skeleton per row (shape with typed holes) -> shape dictionary + shape codes; leaves -> one column per path; then reuse proto4's column encoders via a .cols.json
const fs=require('fs');const name=process.argv[3];const lines=fs.readFileSync(process.argv[2],'utf8').split('\n').filter(l=>l.trim());
const cols={},shapes=new Map(),codes=[];
lines.forEach((l,r)=>{const leaves=[];const sk=(v,p)=>{if(v===null)return 'null';if(Array.isArray(v))return '['+v.map((x,i)=>sk(x,p+'['+i+']')).join(',')+']';if(typeof v==='object')return '{'+Object.keys(v).map(k=>JSON.stringify(k)+':'+sk(v[k],p+'.'+k)).join(',')+'}';leaves.push([p,v]);return typeof v==='number'?'#':typeof v==='string'?'$':'?';};
  const s=sk(JSON.parse(l),'');let c=shapes.get(s);if(c===undefined){c=shapes.size;shapes.set(s,c);}codes.push(c);
  for(const [p,v] of leaves){let col=cols[p];if(!col)col=cols[p]={num:true,v:new Array(lines.length).fill(null)};col.v[r]=v;if(typeof v!=='number')col.num=false;}});
const out={'$shape':{num:true,v:codes}};for(const [p,c] of Object.entries(cols)){out[p]={num:c.num,v:c.num?c.v:c.v.map(x=>x==null?null:String(x))};}
fs.writeFileSync(`work/out/${name}.cols.json`,JSON.stringify(out));
const shapeText=[...shapes.keys()].join('\n');fs.writeFileSync(`work/out/${name}.shapes.txt`,shapeText);
console.log(name,'rows',lines.length,'paths',Object.keys(cols).length,'shapes',shapes.size,'shape text bytes',shapeText.length,'zstd',require('zlib').zstdCompressSync(Buffer.from(shapeText)).length);
