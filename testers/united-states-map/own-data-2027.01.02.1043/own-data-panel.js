// The "Your data" panel. Host gives it opened maps and a paint call; it never sends anything anywhere.
// job: an OwnDataJob (own-data-job.js), which reads and matches the table away from the page.
// OwnDataPanel(element, {job, layers:[{layer:'county',year:2024,G,old}], paint(layer, out, breaks, colors, name), save(layer, {name, kind, times, outs: one list per time of one value per place row, labels}) -> Blob})
(function(root){'use strict';const O=root.OwnData;
const COLORS=['#eff3ff','#bdd7e7','#6baed6','#3182bd','#08519c'];
const CSS=`.od{font:14px/1.4 system-ui,sans-serif;color:#1c2430}.od h3{font-size:15px;margin:12px 0 6px}.od select,.od button,.od textarea{font:inherit;max-width:100%}.od textarea{width:100%;height:70px;box-sizing:border-box}.od button{padding:8px 12px;border-radius:8px;border:1px solid #9aa4b2;background:#fff;cursor:pointer}.od button.go{background:#1553a1;color:#fff;border-color:#1553a1}.od .bad{color:#9b1c1c}.od .ok{color:#14632a}.od table{border-collapse:collapse;width:100%;font-size:13px}.od td{border-top:1px solid #dde2ea;padding:3px 6px;vertical-align:top}.od .drop{border:2px dashed #9aa4b2;border-radius:10px;padding:14px;text-align:center}.od .key i{display:inline-block;width:14px;height:14px;margin-right:6px;vertical-align:-2px;border:1px solid #888}`;
const el=(t,a={},...k)=>{const e=document.createElement(t);for(const[x,v]of Object.entries(a))if(x.startsWith('on'))e[x]=v;else if(x==='class')e.className=v;else e.setAttribute(x,v);e.append(...k.filter(x=>x!==null&&x!==undefined));return e};
const say=spec=>spec.zip?'ZIP codes in '+spec.zip:spec.lon?'points from '+spec.lat+' and '+spec.lon:spec.code?'code in '+[].concat(spec.code).join(' + '):'name in '+spec.name+(spec.parent?', within '+spec.parent:'');
const num=x=>typeof x==='number'?x.toLocaleString('en-US',{maximumFractionDigits:2}):String(x);
root.OwnDataPanel=(host,opt)=>{if(!document.getElementById('od-css'))document.head.append(el('style',{id:'od-css'},CSS));
 const api={labels:null};const job=opt.job||{call:root.OwnDataJob.make(O,(t,mark)=>job.tell(t,mark),()=>new Promise(r=>setTimeout(r)))};let placed=null,rows=0,run=0;const out=el('div'),msg=el('div',{role:'status'});
 const file=el('input',{type:'file',accept:'.csv,.tsv,.txt,.json',onchange:()=>file.files[0]&&take(file.files[0])});
 const paste=el('textarea',{placeholder:'or paste rows here, with a header line'});
 const drop=el('div',{class:'drop',ondragover:e=>e.preventDefault(),ondrop:e=>{e.preventDefault();e.dataTransfer.files[0]&&take(e.dataTransfer.files[0])}},el('div',{},'Choose or drop a table (CSV, TSV or JSON). It stays on this device.'),file);
 host.replaceChildren(el('div',{class:'od'},el('h3',{},'Your data'),drop,paste,el('button',{onclick:()=>load(paste.value)},'Use pasted rows'),msg,out));
 const fail=e=>{msg.className='bad';msg.textContent=e.message||String(e)};
 const tell=t=>{msg.className='';msg.textContent=t};
// the map's places go to the helper as soon as the panel opens, so the first table need not wait for them
 const ready=()=>placed||=(async()=>job.call('places',await Promise.all(opt.layers.map(async l=>({layer:l.layer,year:l.year,old:l.old,zips:l.zips,cols:{GEOID:await l.G.column('GEOID'),NAME:await l.G.column('NAME'),FULLNAME:await l.G.column('FULLNAME').catch(()=>undefined)}})))))().catch(e=>{placed=null;throw e});
 if(job.helper)ready().catch(()=>{});
 const take=async f=>{if(f.size>200e6){run++;out.replaceChildren();return fail(Error('This file is over 200 MB. Trim it to the columns you need.'))}await load(f,'Reading '+f.name+'\u2026')};
 const load=async(source,says)=>{const me=++run;out.replaceChildren();job.tell=(t,mark)=>{if(me===run&&mark===me)tell(t)};try{tell(says||'Reading the table\u2026');
   await ready();if(me!==run)return;
   const pts=await job.call('load',source,me);if(me!==run)return;
   if(pts)for(const l of opt.layers.filter(l=>l.exact)){tell('Finding which '+l.layer+' holds each point\u2026');l.shapes||=await l.exact();if(me!==run)return;await job.call('points',l.layer,pts,l.shapes.view,l.shapes.ids);if(me!==run)return}
   const w=await job.call('ways');if(me!==run)return;rows=w.rows;api.found=w;if(!w.ways.length)throw Error('No column here looks like a place (a state, county, ZIP or other code or name).');tell('');show(w.ways)}catch(e){if(me===run)fail(e)}};
 const show=props=>{const pick=el('select',{onchange:()=>one(+pick.value)},...props.map((p,i)=>el('option',{value:i},`${p.layer}: ${say(p.spec)} (${num(p.matched)} of ${num(rows)} rows)`)));
  const body=el('div');out.replaceChildren(el('h3',{},'1. Match to places'),pick,body);
  let now=0;const mine=run;const one=async at=>{const p=props[at],me=++now,here=()=>me===now&&mine===run;body.replaceChildren('Looking at the columns\u2026');let way;try{way=await job.call('way',at)}catch(e){if(here())fail(e);return}if(!here())return;
   const cols=way.choices;const col=el('select',{},...cols.map((c,i)=>el('option',{value:i},c.label)));
   const kind=el('select',{},...[['count','a count (can be added up)'],['rate','a rate or percent'],['median','a median'],['category','a label']].map(([v,l])=>el('option',{value:v},l)));
   const combine=el('select',{});const many=el('div',{hidden:''},'Several rows share a place. ',combine);const result=el('div');
   const setKind=()=>{const c=cols[+col.value];if(c){kind.value=c.kind;kind.disabled=!!c.count}blank.checked=false;blankRow.hidden=!(c&&c.yes);many.hidden=true};col.onchange=setKind;kind.onchange=()=>many.hidden=true;
   const year=el('input',{type:'number',placeholder:'2025',style:'width:6em;font:inherit'});const blank=el('input',{type:'checkbox'});const blankRow=el('label',{hidden:''},blank,' Empty cells mean No');const sum=el('div');const tally=r=>{
    sum.replaceChildren(...[el('p',{class:r.missed?'bad':'ok'},`${num(r.matched)} of ${num(r.dataRows)} rows matched. ${num(r.missed)} did not. ${num(r.places_without_data)} places on the map have no row.`),
     r.zip?el('p',{},'Each ZIP code is shown in the county where most of its people live.'+(r.split?` ${num(r.split)} rows have a ZIP code that reaches well into another county.`:'')):null,
     r.codesFrom?el('p',{class:'bad'},`These codes look like the ${r.codesFrom} set; the map is ${p.mapYear}. ${num(r.same_code_other_ground)} rows keep a code whose area changed.`):null,
     r.uneven?el('p',{class:'bad'},`${num(r.uneven)} lines have more or fewer cells than the header. Check them.`):null,
     r.missed?el('details',{},el('summary',{},'Rows that did not match'),el('table',{},...r.missedRows.map(x=>{const fix=x.choices.length?el('select',{onchange:async()=>{if(fix.value==='')return;try{const r=await job.call('settle',at,x.row-2,+fix.value);if(r&&here())tally(r)}catch(e){if(here())fail(e)}}},el('option',{value:''},'pick the place\u2026'),...x.choices.map(c=>el('option',{value:c.place},c.label))):null;return el('tr',{},el('td',{},'line '+x.row),el('td',{},x.text),el('td',{},x.why,fix&&el('br'),fix))})),r.missed>r.missedRows.length?el('div',{},`and ${num(r.missed-r.missedRows.length)} more`):null):null].filter(Boolean))};
   const go=el('button',{class:'go',onclick:async()=>{go.disabled=col.disabled=kind.disabled=blank.disabled=combine.disabled=true;try{result.replaceChildren();const c=cols[+col.value],name=c.name;const v=await job.call('series',at,c,{kind:kind.value,combine:many.hidden?undefined:combine.value,blankAs:!blankRow.hidden&&blank.checked?'No':undefined});if(!here())return;
     if(v.need){many.hidden=false;combine.replaceChildren(...v.choices.map(c=>el('option',{value:c},c==='sum'?'Add them up':'Use the last row')));result.append(el('p',{class:'bad'},`${p.spec.zip?num(v.many)+' counties hold several of these rows. Choose above how to combine them':num(v.many)+' places have rows that disagree. Choose above'}, then show the map again.`));return}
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
      opt.save?el('p',{},...(v.times[0]===null?['Year of these figures ',year,' ']:[]),el('button',{onclick:async e=>{const btn=e.currentTarget;const times=v.times[0]===null?[+year.value]:v.times;if(times.some(y=>!Number.isInteger(y)||y<1700||y>2200)){tell('Type the year of these figures first.');msg.className='bad';return}tell('');btn.disabled=true;try{const blob=await opt.save(p.layer,{name,kind:v.kind,times,outs:v.outs,labels});const a=el('a',{href:URL.createObjectURL(blob),download:name.replace(/[^\w-]+/g,'-')+'-'+p.layer+'.lfcp'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4);btn.textContent='Saved ('+num(Math.ceil(blob.size/1024))+' KB)'}catch(x){fail(x);btn.disabled=false}}},'Save this layer to a file')):null].filter(Boolean))}catch(e){if(here())result.replaceChildren(el('p',{class:'bad'},e.message))}finally{go.disabled=col.disabled=blank.disabled=combine.disabled=false;kind.disabled=!!(cols[+col.value]||{}).count}}},'Show on the map');
   body.replaceChildren(...(p.doubt?[el('p',{class:'bad'},`Check this: nothing says ${[].concat(p.spec.zip||p.spec.code).join(' + ')} holds place codes. Plain numbers may only look like codes.`)]:[]),sum,el('h3',{},'2. What to show'),el('div',{},col,' is ',kind),blankRow,many,el('p',{},go),result);tally(way.report);setKind()};
  one(0)};
 api.load=load;return api}})(window);
