// clean-slate prototype v2: real encode + decode for every chosen piece (round trip checked), shared column dictionaries, links between columns
const fs=require('fs'),z=require('zlib'),M=require('../../../../modules/memory-compression/memory-compression.js');
const INDEX_MAP=process.env.INDEX_BYTES_JSON?JSON.parse(fs.readFileSync(process.env.INDEX_BYTES_JSON,'utf8')):null;
const LV=+process.env.LV||3,PAGE=65536,FD=process.env.FD!=='0',EXC=+(process.env.EXC||0.01);
const PAIR_SAMPLE=Math.max(1,Math.floor(+process.env.PAIR_SAMPLE||4096));
const PAIR_CANDIDATES=process.env.PAIR_CANDIDATES==='all'?'all':Math.max(1,Math.floor(+process.env.PAIR_CANDIDATES||6));
const Z=b=>z.zstdCompressSync(b,{params:{[z.constants.ZSTD_c_compressionLevel]:LV}}),U=b=>z.zstdDecompressSync(b);
const te=new TextEncoder(),td=new TextDecoder();
const isN=v=>v==null||(typeof v=='number'&&v!==v);
function vint(a){const o=[];for(let v of a){while(v>=128){o.push((v&127)|128);v=Math.floor(v/128);}o.push(v);}return Buffer.from(o);}
function unvint(b,n){const o=new Array(n);let p=0;for(let i=0;i<n;i++){let v=0,m=1,x;do{x=b[p++];v+=(x&127)*m;m*=128}while(x&128);o[i]=v;}return o;}
function cb(c,k){const w=k<=256?1:k<=65536?2:4;const b=Buffer.alloc(c.length*w);for(let i=0;i<c.length;i++){if(w==1)b[i]=c[i];else if(w==2)b.writeUInt16LE(c[i],i*2);else b.writeUInt32LE(c[i],i*4);}return b;}
function uncb(b,n,k){const w=k<=256?1:k<=65536?2:4,o=new Array(n);for(let i=0;i<n;i++)o[i]=w==1?b[i]:w==2?b.readUInt16LE(i*2):b.readUInt32LE(i*4);return o;}
const piece=b=>({b:Z(b),n:b.length});const size=ps=>ps.reduce((s,p)=>s+p.b.length+4,0);
// ---- null map
function encNulls(v){if(!v.some(isN))return null;const b=Buffer.alloc((v.length+7)>>3);v.forEach((x,i)=>{if(isN(x))b[i>>3]|=1<<(i&7)});return piece(b);}
function decNulls(p,n){if(!p)return null;const b=U(p.b);return i=>(b[i>>3]>>(i&7))&1;}
// ---- text encodings over non-null strings
function strList(ss){const bs=ss.map(s=>te.encode(s));return [piece(vint(bs.map(b=>b.length))),piece(Buffer.concat(bs))];}
function unStrList(ps,n){const l=unvint(U(ps[0].b),n),c=U(ps[1].b),o=new Array(n);let p=0;for(let i=0;i<n;i++){o[i]=td.decode(c.subarray(p,p+l[i]));p+=l[i];}return o;}
function frontList(ss){const pre=[],suf=[],sb=[];let prev=Buffer.alloc(0);for(const s of ss){const b=Buffer.from(te.encode(s));let p=0;while(p<prev.length&&p<b.length&&prev[p]===b[p])p++;pre.push(p);suf.push(b.length-p);sb.push(b.subarray(p));prev=b;}return [piece(vint(pre)),piece(vint(suf)),piece(Buffer.concat(sb))];}
function unFront(ps,n){const pre=unvint(U(ps[0].b),n),suf=unvint(U(ps[1].b),n),c=U(ps[2].b),o=[];let prev=Buffer.alloc(0),p=0;for(let i=0;i<n;i++){const b=Buffer.concat([prev.subarray(0,pre[i]),c.subarray(p,p+suf[i])]);p+=suf[i];o.push(td.decode(b));prev=b;}return o;}
const cmpB=(a,b)=>Buffer.compare(Buffer.from(te.encode(a)),Buffer.from(te.encode(b)));
function encText(v){const nn=v.filter(x=>!isN(x)),nul=encNulls(v),c=[];
  c.push({how:'plain',ps:strList(nn)});
  const m=new Map();const codes=nn.map(s=>{let k=m.get(s);if(k===undefined){k=m.size;m.set(s,k)}return k});
  if(process.env.STREAM==='1'&&m.size<nn.length*0.9){const ks=[...m.keys()];const ps=[];let seen=0;
    for(let s0=0;s0<codes.length;s0+=PAGE){const pc=codes.slice(s0,s0+PAGE);let mx=seen;for(const x of pc)if(x+1>mx)mx=x+1;const nw=ks.slice(seen,mx).map((w,i)=>[w,seen+i]).sort((a,b)=>cmpB(a[0],b[0]));const loc=new Map(nw.map(([w,g],i)=>[g,seen+i]));const remap=x=>x>=seen?loc.get(x):x;ps.push(...frontList(nw.map(x=>x[0])),piece(cb(pc.map(remap),ks.length)));for(let q=s0+PAGE;q<codes.length;q++){if(codes[q]>=seen&&codes[q]<mx)codes[q]=loc.get(codes[q]);}nw.forEach(([w],i)=>ks[seen+i]=w);seen=mx;}
    const order=ks.map((_,i)=>i).sort((a,b)=>cmpB(ks[a],ks[b]));const rank=new Array(ks.length);order.forEach((o,r)=>rank[o]=r);
    const rp=M.pack(Float64Array.from(rank),{mode:'balanced'});const rk={b:Buffer.from(rp.buffer?new Uint8Array(rp.buffer,rp.byteOffset,rp.byteLength):rp),n:0};
    c.push({how:'dict-stream',k:ks.length,ps,rk,stream:true});c.forEach(x=>x.sz=size(x.ps)+(x.rk?x.rk.b.length+4:0));c.sort((a,b)=>a.sz-b.sz);const best=c[0];best.nul=nul;best.n=v.length;best.nn=nn.length;best.text=true;best.sz+=nul?nul.b.length+4:0;return best;}
  if(process.env.STREAM!=='1'&&m.size<nn.length*0.9){const ks=[...m.keys()];
    c.push({how:'dict',k:ks.length,ps:[...strList(ks),...pages(codes,x=>piece(cb(x,ks.length)))]});
    const order=ks.map((_,i)=>i).sort((a,b)=>cmpB(ks[a],ks[b]));const rank=new Array(ks.length);order.forEach((o,r)=>rank[o]=r);
    c.push({how:'dict-front',k:ks.length,ps:[...frontList(order.map(o=>ks[o])),...pages(codes.map(x=>rank[x]),x=>piece(cb(x,ks.length)))]});}
  c.forEach(x=>x.sz=size(x.ps));const FM=+(process.env.FRONTM||0);c.forEach(x=>x.rank=x.how=='dict-front'?x.sz*(1+FM):x.sz);c.sort((a,b)=>a.rank-b.rank);const best=c[0];best.nul=nul;best.n=v.length;best.nn=nn.length;best.text=true;best.sz+=nul?nul.b.length+4:0;return best;}
