/* Copyright (c) 2026 LFC Foundry. MIT License. */
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('node:zlib');
const decode=require('../../../../modules/ppmd-decode/ppmd-decode-with-wasm.js');
const base='work/task-a';
function pages(raw,target){const rows=raw.toString('utf8').split('\0'),out=[];let chunks=[],size=0;
 for(let i=0;i<rows.length;i++){const b=Buffer.from(rows[i]+(i+1<rows.length?'\0':''),'utf8');if(chunks.length&&size+b.length>target){out.push(Buffer.concat(chunks));chunks=[];size=0;}chunks.push(b);size+=b.length;}
 if(chunks.length)out.push(Buffer.concat(chunks));return out;}
const man=JSON.parse(fs.readFileSync(path.join(base,'ppmd-variants.json'),'utf8'));let failures=0;
for(const v of man.variants){
 const raw=fs.readFileSync(v.dataset==='wiki'?'work/data/wikitext.bin':'work/data/openfoodfacts-ingredients.bin');let expect;
 if(v.name.startsWith('hybrid-')){const first=pages(raw,1024*1024)[0],firstRows=first.toString('utf8').split('\0').length-1,rest=Buffer.from(raw.toString('utf8').split('\0').slice(firstRows).join('\0'),'utf8');expect=[first,...pages(rest,4*1024*1024)];}
 else expect=pages(raw,v.targetPageMiB*1024*1024);
 let bytes=0,h=crypto.createHash('sha256'),failure='';
 if(expect.length!==v.frames.length)failure='manifest page count mismatch';
 for(let i=0;!failure&&i<expect.length;i++){
  const p=fs.readFileSync(path.join(base,v.frames[i].url.slice(1))),codec=v.frames[i].codec||'ppmd';let out;
  try{out=codec==='zstd'?zlib.zstdDecompressSync(p):decode(p,expect[i].length,man.order,man.memoryBytes);}
  catch(e){failure='frame '+i+' decoder error: '+e.message;break;}
  const b=Buffer.from(out);if(!b.equals(expect[i])){failure='frame '+i+' bytes differ';break;}bytes+=b.length;h.update(b);
 }
 if(!failure&&(bytes!==raw.length||h.digest('hex')!==crypto.createHash('sha256').update(raw).digest('hex')))failure='whole-file round-trip mismatch';
 if(failure){v.roundTrip='FAILED: '+failure;failures++;console.log(v.dataset,v.name,v.roundTrip);}
 else{v.roundTrip='byte-identical; PPMd frames decoded by ppmd-decode 1.7.0 ('+decode.engine+'), zstd frames by Node zlib';console.log(v.dataset,v.name,'roundTrip byte-identical');}
}
fs.writeFileSync(path.join(base,'ppmd-variants.json'),JSON.stringify(man,null,2)+'\n');
if(failures)process.exitCode=1;
