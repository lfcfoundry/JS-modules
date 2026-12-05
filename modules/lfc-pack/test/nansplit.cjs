// Copyright (c) 2026 LFC Foundry. MIT License. 1.8.2: number columns with empty cells split in WebAssembly (nansplit) write the same bytes as the JavaScript split (NaN, infinities, none, all empty).
const path=require('path'),lib=path.join(__dirname, '..', 'lfc-pack.js');
globalThis.__DCK=0;const J0=require(lib);delete require.cache[require.resolve(lib)];globalThis.__DCK=1;const J1=require(lib);
(async()=>{await J0.init();await J1.init();let s=3,r=()=>(s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296,n=0;
for(const rows of [100,1500,5000,40000]) for(const kind of ['nan','inf','both','none','allnan']) for (const o of [{level:3,blockBytes:65536},{level:3,blockBytes:2097152,numberTrial:false,tier:'save'}]){
 const v=Float64Array.from({length:rows},(_,i)=>{const t=r();if(kind!=='none'&&t<0.15)return kind==='inf'?Infinity:kind==='both'?(t<0.07?NaN:-Infinity):NaN;return kind==='allnan'?NaN:Math.round(r()*1e4)/100;});
 const a=await J0.packBlock({x:v,y:Int32Array.from({length:rows},(_,i)=>i%7)},o),b=await J1.packBlock({x:v,y:Int32Array.from({length:rows},(_,i)=>i%7)},o);
 if(Buffer.compare(Buffer.from(a),Buffer.from(b))!==0)throw new Error('diff '+rows+' '+kind);n++;}
console.log('nan ok',n);})().catch(e=>{console.error(e);process.exit(1)});
