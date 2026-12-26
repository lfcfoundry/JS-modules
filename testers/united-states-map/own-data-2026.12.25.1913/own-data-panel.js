// The "Your data" panel. Host gives it opened maps and a paint call; it never sends anything anywhere.
// OwnDataPanel(element, {layers:[{layer:'county',year:2024,G,old}], paint(layer, out, breaks, colors, name), save(layer, {name, kind, times, outs: one list per time of one value per place row, labels}) -> Blob})
(function(root){'use strict';const O=root.OwnData;
const COLORS=['#eff3ff','#bdd7e7','#6baed6','#3182bd','#08519c'];
const CSS=`.od{font:14px/1.4 system-ui,sans-serif;color:#1c2430}.od h3{font-size:15px;margin:12px 0 6px}.od select,.od button,.od textarea{font:inherit;max-width:100%}.od textarea{width:100%;height:70px;box-sizing:border-box}.od button{padding:8px 12px;border-radius:8px;border:1px solid #9aa4b2;background:#fff;cursor:pointer}.od button.go{background:#1553a1;color:#fff;border-color:#1553a1}.od .bad{color:#9b1c1c}.od .ok{color:#14632a}.od table{border-collapse:collapse;width:100%;font-size:13px}.od td{border-top:1px solid #dde2ea;padding:3px 6px;vertical-align:top}.od .drop{border:2px dashed #9aa4b2;border-radius:10px;padding:14px;text-align:center}.od .key i{display:inline-block;width:14px;height:14px;margin-right:6px;vertical-align:-2px;border:1px solid #888}`;
const el=(t,a={},...k)=>{const e=document.createElement(t);for(const[x,v]of Object.entries(a))if(x.startsWith('on'))e[x]=v;else if(x==='class')e.className=v;else e.setAttribute(x,v);e.append(...k.filter(x=>x!==null&&x!==undefined));return e};
const say=spec=>spec.lon?'points from '+spec.lat+' and '+spec.lon:spec.code?'code in '+[].concat(spec.code).join(' + '):'name in '+spec.name+(spec.parent?', within '+spec.parent:'');
const num=x=>typeof x==='number'?x.toLocaleString('en-US',{maximumFractionDigits:2}):String(x);
root.OwnDataPanel=(host,opt)=>{if(!document.getElementById('od-css'))document.head.append(el('style',{id:'od-css'},CSS));
 const api={labels:null};let indexes=null,table=null,run=0;const out=el('div'),msg=el('div',{role:'status'});
 const file=el('input',{type:'file',accept:'.csv,.tsv,.txt,.json',onchange:()=>file.files[0]&&take(file.files[0])});
 const paste=el('textarea',{placeholder:'or paste rows here, with a header line'});
 const drop=el('div',{class:'drop',ondragover:e=>e.preventDefault(),ondrop:e=>{e.preventDefault();e.dataTransfer.files[0]&&take(e.dataTransfer.files[0])}},el('div',{},'Choose or drop a table (CSV, TSV or JSON). It stays on this device.'),file);
 host.replaceChildren(el('div',{class:'od'},el('h3',{},'Your data'),drop,paste,el('button',{onclick:()=>load(paste.value)},'Use pasted rows'),msg,out));
 const fail=e=>{msg.className='bad';msg.textContent=e.message||String(e)};
 const tell=t=>{msg.className='';msg.textContent=t};
 const take=async f=>{tell('Reading '+f.name+'\u2026');try{if(f.size>200e6)throw Error('This file is over 200 MB. Trim it to the columns you need.');await load(await f.text())}catch(e){fail(e)}};
 const load=async source=>{const me=++run;out.replaceChildren();try{tell('Reading the table\u2026');await new Promise(r=>setTimeout(r));const t=typeof source==='string'?O.read(source):source;
   tell('Matching '+num(t.rows)+' rows to places\u2026');await new Promise(r=>setTimeout(r));
   indexes||=await Promise.all(opt.layers.map(async l=>{const ix=await O.places(l.G,l.layer,l.year,l.old);ix.G=l.G;return ix}));if(me!==run)return;table=t;
   const p=O.propose(indexes,t);const pts=O.pointColumns(t);
   if(pts)for(const l of opt.layers.filter(l=>l.exact)){tell('Finding which '+l.layer+' holds each point\u2026');const ix=indexes.find(i=>i.layer===l.layer);l.shapes||=await l.exact();const m=O.matchPoints(ix,l.shapes.view,l.shapes.ids,t,pts);if(me!==run)return;p.push({layer:l.layer,spec:pts,match:m,share:m.summary.matched/t.rows})}
   p.sort((a,b)=>(a.doubt?1:0)-(b.doubt?1:0)||b.share-a.share);if(!p.length)throw Error('No column here looks like a place (a state, county, ZIP or other code or name).');tell('');show(p)}catch(e){fail(e)}};
 const show=props=>{const pick=el('select',{onchange:()=>one(props[+pick.value])},...props.map((p,i)=>el('option',{value:i},`${p.layer}: ${say(p.spec)} (${num(p.match.summary.matched)} of ${num(table.rows)} rows)`)));
  const body=el('div');out.replaceChildren(el('h3',{},'1. Match to places'),pick,body);
  const one=p=>{const ix=indexes.find(i=>i.layer===p.layer),m=p.match;
   const cols=O.choices(table,p.spec);const col=el('select',{},...cols.map((c,i)=>el('option',{value:i},c.label)));
   const kind=el('select',{},...[['count','a count (can be added up)'],['rate','a rate or percent'],['median','a median'],['category','a label']].map(([v,l])=>el('option',{value:v},l)));
   const combine=el('select',{});const many=el('div',{hidden:''},'Several rows share a place. ',combine);const result=el('div');
   const yesOnly=c=>{if(!c||!c.name||!table.cols[c.name])return false;const s=new Set(table.cols[c.name].map(v=>v.trim().toLowerCase()));return s.size===2&&s.has('')&&(s.has('y')||s.has('yes')||s.has('x'))};
   const setKind=()=>{const c=cols[+col.value];if(c){kind.value=c.kind;kind.disabled=!!c.count}blank.checked=false;blankRow.hidden=!yesOnly(c);many.hidden=true};col.onchange=setKind;kind.onchange=()=>many.hidden=true;
   const year=el('input',{type:'number',placeholder:'2025',style:'width:6em;font:inherit'});const blank=el('input',{type:'checkbox'});const blankRow=el('label',{hidden:''},blank,' Empty cells mean No');const sum=el('div');const tally=()=>{const r=O.report(ix,m,table);const s=m.summary;
    sum.replaceChildren(...[el('p',{class:r.missed?'bad':'ok'},`${num(r.matched)} of ${num(r.dataRows)} rows matched. ${num(r.missed)} did not. ${num(r.places_without_data)} places on the map have no row.`),
     r.codesFrom?el('p',{class:'bad'},`These codes look like the ${r.codesFrom} set; the map is ${ix.year}. ${num(r.same_code_other_ground)} rows keep a code whose area changed.`):null,
     r.uneven?el('p',{class:'bad'},`${num(r.uneven)} lines have more or fewer cells than the header. Check them.`):null,
     r.missed?el('details',{},el('summary',{},'Rows that did not match'),el('table',{},...r.missedRows.map(x=>{const fix=x.choices.length?el('select',{onchange:()=>{if(fix.value!==''&&O.settle(m,x.row-2,+fix.value))tally()}},el('option',{value:''},'pick the place\u2026'),...x.choices.map(c=>el('option',{value:c.place},c.label))):null;return el('tr',{},el('td',{},'line '+x.row),el('td',{},x.text),el('td',{},x.why,fix&&el('br'),fix))})),r.missed>r.missedRows.length?el('div',{},`and ${num(r.missed-r.missedRows.length)} more`):null):null].filter(Boolean))};
   const go=el('button',{class:'go',onclick:()=>{try{result.replaceChildren();const c=cols[+col.value],name=c.name;const v=O.series(ix,m,table,c,{kind:kind.value,combine:many.hidden?undefined:combine.value,blankAs:!blankRow.hidden&&blank.checked?'No':undefined});
     if(v.need){many.hidden=false;combine.replaceChildren(...v.choices.map(c=>el('option',{value:c},c==='sum'?'Add them up':'Use the last row')));result.append(el('p',{class:'bad'},`${num(v.many)} places have rows that disagree. Choose above, then show the map again.`));return}
     const all=v.outs.flat().filter(x=>x!==null);if(!all.length)throw Error('No matched row has a value in '+name+'.');
     const labels=v.kind==='category'?[...new Set(all)]:null;if(labels&&labels.length>8)throw Error(`${name} has ${labels.length} different labels. Colors stay readable up to 8.`);
     // one set of color steps for all years, so a change of color means a change of value
     const b=labels?labels.map((_,i)=>i).slice(1):O.breaks(all);const ramp=labels?['#4477aa','#ee6677','#228833','#ccbb44','#66ccee','#aa3377','#bbbbbb','#222255'].slice(0,labels.length):COLORS.slice(0,b.length+1);
     const many_=v.times.length>1;const when=el('select',{},...v.times.map((t,i)=>el('option',{value:i},t===null?'':String(t))));when.value=v.times.length-1;
     window.ownSeries={layer:p.layer,name,kind:v.kind,times:v.times,outs:v.outs,breaks:b,colors:ramp,labels,when:()=>+when.value};const paint=()=>{const i=+when.value,o=v.outs[i];api.labels=labels;opt.paint(p.layer,labels?o.map(x=>x===null?null:labels.indexOf(x)):o,b,ramp,name+(v.times[i]===null?'':' '+v.times[i]))};when.onchange=paint;paint();
     const key=labels||ramp.map((_,i)=>!b.length?'all values':i===0?'under '+num(b[0]):i===b.length?num(b[i-1])+' and up':num(b[i-1])+' to under '+num(b[i]));
     result.append(...[many_?el('p',{},'Year shown ',when):null,el('div',{class:'key'},el('b',{},name),...key.map((l,i)=>el('div',{},el('i',{style:'background:'+ramp[i]}),l)),el('div',{},el('i',{style:'background:#e6e6e6'}),'no data')),
      v.notNumbers?el('p',{class:'bad'},`${num(v.notNumbers)} matched cells are not numbers and were left out.`):null,
      v.noYear?el('p',{class:'bad'},`${num(v.noYear)} matched rows have no year and were left out.`):null,
      opt.save?el('p',{},...(v.times[0]===null?['Year of these figures ',year,' ']:[]),el('button',{onclick:async e=>{const btn=e.currentTarget;const times=v.times[0]===null?[+year.value]:v.times;if(times.some(y=>!Number.isInteger(y)||y<1700||y>2200)){tell('Type the year of these figures first.');msg.className='bad';return}tell('');btn.disabled=true;try{const blob=await opt.save(p.layer,{name,kind:v.kind,times,outs:v.outs,labels});const a=el('a',{href:URL.createObjectURL(blob),download:name.replace(/[^\w-]+/g,'-')+'-'+p.layer+'.lfcp'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4);btn.textContent='Saved ('+num(Math.ceil(blob.size/1024))+' KB)'}catch(x){fail(x);btn.disabled=false}}},'Save this layer to a file')):null].filter(Boolean))}catch(e){result.replaceChildren(el('p',{class:'bad'},e.message))}}},'Show on the map');
   body.replaceChildren(...(p.doubt?[el('p',{class:'bad'},`Check this: nothing says ${[].concat(p.spec.code).join(' + ')} holds place codes. Plain numbers may only look like codes.`)]:[]),sum,el('h3',{},'2. What to show'),el('div',{},col,' is ',kind),blankRow,many,el('p',{},go),result);tally();setKind()};
  one(props[0])};
 api.load=load;return api}})(window);
