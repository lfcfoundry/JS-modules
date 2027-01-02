// "Your data" inside LFC-Gatlas. Loaded only when the panel is first opened, so the map's opening and Test are untouched.
(function(){'use strict';
const H=window.ownHooks,BASE=H.base;
const load=n=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=BASE+n;s.onload=ok;s.onerror=()=>no(Error('could not load '+n));document.head.append(s)});
const bytes=async n=>{const r=await fetch(BASE+n);if(!r.ok)throw Error('could not load '+n);return new Uint8Array(await r.arrayBuffer())};
const openMap=async n=>{const u=await bytes(n);return Geo.open({size:u.length,get:async(a,b)=>u.subarray(a,b)},{head:u.length})};
const wasm=async n=>WebAssembly.compile(await bytes(n));
const num=v=>v.toLocaleString('en-US',{maximumFractionDigits:2});
const start=async()=>{for(const n of['geo-join.js','own-data.js','own-data-job.js','own-data-panel.js','handoff.js','geo-make.js','open-any.js','open-panel.js'])await load(n);
 const json=async n=>{const r=await fetch(BASE+n);if(!r.ok)throw Error('could not load '+n);return r.json()};const[codes,zips]=await Promise.all([json('us-codes.json'),json('us-zip-counties.json')]),old=codes.county;
 const exact=async()=>{const F=await openMap('us-counties-full.lfcg');return{view:await F.view(undefined,undefined,{keep:true,outlines:true}),ids:await F.column('GEOID')}};
 const layers=[{layer:'county',year:2024,G:await openMap('us-counties.lfcg'),old,zips,exact},{layer:'state',year:2024,G:await openMap('us-states.lfcg')}];
 for(const l of layers)l.ids=await l.G.column('GEOID');
 const box=document.createElement('section');box.id='own';box.setAttribute('aria-label','Your data');
 const css=document.createElement('style');css.textContent='#own{position:fixed;z-index:30;right:8px;top:8px;width:min(360px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;box-sizing:border-box;background:#fff;color:#1c2430;border-radius:12px;box-shadow:0 8px 30px #0004;padding:8px 12px}#own[hidden],body.own-plain #legend,body.own-plain #nums,body.own-long #nums,body.own-plain #unit{display:none}body.own-shapes .shp,body:has(#own:not([hidden])) .shp{display:none}#own>p{display:flex;gap:8px;justify-content:flex-end;margin:0}#own>p button{font:13px system-ui;padding:6px 10px;border-radius:8px;border:1px solid #9aa4b2;background:#fff;color:#1c2430}@media(max-width:700px){#own{top:auto;bottom:8px;max-height:55vh}}';
 const close=document.createElement('button');close.textContent='Close';close.onclick=()=>box.hidden=true;
 const back=document.createElement('button');back.textContent="Back to the map's figures";back.onclick=()=>{if(window.ownFront)ownFront.away();document.body.classList.remove('own-plain');H.back()};
 const bar=document.createElement('p');bar.append(back,close);const host=document.createElement('div');box.append(bar,host);document.head.append(css);document.body.append(box);
 let geo=null,zstd=null;
 const job=await OwnDataJob.start(new URL(BASE,document.baseURI).href);
 const painter=(layer,out,breaks,colors,name,labels)=>{/* long numbers would run into each other under the small bar; the panel has them in full */document.body.classList.toggle('own-long',breaks.map(num).join('').length>24);const l=layers.find(x=>x.layer===layer),n=layer==='state'?2:5;const by=new Map();out.forEach((v,r)=>{if(v!==null&&v!==undefined)by.set(l.ids[r],v)});
   const exact=new Map();for(const v of by.values())if(typeof v==='number')exact.set(Math.fround(v),v);const say=v=>labels?labels[v]:num(exact.get(v)??v);
   H.show({own:true,title:name,name,breaks,palette:colors.length>1?colors:[colors[0],colors[0]],short:say,say,
    // a figure belongs to its own level only: the map never opens into smaller places, which would repeat it on each of them
    floor:n===5?'county':null,levels:n===5?['state','county']:['state'],
    value:(level,cols,i,id)=>{if(level!==(n===5?'county':'state'))return NaN;const v=by.get(String(id));return v===undefined?NaN:v}},n===5?'county':null);
   window.painted={layer,name,filled:by.size}};
 const classic=host2=>{const panel=OwnDataPanel(host2,{job,layers,
  paint:(layer,out,breaks,colors,name)=>{front.before();filled=true;document.body.classList.remove('own-plain');painter(layer,out,breaks,colors,name,panel.labels);front.older();
   // on a phone the panel would cover the whole map: fold it away, "Your data" brings it back as it was
   if(innerWidth<=700)box.hidden=true},
  save:async(layer,d)=>{geo||=await wasm('geo2.wasm');zstd||=await wasm('zstd-full.wasm');GeoMake.start(geo,zstd);const G=layers.find(x=>x.layer===layer).G;
   const cols={},from={};d.times.forEach((t,i)=>{cols['y'+t]=d.labels?d.outs[i].map(x=>x??''):d.outs[i];from[t]='y'+t});
   const t=GeoMake.table(G,{rows:Int32Array.from({length:d.outs[0].length},(_,i)=>i)},cols,{times:d.times,columns:[{name:d.name,from,kind:d.kind==='category'?'text':d.kind}]});
   return window.saved=new Blob([await GeoMake.years({map:G,ids:await G.column('GEOID'),...t,about:{source:'your own table'}})])}});return panel};
 // dots, lines and areas go to the map's own "Your shapes" layer; the same file shown another way takes the place of its last showing
 const shown=new Map(),rowOf=L=>document.querySelectorAll('.shp .lay')[window.gatlasShapes.layers.indexOf(L)],drop=L=>{const S=window.gatlasShapes;if(S&&S.layers.includes(L))[...rowOf(L).querySelectorAll('button')].pop().click();if(S&&!S.layers.length)for(const e of document.querySelectorAll('.shn'))e.style.display='none'};let filled=false;
 // takes away what was drawn for one key, or everything
 const fresh=key=>{if(key!==undefined){if(shown.has(key)){drop(shown.get(key));shown.delete(key)}return}for(const L of shown.values())drop(L);shown.clear();filled=false};
 const blank=()=>{plainLand('Your data');window.ownSeries=undefined;window.painted=null;filled=false};
 const plainLand=(name,cuts)=>{document.body.classList.toggle('own-plain',!cuts);H.show({own:true,title:name,name,breaks:cuts||[1],palette:cuts?['#fee6ce','#fdae6b','#f16913','#d94801','#8c2d04']:['#e6e6e6','#e6e6e6'],short:num,say:()=>'',plain:true,floor:null,levels:['state'],value:()=>NaN},null)};
 // one file at a time; "Sample" is the one name the shapes layer never keeps in the browser, so a dropped file is not stored and a saved layer is never mistaken for it
 let thin=null;const saved=()=>!!(window.gatlasShapes&&gatlasShapes.layers.some(L=>L.id));let line=Promise.resolve();const dots=(...a)=>{const p=line.then(()=>place(...a));line=p.catch(()=>{});return p};
 const place=async(name,geojson,by,key,{keep,here})=>{if(!here())return null;const card=document.getElementById('mores'),was=card&&card.hidden;if(!window.gatlasShapes)await window.moreSet('shapes',true);if(was&&!card.hidden)(innerWidth<=900&&card.querySelector('.dn')||document.getElementById('moreb')).click();
  const S=window.gatlasShapes;if(!S)throw Error('The map could not open its shapes layer. Reload the page and try again.');if(!here())return null;fresh(keep?key:undefined);if(!filled){const v=by?geojson.features.map(f=>f.properties[by]).filter(x=>typeof x==='number').sort((a,b)=>a-b):[],c=v.length?[1,2,3,4].map(i=>v[Math.floor(v.length*i/5)]):[];plainLand(name,c.length&&c.every((x,i)=>!i||x>c[i-1])&&new Set(v).size>6?c:null);window.ownSeries=undefined}document.body.classList.add('own-shapes');
  const old=new Set(S.layers);window.shapesError='';/* dots are drawn bigger than the layer's usual, or a city's name hides them */if(thin===null)thin=S.st.line;S.st.line=geojson.features.every(f=>/Point/.test(f.geometry.type))&&geojson.features.length<2000?Math.max(4,thin):thin;await S.add(null,'Sample.geojson',JSON.stringify(geojson));const L=S.layers.filter(l=>!old.has(l)&&l.name==='Sample'&&!l.id).pop();if(!L)throw Error('These shapes could not be drawn.');L.src=null;L.name=name.replace(/\.[^.]+$/,'');for(const b of rowOf(L).querySelectorAll('b'))if(b.textContent==='Sample')b.textContent=L.name;
  if(!here()){drop(L);return null}shown.set(key,L);
  if(by){const s=rowOf(L).querySelector('select');s.value=by;s.dispatchEvent(new Event('change'))}await new Promise(r=>setTimeout(r,500));if(window.mods&&mods.poke)mods.poke();window.painted={layer:'shapes',name,filled:geojson.features.length};return L.legend};
 const all=async()=>{const M=window.map,W=innerWidth;if(W<1000)return M.home(600);const p=await M.project([[-124.7,48.4],[-67,44.8],[-81,25.2],[-95,49.4]]),xs=[p[0],p[2],p[4],p[6]],ys=[p[1],p[3],p[5],p[7]];let x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);/* the map already keeps clear of its own panel on the left */const right=Math.min(400,W*.3)*.85;x1+=(x1-x0)/(W-360-right)*right;return M.go([x0,y0,x1,y1],600)};
 // moves the map to what was just shown: the whole country when it is spread out, else close enough to see it
 const see=async list=>{const M=window.map,l=list.filter(p=>p[1]>24&&p[1]<50&&p[0]>-125.5&&p[0]<-66);if(!l.length)return all();let a=1e9,b=-1e9,c=1e9,d=-1e9;for(const[x,y]of l){if(x<a)a=x;if(x>b)b=x;if(y<c)c=y;if(y>d)d=y}if(b-a>32||d-c>18||l.length<.9*list.length)return all();
  const p=await M.project([[a,c],[b,c],[a,d],[b,d],[(a+b)/2,d],[(a+b)/2,c]]);let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(let i=0;i<p.length;i+=2){x0=Math.min(x0,p[i]);x1=Math.max(x1,p[i]);y0=Math.min(y0,p[i+1]);y1=Math.max(y1,p[i+1])}const room=Math.max((x1-x0)*.15,(y1-y0)*.15,12/M.unitKm);x0-=room;x1+=room;y0-=room;y1+=room;if(innerWidth>1000)x1+=(x1-x0)*.5;return M.go([x0,y0,x1,y1],600)};
 const front=OpenPanel(host,{base:new URL(BASE,document.baseURI).href,layers,paint:(...a)=>{filled=true;document.body.classList.remove('own-plain');painter(...a)},dots,classic,fresh,blank,see,saved});window.ownFront=front;
 try{const t=await LfcHandoff.take();if(t){const cell=v=>{v=v==null?'':String(v);return/[",\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v},c=t.csv!=null?t.csv:[t.names.map(cell).join(),...Array.from({length:t.rows},(_,i)=>t.names.map(n=>cell(t.cols[n][i])).join())].join('\n');await front.open([{path:(t.title||'From the Workbench').replace(/[\\/]/g,' ')+'.csv',blob:new Blob([c])}])}}catch(e){host.querySelector('[role=status]').textContent=e.message}
 // the person opening Your shapes in More layers gets that layer's own panel again
 document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('#mores [data-k=shapes]'))document.body.classList.remove('own-shapes')});
 return box};
let box=null;window.ownOpen=async()=>{box||=start().catch(e=>{box=null;throw e});(await box).hidden=false}})();
