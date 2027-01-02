// "Your data" inside LFC-Gatlas. Loaded only when the panel is first opened, so the map's opening and Test are untouched.
(function(){'use strict';
const H=window.ownHooks,BASE=H.base;
const load=n=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=BASE+n;s.onload=ok;s.onerror=()=>no(Error('could not load '+n));document.head.append(s)});
const bytes=async n=>{const r=await fetch(BASE+n);if(!r.ok)throw Error('could not load '+n);return new Uint8Array(await r.arrayBuffer())};
const openMap=async n=>{const u=await bytes(n);return Geo.open({size:u.length,get:async(a,b)=>u.subarray(a,b)},{head:u.length})};
const wasm=async n=>WebAssembly.compile(await bytes(n));
const num=v=>v.toLocaleString('en-US',{maximumFractionDigits:2});
const start=async()=>{for(const n of['geo-join.js','own-data.js','own-data-job.js','own-data-panel.js','handoff.js','geo-make.js'])await load(n);
 const json=async n=>{const r=await fetch(BASE+n);if(!r.ok)throw Error('could not load '+n);return r.json()};const[codes,zips]=await Promise.all([json('us-codes.json'),json('us-zip-counties.json')]),old=codes.county;
 const exact=async()=>{const F=await openMap('us-counties-full.lfcg');return{view:await F.view(undefined,undefined,{keep:true,outlines:true}),ids:await F.column('GEOID')}};
 const layers=[{layer:'county',year:2024,G:await openMap('us-counties.lfcg'),old,zips,exact},{layer:'state',year:2024,G:await openMap('us-states.lfcg')}];
 for(const l of layers)l.ids=await l.G.column('GEOID');
 const box=document.createElement('section');box.id='own';box.setAttribute('aria-label','Your data');
 const css=document.createElement('style');css.textContent='#own{position:fixed;z-index:30;right:8px;top:8px;width:min(360px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;box-sizing:border-box;background:#fff;color:#1c2430;border-radius:12px;box-shadow:0 8px 30px #0004;padding:8px 12px}#own[hidden]{display:none}#own>p{display:flex;gap:8px;justify-content:flex-end;margin:0}#own>p button{font:13px system-ui;padding:6px 10px;border-radius:8px;border:1px solid #9aa4b2;background:#fff;color:#1c2430}@media(max-width:700px){#own{top:auto;bottom:8px;max-height:55vh}}';
 const close=document.createElement('button');close.textContent='Close';close.onclick=()=>box.hidden=true;
 const back=document.createElement('button');back.textContent="Back to the map's figures";back.onclick=()=>H.back();
 const bar=document.createElement('p');bar.append(back,close);const host=document.createElement('div');box.append(bar,host);document.head.append(css);document.body.append(box);
 let geo=null,zstd=null;
 const panel=OwnDataPanel(host,{job:await OwnDataJob.start(new URL(BASE,document.baseURI).href),layers,
  paint:(layer,out,breaks,colors,name)=>{const l=layers.find(x=>x.layer===layer),n=layer==='state'?2:5;const by=new Map();out.forEach((v,r)=>{if(v!==null&&v!==undefined)by.set(l.ids[r],v)});
   const labels=panel.labels;const say=v=>labels?labels[v]:num(v);
   H.show({own:true,title:name,name,breaks,palette:colors.length>1?colors:[colors[0],colors[0]],short:say,say,
    // a figure belongs to its own level only: the map never opens into smaller places, which would repeat it on each of them
    floor:n===5?'county':null,levels:n===5?['state','county']:['state'],
    value:(level,cols,i,id)=>{if(level!==(n===5?'county':'state'))return NaN;const v=by.get(String(id));return v===undefined?NaN:v}},n===5?'county':null);
   window.painted={layer,name,filled:by.size};
   // on a phone the panel would cover the whole map: fold it away, "Your data" brings it back as it was
   if(innerWidth<=700)box.hidden=true},
  save:async(layer,d)=>{geo||=await wasm('geo2.wasm');zstd||=await wasm('zstd-full.wasm');GeoMake.start(geo,zstd);const G=layers.find(x=>x.layer===layer).G;
   const cols={},from={};d.times.forEach((t,i)=>{cols['y'+t]=d.labels?d.outs[i].map(x=>x??''):d.outs[i];from[t]='y'+t});
   const t=GeoMake.table(G,{rows:Int32Array.from({length:d.outs[0].length},(_,i)=>i)},cols,{times:d.times,columns:[{name:d.name,from,kind:d.kind==='category'?'text':d.kind}]});
   return window.saved=new Blob([await GeoMake.years({map:G,ids:await G.column('GEOID'),...t,about:{source:'your own table'}})])}});
 try{const t=await LfcHandoff.take();if(t)await panel.load(t.csv??t)}catch(e){host.querySelector('[role=status]').textContent=e.message}
 return box};
let box=null;window.ownOpen=async()=>{box||=start().catch(e=>{box=null;throw e});(await box).hidden=false}})();
