// file anatomy: footer sections, per-block header/meta/planes, per-column stored bytes and types
const fs=require('fs'),z=require('zlib');
function anat(path){const b=fs.readFileSync(path),n=b.length,dv=new DataView(b.buffer,b.byteOffset);
 const flen=dv.getUint32(n-16,true);const fb=b.subarray(n-16-flen,n-16);let body=fb[0]===1?z.zstdDecompressSync(fb.subarray(1)):fb.subarray(1);
 const secs={};let p=0;const bv=new DataView(body.buffer,body.byteOffset,body.length);while(p<body.length){const id=bv.getUint16(p,true),len=bv.getUint32(p+4,true);secs[id]={len,pay:body.subarray(p+8,p+8+len)};p+=8+len;}
 const bt=JSON.parse(secs[2].pay.toString());const out={file:n,footerStored:flen+16,footerRaw:body.length,sections:Object.fromEntries(Object.entries(secs).map(([k,v])=>[k,v.len])),blocks:bt.length,hdr:0,meta:0,metaRaw:0,planes:0,planesRaw:0,cols:{}};
 for(const e of bt){const [off,len,,rows,kind]=e;const blk=b.subarray(off,off+len);const hl=blk.readUInt32LE(0);const h=JSON.parse(blk.subarray(4,4+hl).toString());out.hdr+=4+hl;
  if(kind!=='f'){out.other=(out.other||0)+len;continue;}
  let q=4+hl;const m=JSON.parse(z.zstdDecompressSync(blk.subarray(q,q+h.m[1])).toString());out.meta+=h.m[1];out.metaRaw+=h.m[0];q+=h.m[1];out.planes+=h.pl[1];out.planesRaw+=h.pl[0];
  m.keys.forEach((k,j)=>{const c=m.cols[j];const s=c.f.reduce((a,f)=>a+f[1],0);const r=c.f.reduce((a,f)=>a+f[0],0);const o=out.cols[k]||(out.cols[k]={stored:0,raw:0,types:{}});o.stored+=s;o.raw+=r;const t=c.t+(c.p&&c.p.t?'('+c.p.t+')':'');o.types[t]=(o.types[t]||0)+1;});}
 return out;}
module.exports=anat; if(require.main===module){console.log(JSON.stringify(anat(process.argv[2]),null,1));}
