const fs=require('fs'),vm=require('vm');process.chdir('/tmp/claude-0/l2/h');vm.runInThisContext('(function(module){'+fs.readFileSync('lfcp2.js','utf8')+'\n})(undefined)');
const same=(x,y)=>x===y||((x==null||x!==x)&&(y==null||y!==y));
function load(nm){const ab=fs.readFileSync(nm+'.cols');const hl=ab.readUInt32LE(0);const h=JSON.parse(ab.subarray(4,4+hl));const b0=(4+hl+7)&~7;const cols={};
 for(const c of h.cols){const s=ab.subarray(b0+c.off,b0+c.off+c.len);cols[c.name]=c.kind==='num'?new Float64Array(s.buffer.slice(s.byteOffset,s.byteOffset+s.length)):JSON.parse(s);}return cols;}
(async()=>{const C=Lfcp2Core;await C.init();let bad=0,cut=0;for(const nm of ['sec_num','ecom','sba']){const cols=load(nm);const f=C.pack(cols,{pairs:true}),h=C.open(f),n=h.rows;
 for(const [a,b] of [[0,50],[65530,65545],[n-20,n],[100,100],[0,n]]){for(const k in cols){const r=C.readRows(f,k,a,b,h);if(r.length!==Math.max(0,Math.min(n,b)-Math.max(0,a))){bad++;console.log('len',nm,k,a,b);continue;}for(let i=0;i<r.length;i++)if(!same(r[i],cols[k][a+i])){bad++;console.log('bad',nm,k,a,b,i,r[i],cols[k][a+i]);break;}}}}
 console.log(bad?'FAIL '+bad:'PASS readRows on all slices');})();
