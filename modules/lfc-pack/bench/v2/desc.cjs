const fs=require('fs'),vm=require('vm'),path=require('path');
vm.runInThisContext('(function(module){'+fs.readFileSync(process.env.B||'lfcp2.js','utf8')+'\n})(undefined)');
function load(nm){const ab=fs.readFileSync(nm+'.cols');const hl=ab.readUInt32LE(0);const h=JSON.parse(ab.subarray(4,4+hl));const b0=(4+hl+7)&~7;const cols={};
 for(const c of h.cols){const s=ab.subarray(b0+c.off,b0+c.off+c.len);cols[c.name]=c.kind==='num'?new Float64Array(s.buffer.slice(s.byteOffset,s.byteOffset+s.length)):JSON.parse(s);}return cols;}
(async()=>{await Lfcp2Core.init();for(const s of process.argv.slice(2)){const f=Lfcp2Core.pack(load(s));console.log(s,f.length);for(const d of Lfcp2Core.describe(f))console.log('  ',d.name.padEnd(30),d.kind,d.enc.padEnd(34),d.bytes);}process.exit(0)})();
