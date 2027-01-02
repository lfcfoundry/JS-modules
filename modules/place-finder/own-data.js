/* own-data, a part of place-finder. Version 0.1.0 (API 0). MIT, Copyright (c) 2026 LFC Foundry. From the LFC-Gatlas map. */
// Your own table on a map: read it, propose how it matches, say what did not, give one value per place.
// No screen code here. Needs GeoJoin (geo-join.js). Nothing leaves the browser.
(function(root){'use strict';
const J=()=>root.GeoJoin||require('../lfcp-geo-2026.12.23/join/geo-join.js');
const MAX=5e6;
const columnNames=heads=>{const used=new Set(heads.map(h=>h.trim())),taken=new Set,names=heads.map((h,i)=>{const base=h.trim()||'column '+(i+1);let k=base,t=1;while(taken.has(k)||(k!==base&&used.has(k)))k=base+' '+(++t);taken.add(k);return k});return names};
// CSV / TSV / semicolon / pipe, or a JSON array of objects. Every cell stays text, so codes keep leading zeros.
const read=text=>{text=String(text).replace(/^\uFEFF/,'');if(!text.trim())throw Error('The file is empty.');
 if(/^\s*\[/.test(text)){let a;try{a=JSON.parse(text)}catch{throw Error('This list could not be read. Look for an empty entry, or a missing comma or bracket.')}if(!Array.isArray(a)||!a.length)throw Error('This is not a list of rows.');const gap=a.findIndex(r=>!r||typeof r!=='object');if(gap>=0)throw Error('Entry '+(gap+1)+' in this list is empty or is not a row. Remove it and try again.');const names=[...new Set(a.flatMap(Object.keys))];const cols={};for(const k of names)cols[k]=a.map(r=>r[k]===undefined||r[k]===null?'':String(r[k]));return{names,cols,rows:a.length,uneven:0}}
 let sep=',';{const seen={'\t':0,',':0,';':0,'|':0};let q=false,start=true;for(let i=0;i<text.length;i++){const h=text[i];if(q){if(h==='"'){if(text[i+1]==='"')i++;else q=false}continue}if(h==='\n'||h==='\r')break;if(h==='"'&&start)q=true;start=Object.hasOwn(seen,h);if(start)seen[h]++}let most=0;for(const s in seen)if(seen[s]>most){most=seen[s];sep=s}}
 const out=[];let row=[],c='',q=false;const n=text.length;
 for(let i=0;i<n;i++){const ch=text[i];
  if(q){if(ch==='"'){if(text[i+1]==='"'){c+='"';i++}else q=false}else c+=ch;continue}
  if(ch==='"'&&c==='')q=true;else if(ch===sep){row.push(c);c=''}else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(c);c='';if(row.length>1||row[0]!=='')out.push(row);row=[];if(out.length>MAX)throw Error('Too many rows.')}else c+=ch}
 if(q)throw Error('A quote is never closed, so the file cannot be read safely.');
 if(c!==''||row.length){row.push(c);out.push(row)}
 if(out.length<2)throw Error('The file needs a header line and at least one row.');
 const names=columnNames(out[0]);
 const cols={};let uneven=0;for(const k of names)cols[k]=new Array(out.length-1);
 for(let r=1;r<out.length;r++){const l=out[r];if(l.length!==names.length&&!(sep==='\t'&&r===out.length-1&&l.length<names.length))uneven++;for(let i=0;i<names.length;i++)cols[names[i]][r-1]=l[i]===undefined?'':l[i]}
 return{names,cols,rows:out.length-1,uneven}};
// One number, or null for blank, or undefined for "not a number". Never guesses at 1.234,5 style.
// plain(s): 1 = a number written plainly (12, -3.50), 2 = starts with a letter that no number or blank starts with, 0 = look closer
const plain=s=>{if(typeof s!=='string')return 0;const n=s.length;if(!n||n>20)return 0;let c=s.charCodeAt(0),i=0;if(c>64&&c<91&&c!==78||c>96&&c<123&&c!==110)return 2;if(c===43||c===45)i=1;let d=0,p=0;for(;i<n;i++){c=s.charCodeAt(i);if(c>47&&c<58)d++;else if(c===46&&!p)p=1;else return 0}return d?1:0};
const number=s=>{const q=plain(s);if(q)return q===1?Number(s):undefined;let t=String(s).trim();if(t===''||/^(na|n\/a|null|-|\*+|\(x\)|\(d\))$/i.test(t))return null;let neg=false;if(/^\(.*\)$/.test(t)){neg=true;t=t.slice(1,-1)}t=t.replace(/^([+-]?)\$/,'$1').replace(/%$/,'');if(/^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(t))t=t.replace(/,/g,'');if(!/^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(t))return undefined;const v=Number(t);return Number.isFinite(v)?(neg?-v:v):undefined};
const look=(table,name)=>{const c=table.cols[name];let num=0,blank=0,bad=0,zero=0,dec=0,pct=0;for(const s of c){const q=plain(s);if(q===2){bad++;continue}if(q){const v=Number(s);num++;if(s.charCodeAt(0)===48&&s.length>1&&s.charCodeAt(1)!==46)zero++;if(!Number.isInteger(v)||v<0)dec++;continue}const v=number(s);if(v===null)blank++;else if(v===undefined)bad++;else{num++;if(/^0\d/.test(s.trim()))zero++;if(!Number.isInteger(v)||v<0)dec++;if(/%\s*$/.test(s))pct++}}
 const numeric=num>0&&bad<=num*.02&&!zero;
 let kind=!numeric?'category':/median|middle/i.test(name)?'median':pct||dec||/rate|percent|pct|share|per |per_|avg|average|mean|ratio|density|index|score|age/i.test(name)?'rate':'count';
 return{name,numeric,kind,blank,notNumbers:numeric?bad:0}};
// map: G of an opened map. Returns the index used for matching.
const places=async(G,layer,year,old,zips)=>{const ix=J().index({layer,year,old,zips,id:await G.column('GEOID'),name:await G.column('NAME'),full:await G.column('FULLNAME').catch(()=>undefined)});
 // state postal abbreviations ("OH") count as the state's name
 if(layer==='state')for(const[a,f]of J().states){const r=ix.code.get(f);if(r!==undefined){if(!ix.exact.has(a))ix.exact.set(a,r);if(!ix.spell.has(a.toLowerCase()))ix.spell.set(a.toLowerCase(),r)}}
 return ix};
// A column of small numbers can pass for codes (a score of 4 is not Arizona). Trust a code column only if its header says so or it keeps leading zeros.
const HINT=/fips|geo.?id|code|zip|zcta|postal|tract|county|state|place|district|(^|[ _])(id|st|cty)($|[ _])/i;
const doubtful=(table,spec)=>spec.zip!==undefined?!J().ZIPNAME.test(spec.zip)&&!table.cols[spec.zip].some(v=>/^0\d/.test(v.trim())||/^(ZCTA|86\w*US)/i.test(v.trim())):spec.code!==undefined&&[].concat(spec.code).some(c=>!HINT.test(c)&&!table.cols[c].some(v=>/^0\d/.test(v.trim())));
// Best ways to match, each already run on the whole table so the counts shown are the real ones.
// A good ZIP column says more than the state beside it.
// Numbers that fit ZIP codes better than county codes are never trusted as county codes.
const propose=(indexes,table)=>{const all=J().guess(indexes,table.cols).filter(g=>!g.spec.lon).map(g=>({...g,doubt:doubtful(table,g.spec)})),zips=all.filter(g=>g.spec.zip);for(const g of all)if(g.layer==='county'&&zips.some(z=>z.spec.zip===g.spec.code&&z.matched>g.matched))g.doubt=true;const zip=all.some(g=>g.spec.zip&&!g.doubt&&g.matched>=.9),late=g=>zip&&g.layer==='state'?1:0;return all.sort((a,b)=>a.doubt-b.doubt||late(a)-late(b)||b.score-a.score).slice(0,3).map(g=>{const ix=indexes.find(i=>i.layer===g.layer);const m=J().match(ix,table.cols,g.spec);const share=m.summary.matched/table.rows;return{layer:g.layer,spec:g.spec,match:m,share,doubt:g.doubt,sure:!g.doubt&&share>=.9}})};
const used=spec=>new Set([].concat(spec.code||[],spec.zip||[],spec.name||[],spec.parent||[]));
const valueColumns=(table,spec)=>{const u=used(spec);return table.names.filter(n=>!u.has(n)).map(n=>look(table,n))};
// One value per place. combine: how to treat several rows for one place: undefined (must agree), 'sum' (counts only), 'mean', 'last'.
// A column is read once, however many years share it (seen keeps it between years).
const readColumn=(table,name,kind,blankAs)=>{kind=kind||look(table,name).kind;const raw=blankAs&&kind==='category'?table.cols[name].map(s=>s.trim()===''?blankAs:s):table.cols[name];
 const bad=[];const v=kind==='category'||kind==='text'?raw:raw.map((s,i)=>{const x=number(s);if(x===undefined){bad.push(i);return null}return x});return{kind,v,bad}};
// a rate given for different ZIP codes of one county; the same ZIP listed again is only a repeat
const severalZips=(m,v,kind)=>{if(!m.zip||kind!=='rate'&&kind!=='median')return false;const seen=new Map;for(let i=0;i<v.length;i++){const r=m.rows[i];if(r<0||v[i]===null)continue;const z=seen.get(r);if(z===undefined)seen.set(r,m.zips[i]);else if(z!==m.zips[i])return true}return false};
const values=(ix,m,table,name,{kind,combine,blankAs,seen}={})=>{let c=seen&&seen.get(name);if(!c){c=readColumn(table,name,kind,blankAs);seen&&seen.set(name,c)}
 kind=c.kind;const v=c.v;let notNumbers=0;for(const i of c.bad)if(m.rows[i]>=0)notNumbers++;
 const n=new Int32Array(ix.n);for(const r of m.rows)if(r>=0)n[r]++;let many=0;for(const k of n)if(k>1)many++;
 if(many&&!combine){const first=new Array(ix.n);for(let i=0;i<v.length;i++){const r=m.rows[i];if(r<0||v[i]===null||v[i]==='')continue;if(first[r]===undefined)first[r]=v[i];else if(first[r]!==v[i]&&severalZips(m,v,kind))throw Error('Several of these ZIP codes are in one county, and a '+kind+' cannot be added up. If '+name+' can be added up, like orders or dollars, change it to a count above.');else if(first[r]!==v[i])return{need:'combine',many,kind,choices:kind==='count'?['sum','last']:['last']}}}
 const out=J().gather(ix,m,v,{kind,take:combine});let filled=0;for(const x of out)if(x!==null)filled++;return{kind,out,filled,many,notNumbers}};
// Color classes with equal counts of places. Ties never split one value into two colors.
const breaks=(out,k=5)=>{const s=out.filter(x=>typeof x==='number').sort((a,b)=>a-b);if(!s.length)return[];const b=[];for(let i=1;i<k;i++){const q=s[Math.floor(i*s.length/k)];if(q>s[0]&&q!==b[b.length-1])b.push(q)}return b};
const classOf=(x,b)=>{let i=0;while(i<b.length&&x>=b[i])i++;return i};
const report=(ix,m,table,limit=200)=>({...m.summary,zip:!!m.zip,split:m.split||0,uneven:table.uneven,codesFrom:m.codesFrom,missedRows:m.missed.slice(0,limit).map((r,i)=>({row:r+2,why:m.why[i],text:table.names.slice(0,4).map(n=>table.cols[n][r]).join(' | '),choices:(m.unclear.get(r)||[]).slice(0,8).map(p=>({place:p,label:(ix.full&&ix.full[p]||ix.name[p])+' ('+ix.id[p]+')'}))}))});
// A person settles one row that fit several places.
const settle=(m,row,place)=>{const i=m.missed.indexOf(row);if(i<0)return false;m.rows[row]=place;m.how[row]=1;m.missed.splice(i,1);m.why.splice(i,1);m.unclear.delete(row);m.summary.matched++;m.summary.missed--;const u=m.unfilled.indexOf(place);if(u>=0){m.unfilled.splice(u,1);m.summary.places_without_data--}return true};
// Points: a latitude and a longitude column (by name, with numbers that fit).
const pointColumns=table=>{const pick=(re,lim)=>table.names.find(n=>{if(!re.test(n.trim()))return false;let good=0,all=0;for(const s of table.cols[n]){const v=number(s);if(v===null)continue;all++;if(typeof v==='number'&&Math.abs(v)<=lim)good++}return all>0&&good>=all*.9});
 const lon=pick(/^(lon|lng|long|longitude|intptlong?|(.*[ _])(lon|lng|longitude))$/i,180),lat=pick(/^(lat|latitude|intptlat|(.*[ _])(lat|latitude))$/i,90);return lon&&lat?{lon,lat}:null};
// view: all outlines of the most exact map of this layer; ids: that map's codes. Rows come back as places of ix.
const matchPoints=(ix,view,ids,table,spec)=>{const place=Int32Array.from(view.place,r=>{const q=ix.code.get(String(ids[r]));if(q===undefined)throw Error('The exact outlines and the map do not list the same places.');return q});
 const at=c=>table.cols[c].map(s=>{const v=number(s);return typeof v==='number'?v:null});return J().points(ix,{...view,place},at(spec.lon),at(spec.lat))};
// Several years: either one year column (one row per place and year) or one column per year (pop2020, pop2021).
const isYear=s=>typeof s==='string'&&s.length===4?yearIn(s):/^(1[89]|20|21)\d\d$/.test(String(s).trim());
const yearIn=s=>{const a=s.charCodeAt(0),b=s.charCodeAt(1),c=s.charCodeAt(2),d=s.charCodeAt(3);return(a===49&&(b===56||b===57)||a===50&&(b===48||b===49))&&c>47&&c<58&&d>47&&d<58};
const yearColumn=table=>table.names.find(n=>/^((fiscal|data|calendar)[ _]?)?(year|yr)$/i.test(n.trim())&&table.cols[n].some(isYear)&&table.cols[n].every(v=>v.trim()===''||isYear(v)))||null;
const choices=(table,spec)=>{const u=used(spec);if(spec.lon){u.add(spec.lon);u.add(spec.lat)}const yc=yearColumn(table);let listed=null;const yearsOf=()=>{if(!yc)return null;listed||=[...new Set(table.cols[yc].filter(isYear))].map(Number);return[...new Set(listed)].sort((a,b)=>a-b)};const free=table.names.filter(n=>!u.has(n)&&n!==yc);
 const groups=new Map;for(const n of free){const m=n.match(/(?<!\d)(1[89]|20|21)\d\d(?!\d)/g);if(!m||m.length!==1)continue;const stem=n.replace(m[0],'#');if(!groups.has(stem))groups.set(stem,{});groups.get(stem)[m[0]]=n}
 const out=[],inWide=new Set;for(const[stem,by]of groups){const years=Object.keys(by).map(Number).sort((a,b)=>a-b);if(years.length<2)continue;const l=years.map(y=>look(table,by[y]));if(!l.every(c=>c.numeric))continue;years.forEach(y=>inWide.add(by[y]));
  const name=stem.replace('#','').replace(/^[ _\-]+|[ _\-]+$/g,'')||'value';out.push({name,label:`${name}, ${years[0]} to ${years[years.length-1]}`,kind:look({cols:{[name]:years.flatMap(y=>table.cols[by[y]])}},name).kind,wide:by,years})}
 for(const n of free)if(!inWide.has(n)){const c=look(table,n);const years=yearsOf();out.push({name:n,label:n,kind:c.kind,yearColumn:yc,years})}
 if(spec.lon||spec.zip)out.push({name:'rows',label:'how many rows fall in each place',kind:'count',count:true,yearColumn:yc,years:yearsOf()});
 return out};
// One list of values per year (or a single list). A place never mixes years.
const series=(ix,m,table,choice,{kind,combine,blankAs}={})=>{kind=kind||choice.kind;const times=choice.years&&choice.years.length?choice.years:[null];const outs=[];let notNumbers=0,need=null,noYear=0;
 if(choice.yearColumn)table.cols[choice.yearColumn].forEach((y,i)=>{if(m.rows[i]>=0&&!isYear(y))noYear++});
 const yearOf=choice.yearColumn&&table.cols[choice.yearColumn].map(Number),seen=new Map;
 for(const t of times){const mt=choice.yearColumn&&t!==null?{...m,rows:m.rows.map((r,i)=>yearOf[i]===t?r:-1)}:m;
  if(choice.count){outs.push(J().gather(ix,mt,mt.rows,{kind:'count',take:'count'}));continue}
  const name=choice.wide?choice.wide[t]:choice.name;const v=values(ix,mt,table,name,{kind,combine,blankAs,seen});if(v.need){if(!need||v.choices.length<need.choices.length)need=v;continue}outs.push(v.out);notNumbers+=v.notNumbers}
 if(need)return need;return{kind,times,outs,notNumbers,noYear}};
const api={MAX,columnNames,read,number,look,places,propose,valueColumns,values,breaks,classOf,report,settle,pointColumns,matchPoints,isYear,yearColumn,choices,series};root.OwnData=api;if(typeof module!=='undefined')module.exports=api})(typeof window!=='undefined'?window:globalThis);
