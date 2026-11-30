// Exact file sizes of a candidate build on the held-out slices vs Parquet zstd-3 (byte counts only; no timing).
// usage: node sizes.cjs build.js [build2.js ...]
const fs=require('fs'),vm=require('vm'),path=require('path');const OUT=path.join(__dirname,'..','out');
const pq=JSON.parse(fs.readFileSync(path.join(OUT,'baseline-parquet.json')));
function load(nm){const ab=fs.readFileSync(path.join(__dirname,nm+'.cols'));const hl=ab.readUInt32LE(0);const h=JSON.parse(ab.subarray(4,4+hl));const b0=(4+hl+7)&~7;const cols={};
 for(const c of h.cols){const s=ab.subarray(b0+c.off,b0+c.off+c.len);cols[c.name]=c.kind==='num'?new Float64Array(s.buffer.slice(s.byteOffset,s.byteOffset+s.length)):JSON.parse(s);}return {rows:h.rows,cols};}
(async()=>{const sets=['sec_num','sec_pre','ecom','sba'];const data={};for(const s of sets)data[s]=load(s);
 for(const f of process.argv.slice(2)){const saved=globalThis.module;vm.runInThisContext('(function(module){'+fs.readFileSync(f,'utf8')+'\n})(undefined)');const C=globalThis.LFCP_CODEC;await C.init();const row=[C.name+' '+C.version];
  for(const s of sets){const b=await C.write(data[s].cols,data[s].rows);row.push(s+' '+b.length+' ('+(b.length/pq[s].parquet_zstd3).toFixed(3)+' of Parquet)');}
  console.log(row.join(' | '));}process.exit(0);})();