function pages(arr,f){const o=[];for(let s=0;s<arr.length;s+=PAGE)o.push(f(arr.slice(s,s+PAGE)));return o;}
function decText(e){let nn;const np=Math.ceil(e.nn/PAGE);
  if(e.how=='plain')nn=unStrList(e.ps,e.nn);else if(e.how=='dict-stream'){const ks=[];nn=[];const all=[];let pages=e.ps.length/4;for(let j=0;j<pages;j++){const pb=U(e.ps[4*j].b);let p=0;const P=[];while(p<pb.length){let v=0,m=1,x;do{x=pb[p++];v+=(x&127)*m;m*=128}while(x&128);P.push(v);}const w=unFront(e.ps.slice(4*j,4*j+3),P.length);ks.push(...w);const cnt=Math.min(PAGE,e.nn-j*PAGE);for(const c of uncb(U(e.ps[4*j+3].b),cnt,e.k))nn.push(ks[c]);}}else{const dl=e.how=='dict'?2:3,ks=e.how=='dict'?unStrList(e.ps.slice(0,2),e.k):unFront(e.ps.slice(0,3),e.k);nn=[];e.ps.slice(dl).forEach((p,j)=>{const cnt=Math.min(PAGE,e.nn-j*PAGE);for(const c of uncb(U(p.b),cnt,e.k))nn.push(ks[c]);});}
  return fill(nn,e);}
