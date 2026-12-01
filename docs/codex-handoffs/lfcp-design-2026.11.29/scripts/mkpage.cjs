const fs=require('fs');const O='work/out/';
const lib=fs.readFileSync('../../../modules/lfc-pack/lfc-pack.js','utf8');
const sets={ecom:['UnitPrice','Description'],sec_num:['value','tag'],sba:['face_value_of_loan','recipient_name']};
const files={};for(const [n,ks] of Object.entries(sets)){files[n]={D:fs.readFileSync(O+n+'.lfc').toString('base64'),S:fs.readFileSync(O+n+'.par.lfc').toString('base64'),ks};}
const page=`<!doctype html><meta charset=utf-8><script>${lib.replace(/<\/script/gi,'<\\/script')}</script><script>
const F=${JSON.stringify(files)};
function b(s){const x=atob(s),u=new Uint8Array(x.length);for(let i=0;i<x.length;i++)u[i]=x.charCodeAt(i);return u}
const med=a=>{a=a.slice().sort((x,y)=>x-y);return a[a.length>>1]};
async function T(fn,n){const t=[];for(let i=0;i<n;i++){const s=performance.now();await fn();t.push(performance.now()-s)}return t}
(async()=>{const out={ua:navigator.userAgent,res:{}};try{await LfcPack.init();
for(const [n,f] of Object.entries(F)){const D=b(f.D),S=b(f.S);const r=out.res[n]={};
 // warm
 for(const x of [D,S]){LfcPack.open(x);await LfcPack.unpackColumns(x,{keys:[f.ks[0]]});}
 const acc={};const add=(k,v)=>(acc[k]=acc[k]||[]).push(...v);
 for(let round=0;round<3;round++){ for(const [tag,x] of round%2?[['S',S],['D',D]]:[['D',D],['S',S]]){
   add('open_'+tag,await T(()=>LfcPack.open(x),7));
   add('num1_'+tag,await T(()=>LfcPack.unpackColumns(x,{keys:[f.ks[0]]}),3));
   add('txt1_'+tag,await T(()=>LfcPack.unpackColumns(x,{keys:[f.ks[1]]}),3));
   add('all_'+tag,await T(()=>LfcPack.unpackColumns(x),2));
 }}
 if(LfcPack.summary) add('summary_S',await T(()=>LfcPack.summary(S),9));
 for(const k in acc) r[k]=+med(acc[k]).toFixed(2);
}}catch(e){out.err=String(e&&e.stack||e)}
fetch('/',{method:'POST',body:JSON.stringify(out)});})();
</script>`;
fs.writeFileSync('work/bp/open.html',page);console.log('page bytes',page.length);
