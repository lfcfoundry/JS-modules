const fs=require('fs'),vm=require('vm');vm.runInThisContext(fs.readFileSync('lfcp2re.js','utf8'));
function load(nm){const ab=fs.readFileSync(nm+'.cols');const hl=ab.readUInt32LE(0);const h=JSON.parse(ab.subarray(4,4+hl));const b0=(4+hl+7)&~7;const cols={};
 for(const c of h.cols){const s=ab.subarray(b0+c.off,b0+c.off+c.len);cols[c.name]=c.kind==='num'?new Float64Array(s.buffer.slice(s.byteOffset,s.byteOffset+s.length)):JSON.parse(s);}return cols;}
const same=(x,y)=>x===y||((x==null||x!==x)&&(y==null||y!==y));
(async()=>{const C=LFCP_CODEC;await C.init();for(const s of ['sec_num','ecom','sba']){const c=load(s);const f1=await C.write(c);const f2=await C.write(c);const b=await C.readAll(f2);let bad=0;for(const k in c)for(let i=0;i<c[k].length;i++)if(!same(c[k][i],b[k][i])){bad++;break;}console.log(s,f1.length,f2.length,bad?'FAIL':'PASS');}process.exit(0)})();