function fill(nn,e){const isnull=decNulls(e.nul,e.n);if(!isnull)return nn;const o=new Array(e.n);let p=0;for(let i=0;i<e.n;i++)o[i]=isnull(i)?null:nn[p++];return o;}
// ---- numbers (NaN = null)
function encNum(v){const f=Float64Array.from(v,x=>isN(x)?NaN:x),c=[];
  const mc=[];for(let s=0;s<f.length;s+=PAGE){const p=M.pack(f.subarray(s,s+PAGE),{mode:'balanced'});mc.push({b:Buffer.from(p.buffer?new Uint8Array(p.buffer,p.byteOffset,p.byteLength):p),n:0});}
  c.push({how:'mc3',ps:mc});
  const nn=v.filter(x=>!isN(x)),nul=encNulls(v);
  if(nn.every(x=>Number.isInteger(x)&&Math.abs(x)<2**50&&!Object.is(x,-0))){const zz=x=>x>=0?2*x:-2*x-1;let p=0;
    c.push({how:'int-delta',ps:pages(nn.map(x=>{const d=zz(x-p);p=x;return d}),a=>piece(vint(a))),nul});}
  c.push({how:'f64',ps:pages(nn,a=>piece(Buffer.from(Float64Array.from(a).buffer))),nul});
  c.forEach(x=>x.sz=size(x.ps)+(x.nul?x.nul.b.length+4:0));const MM=+(process.env.MCM||0);c.forEach(x=>x.rank=x.how=='mc3'?x.sz*(1+MM):x.sz);c.sort((a,b)=>a.rank-b.rank);const b=c[0];b.n=v.length;b.nn=nn.length;return b;}
function decNum(e){if(e.how=='mc3'){const o=[];for(const p of e.ps){const a=M.unpack(new Uint8Array(p.b));for(const x of a)o.push(x!==x?null:x);}return o;}
  const nn=[];e.ps.forEach((p,j)=>{const cnt=Math.min(PAGE,e.nn-j*PAGE);if(e.how=='f64'){const d=U(p.b);const f=new Float64Array(d.buffer,d.byteOffset,cnt);nn.push(...f);}else{let q=nn.length?nn[nn.length-1]:0;for(const u of unvint(U(p.b),cnt)){q+=u%2?-(u+1)/2:u/2;nn.push(q);}}});return fill(nn,e);}
// ---- links: B from A's distinct values, exceptions listed
const key=v=>isN(v)?'\u0000N':typeof v+':'+(typeof v==='number'&&Object.is(v,-0)?'-0':v);
function encLink(A,B,num,cur){const m=new Map(),exc=[],lim=Math.floor(A.length*EXC);for(let i=0;i<A.length;i++){const ka=key(A[i]),kb=key(B[i]),x=m.get(ka);if(x===undefined)m.set(ka,{kb,v:B[i]});else if(x.kb!==kb){exc.push(i);if(exc.length>lim)return null;}}
  const tab=[...m.values()].map(x=>x.v);const t=num?encNum(tab):encText(tab);let sz=t.sz+16;if(sz>=cur)return null;
  let ei=null,ev=null;if(exc.length){ei=piece(vint(exc.map((x,j)=>x-(j?exc[j-1]:0))));ev=num?encNum(exc.map(i=>B[i])):encText(exc.map(i=>B[i]));sz+=ei.b.length+4+ev.sz;}
  return sz<cur?{how:'link',sz,t,ei,ev,ne:exc.length,num}:null;}
function decLink(e,A){const tab=e.num?decNum(e.t):decText(e.t);const m=new Map();const o=new Array(A.length);
  for(let i=0;i<A.length;i++){const ka=key(A[i]);let j=m.get(ka);if(j===undefined){j=m.size;m.set(ka,j);}o[i]=tab[j];}
  if(e.ne){const d=unvint(U(e.ei.b),e.ne);let p=0;const ev=e.num?decNum(e.ev):decText(e.ev);d.forEach((x,j)=>{p+=x;o[p]=ev[j];});}return o;}
