const fs=require('fs');const sets=['sba','ecom','sec_num','landreg'];const cols=[];
for(const s of sets){const js=JSON.parse(fs.readFileSync(`work/out/${s}.cols.json`));for(const [k,c] of Object.entries(js)){if(c.num)continue;cols.push(c.v.map(x=>x==null?'':x).join('\u0000'));}}
const blob=Buffer.from(cols.join('\u0001'),'utf8');fs.writeFileSync('blob.bin',blob);console.log('text columns',cols.length,'bytes',blob.length);
for(const form of ['base','strings','codes']){fs.writeFileSync(`m-${form}.html`,`<!doctype html><meta charset=utf-8><script>
const FORM='${form}';let KEEP=null;
(async()=>{const b=new Uint8Array(await (await fetch('/blob.bin')).arrayBuffer());const td=new TextDecoder();
 // split columns and values by scanning bytes, decoding each value separately (like a real reader)
 const cols=[];let cur=[],st=0;for(let i=0;i<=b.length;i++){const c=i<b.length?b[i]:1;if(c===0||c===1){cur.push([st,i]);st=i+1;if(c===1){cols.push(cur);cur=[];}}}
 if(FORM==='strings'){KEEP=cols.map(col=>col.map(([s,e])=>td.decode(b.subarray(s,e))));}
 else if(FORM==='codes'){KEEP=cols.map(col=>{const m=new Map(),words=[];const codes=new (col.length<65536?Uint32Array:Uint32Array)(col.length);
   col.forEach(([s,e],i)=>{const w=td.decode(b.subarray(s,e));let k=m.get(w);if(k===undefined){k=words.length;words.push(w);m.set(w,k);}codes[i]=k;});
   const c2=words.length<=256?Uint8Array.from(codes):words.length<=65536?Uint16Array.from(codes):codes;return {words,codes:c2};});}
 cols.length=0;
 await new Promise(r=>setTimeout(r,1500));if(self.gc)self.gc();await new Promise(r=>setTimeout(r,1500));
 const heap=performance.memory?performance.memory.usedJSHeapSize:null;
 fetch('/ready',{method:'POST',body:JSON.stringify({form:FORM,heap,ua:navigator.userAgent,kept:KEEP?KEEP.length:0})});})();
</script>`);}
