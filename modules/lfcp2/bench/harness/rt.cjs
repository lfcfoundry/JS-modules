// Pass/fail round trip of a build on the held-out slices (no timing).
const fs=require('fs'),vm=require('vm');vm.runInThisContext('(function(module){'+fs.readFileSync(process.argv[2],'utf8')+'\n})(undefined)');
function load(nm){const ab=fs.readFileSync(nm+'.cols');const hl=ab.readUInt32LE(0);const h=JSON.parse(ab.subarray(4,4+hl));const b0=(4+hl+7)&~7;const cols={};
 for(const c of h.cols){const s=ab.subarray(b0+c.off,b0+c.off+c.len);cols[c.name]=c.kind==='num'?new Float64Array(s.buffer.slice(s.byteOffset,s.byteOffset+s.length)):JSON.parse(s);}return cols;}
const same=(x,y)=>x===y||((x==null||x!==x)&&(y==null||y!==y))||Object.is(x,y);
(async()=>{const C=globalThis.LFCP_CODEC;await C.init();let bad=0;for(const s of ['sec_num','sec_pre','ecom','sba']){const cols=load(s);const f=await C.write(cols);const back=await C.readAll(f);
 for(const k in cols){const a=cols[k],b=back[k];let ok=a.length===b.length;for(let i=0;ok&&i<a.length;i++)if(!same(a[i],b[i])){ok=false;console.log('BAD',s,k,i,a[i],b[i]);}
  const one=await C.readOne(f,k);for(let i=0;ok&&i<a.length;i++)if(!same(a[i],one[i])){ok=false;console.log('BAD one',s,k,i);}if(!ok)bad++;}}
 console.log(bad?'FAIL '+bad+' columns':'PASS all columns, all slices');process.exit(bad?1:0);})();
