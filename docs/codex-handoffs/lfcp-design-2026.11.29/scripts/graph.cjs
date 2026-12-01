const fs=require('fs'),z=require('zlib');const Z=b=>z.zstdCompressSync(Buffer.from(b),{params:{[z.constants.ZSTD_c_compressionLevel]:3}}).length;
const out='work/out/';
function emit(name,nodes,links){ // nodes: [{id,...}], links: [{source,target,...}]
 const idx=new Map(nodes.map((n,i)=>[n.id,i]));const nk=Object.keys(nodes[0]),lk=Object.keys(links[0]).filter(k=>k!=='source'&&k!=='target');
 const nc={};for(const k of nk){const v=nodes.map(n=>n[k]??null);nc[k]={num:v.every(x=>typeof x==='number'||x==null),v};}
 fs.writeFileSync(out+name+'_nodes.cols.json',JSON.stringify(nc));
 const mk=(L,tag)=>{const c={src:{num:true,v:L.map(l=>idx.get(l.source))},dst:{num:true,v:L.map(l=>idx.get(l.target))}};for(const k of lk){const v=L.map(l=>l[k]??null);c[k]={num:v.every(x=>typeof x==='number'||x==null),v};}fs.writeFileSync(out+name+'_links'+tag+'.cols.json',JSON.stringify(c));};
 mk(links,'');const s=links.slice().sort((a,b)=>idx.get(a.source)-idx.get(b.source)||idx.get(a.target)-idx.get(b.target));mk(s,'_csr');
 const json=JSON.stringify({nodes,links});console.log(name,'nodes',nodes.length,'links',links.length,'json',json.length,'json zstd3',Z(json));}
const t=JSON.parse(fs.readFileSync('../../../../netflow-map/test/maps/netflow-test-map-30000.json'));emit('nf_test',t.nodes,t.links);
const rows=z.gunzipSync(fs.readFileSync('../../../../netflow-map/docs/testers/sba-50k.csv.gz')).toString().split(/\r?\n/).slice(1).filter(Boolean).map(l=>{const m=l.match(/^("(?:[^"]|"")*"|[^,]*),(.*)$/);if(!m)return null;return [m[1].replace(/^"|"$/g,'').replace(/""/g,'"'),m[2]];}).filter(Boolean);
const ids=new Map();rows.forEach(([a,b])=>{if(!ids.has('r:'+a))ids.set('r:'+a,{id:'r:'+a,label:a,group:'recipient'});if(!ids.has('z:'+b))ids.set('z:'+b,{id:'z:'+b,label:b,group:'zip'});});
const agg=new Map();rows.forEach(([a,b])=>{const k='r:'+a+'\u0000z:'+b;agg.set(k,(agg.get(k)||0)+1)});const links=[...agg].map(([k,w])=>{const [s,t]=k.split('\u0000');return {source:s,target:t,weight:w};});
emit('nf_sba',[...ids.values()],links);
