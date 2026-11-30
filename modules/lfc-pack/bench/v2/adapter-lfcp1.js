// Adapter: today's LFCP format 1 (lfc-pack), table data as Workbench writes columns (packColumnsParallel, default options).
(function(){const L=LfcPack;globalThis.LFCP_CODEC={
 name:'lfcp1', version:L.version||'?',
 init:async()=>{await L.init();},
 write:async(cols)=>L.packColumnsParallel(cols),
 open:(b)=>L.open(b),
 readOne:async(b,name)=>{const r=L.unpackColumns(b,{keys:[name],nulls:'NaN'});return r;},
 readAll:async(b)=>L.unpackColumns(b,{nulls:'NaN'}),
 // turns a readAll result into {name: array} for the round-trip check
 flat:(r)=>{const out={};const blocks=Array.isArray(r)?r:[r];for(const bl of blocks){for(const k of Object.keys(bl.cols)){(out[k]=out[k]||[]).push(bl.cols[k]);}}
   for(const k in out){const parts=out[k];const n=parts.reduce((a,p)=>a+p.length,0);const a=new Array(n);let o=0;for(const p of parts){for(let i=0;i<p.length;i++)a[o++]=p[i];}out[k]=a;}return out;}
};})();
