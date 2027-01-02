// The heavy part of "Your data": reading a table, matching it to places and adding it up, in a background helper, so the page never stops.
// OwnDataJob.start(address of this folder) -> call(name, ...values). Without a helper the same code runs on the page.
(function(root){'use strict';
// rest: lets the page paint its words first when this runs there
const make=(O,tell,rest=()=>{})=>{let indexes=[],table=null,props=[];const ixOf=p=>indexes.find(i=>i.layer===p.layer);
 const held=i=>{if(!props[i])throw Error('Choose the table again.');return props[i]};
 const report=i=>O.report(ixOf(props[i]),props[i].match,table);
 // a column that only ever says yes, or nothing
 const yesOnly=c=>{if(!c.name||!table.cols[c.name])return false;const s=new Set;for(const v of table.cols[c.name]){s.add(v.trim().toLowerCase());if(s.size>2)return false}return s.size===2&&s.has('')&&(s.has('y')||s.has('yes')||s.has('x'))};
 const does={
  places:async ls=>{indexes=await Promise.all(ls.map(l=>O.places({column:async k=>{if(!l.cols[k])throw Error('no column '+k);return l.cols[k]}},l.layer,l.year,l.old,l.zips)))},
  load:async(source,mark)=>{table=null;props=[];await rest();if(typeof Blob!=='undefined'&&source instanceof Blob)source=root.TableRead?await root.TableRead(source,O):await source.text();const t=typeof source==='string'?O.read(source):source;source=null;
   tell('Matching '+t.rows.toLocaleString('en-US')+' rows to places\u2026',mark);await rest();table=t;props=O.propose(indexes,t);return O.pointColumns(t)},
  points:(layer,pts,view,ids)=>{const m=O.matchPoints(indexes.find(i=>i.layer===layer),view,ids,table,pts);props.push({layer,spec:pts,match:m,share:m.summary.matched/table.rows})},
  ways:()=>{props.sort((a,b)=>(a.doubt?1:0)-(b.doubt?1:0)||(a.layer==='state'&&b.spec.zip&&b.share>=.9?1:b.layer==='state'&&a.spec.zip&&a.share>=.9?-1:0)||b.share-a.share);return{rows:table.rows,ways:props.map(p=>({layer:p.layer,spec:p.spec,doubt:p.doubt,matched:p.match.summary.matched,mapYear:ixOf(p).year}))}},
  way:i=>held(i)&&({report:report(i),choices:O.choices(table,held(i).spec).map(c=>({...c,yes:yesOnly(c)}))}),
  settle:(i,row,place)=>O.settle(held(i).match,row,place)?report(i):null,
  series:(i,choice,o)=>O.series(ixOf(held(i)),props[i].match,table,choice,o)};
 // one job at a time, in the order asked
 let last=Promise.resolve();return(name,...a)=>{const p=last.then(()=>does[name](...a));last=p.catch(()=>{});return p}};
const start=async base=>{const local=()=>{const job={helper:false,tell:()=>{}};const f=make(root.OwnData,(t,mark)=>job.tell(t,mark),()=>new Promise(r=>setTimeout(r)));job.call=f;return job};
 let kept=null,url;
 try{const parts=await Promise.all(['geo-join.js','own-data.js','text-columns.js','table-read.js','own-data-job.js'].map(async n=>{const r=await fetch(base+n);if(!r.ok){if(n==='text-columns.js'||n==='table-read.js')return'';throw Error(n)}return r.text()}));
  url=URL.createObjectURL(new Blob([parts.join('\n;\n')+'\n;{const f=OwnDataJob.make(OwnData,(tell,mark)=>postMessage({tell,mark}));postMessage({ready:1});onmessage=async e=>{const{id,name,a}=e.data;try{postMessage({id,v:await f(name,...a)})}catch(x){postMessage({id,bad:x&&x.message||String(x)})}}}'],{type:'text/javascript'}))}catch{return local()}
 const job={helper:true,tell:()=>{}};let w=null;const open=new Map;let n=0;
 const wake=()=>new Promise((ok,no)=>{const h=new Worker(url),slow=setTimeout(()=>h.onerror(),8000);h.onmessage=e=>{const d=e.data;if(d.ready){clearTimeout(slow);return ok(h)}if(d.tell!==undefined)return job.tell(d.tell,d.mark);const q=open.get(d.id);open.delete(d.id);if(q)d.bad!==undefined?q.no(Error(d.bad)):q.ok(d.v)};
  h.onerror=h.onmessageerror=()=>{clearTimeout(slow);h.terminate();w=null;no(Error('The part that reads tables could not start. Reload the page and try again.'));for(const q of open.values())q.no(Error('This table could not be read here. It may be too big for this browser.'));open.clear()}});
 const ask=(name,a)=>new Promise((ok,no)=>{const id=++n;open.set(id,{ok,no});try{w.postMessage({id,name,a})}catch(e){open.delete(id);no(e)}});
 // a helper that stopped is started again, and told the map's places again
 job.call=async(name,...a)=>{if(name==='places')kept=a;if(!w){w=await wake();if(kept&&name!=='places')await ask('places',kept)}return ask(name,a)};
 try{w=await wake()}catch{return local()}
 return job};
root.OwnDataJob={make,start};if(typeof module!=='undefined')module.exports=root.OwnDataJob})(typeof window!=='undefined'?window:globalThis);