// NOTE: link table order = first appearance of A value among rows that are NOT exceptions; enc builds m over all rows, first occurrence is never an exception, so order matches.
const same=(a,b)=>isN(a)&&isN(b)||Object.is(a,b)||a===b;
(async()=>{if(M.init)await M.init();const out={};
for(const name of process.argv.slice(2)){const js=JSON.parse(fs.readFileSync(`work/out/${name}.cols.json`));const K=Object.keys(js),n=js[K[0]].v.length;
  const E={};for(const k of K)E[k]=js[k].num?encNum(js[k].v):encText(js[k].v);
  const dc={};for(const k of K)dc[k]=new Set(js[k].v.map(key)).size;const L={};const reach=(q,b)=>{const seen=new Set();const st=[q];while(st.length){const x=st.pop();if(x===b)return true;if(seen.has(x)||!L[x])continue;seen.add(x);st.push(L[x].a);if(L[x].a2)st.push(L[x].a2);}return false;};
  if(FD){const roots=K.filter(k=>dc[k]<n*0.5);for(const b of K){let best=null;for(const a of roots){if(a===b||dc[a]<dc[b])continue;if(reach(a,b))continue;const r=encLink(js[a].v,js[b].v,js[b].num,best?best.sz:E[b].sz);if(r)best={a,...r};}if(best&&(E[b].sz-best.sz)>=Math.max(+(process.env.MINB||0),E[b].sz*+(process.env.MINSAVE||0)))L[b]=best;}}

  // two-column links: rank single sources by rule-breaking rows on a sample, then try the best candidates
  let pairs=0,pairChecks=0;
  if(process.env.PAIR!=='0'){const S=Math.min(n,PAIR_SAMPLE),step=n/S,idx=Array.from({length:S},(_,i)=>Math.floor(i*step));
    const brk=(a,b)=>{const m=new Map();let e=0;for(const i of idx){const ka=key(js[a].v[i]),kb=key(js[b].v[i]),x=m.get(ka);if(x===undefined)m.set(ka,kb);else if(x!==kb)e++;}return e;};
    const roots2=K.filter(k=>dc[k]<n*0.5);
    for(const b of K){if(L[b])continue;const ranked=roots2.filter(a=>a!==b).map(a=>[a,brk(a,b)]).sort((x,y)=>x[1]-y[1]);const cand=(PAIR_CANDIDATES==='all'?ranked:ranked.slice(0,PAIR_CANDIDATES)).map(x=>x[0]);let best=null;
      for(let i=0;i<cand.length;i++)for(let j=i+1;j<cand.length;j++){const a1=cand[i],a2=cand[j];if(reach(a1,b)||reach(a2,b))continue;
        pairChecks++;const comp=js[a1].v.map((x,r)=>key(x)+'\u0001'+key(js[a2].v[r]));const r=encLink(comp,js[b].v,js[b].num,best?best.sz:E[b].sz);if(r)best={a:a1,a2,comp,...r};}
      if(best&&(E[b].sz-best.sz)>=Math.max(+(process.env.MINB||0),E[b].sz*+(process.env.MINSAVE||0))){L[b]=best;pairs++;}}}
  // round trip
  let bad=null;if(process.env.SIZE_ONLY!=='1'){const DEC={};const dec=k=>{if(DEC[k])return DEC[k];const e=L[k]||E[k];return DEC[k]=e.how=='link'?decLink(e,e.a2?(()=>{const A1=dec(e.a),A2=dec(e.a2);return A1.map((x,r)=>key(x)+'\u0001'+key(A2[r]));})():dec(e.a)):js[k].num?decNum(e):decText(e);};bad=0;for(const k of K){const e=L[k]||E[k];const d=e.how=='link'?dec(k):js[k].num?decNum(e):decText(e);for(let i=0;i<n;i++)if(!same(d[i],js[k].v[i])){bad++;if(bad<4)console.log('MISMATCH',name,k,i,d[i],js[k].v[i]);break;}}}
  const data=K.reduce((s,k)=>s+(L[k]||E[k]).sz,0),indexEstimate=40+K.reduce((s,k)=>s+te.encode(k).length+8,0)+Math.ceil(n/PAGE)*K.length*24;
  const actualIndex=INDEX_MAP&&INDEX_MAP.find(x=>x.dataset===name);
  if(INDEX_MAP&&!actualIndex)throw new Error('Missing real index-size entry for '+name);
  const index=actualIndex?actualIndex.storedIndexBytes:indexEstimate;
  out[name]={n,cols:K.length,data,index,indexEstimate,indexSource:actualIndex?'lfc-pack 1.1.0 stored index':'prototype 24-byte/page/column estimate',total:data+index,roundTripBadCols:bad,linked:Object.keys(L).length,pairLinks:pairs,pairCandidatesFullyChecked:pairChecks,pairSample:Math.min(n,PAIR_SAMPLE),pairCandidateLimit:PAIR_CANDIDATES,exceptionCap:EXC,linkExceptions:Object.fromEntries(Object.entries(L).map(([k,v])=>[k,{sources:v.a2?[v.a,v.a2]:[v.a],rows:v.ne}])),how:Object.fromEntries(K.map(k=>[k,(L[k]?'link<-'+L[k].a+' exc '+L[k].ne:E[k].how)+' '+(L[k]||E[k]).sz]))};
  console.log(name,'total',data+index,'linked',Object.keys(L).length,'pair links',pairs,'pair candidates fully checked',pairChecks,'round-trip bad columns',bad===null?'not run':bad);}
const tag=process.env.TAG?'-'+String(process.env.TAG).replace(/[^a-zA-Z0-9._-]/g,'_'):'';
fs.writeFileSync(`work/cs/proto5s-L${LV}-FD${FD?1:0}${tag}-E${EXC}-S${PAIR_SAMPLE}-C${PAIR_CANDIDATES}-${process.argv.slice(2).join("+")}.json`,JSON.stringify(out,null,1));process.exit(0)})();
