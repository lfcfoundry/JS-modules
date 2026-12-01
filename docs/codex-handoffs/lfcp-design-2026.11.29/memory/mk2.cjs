const fs=require('fs');
for(const form of ['base','strings','codes','bytes','hybrid']){fs.writeFileSync(`m2-${form}.html`,`<!doctype html><meta charset=utf-8><script>
const FORM='${form}';let KEEP=[];
(async()=>{const b=new Uint8Array(await (await fetch('/blob.bin')).arrayBuffer());const td=new TextDecoder();
 // walk one column at a time, no temporary list of all values
 let st=0;for(let i=0;i<=b.length;){let j=i;const ends=[];while(true){const c=j<b.length?b[j]:1;if(c===0||c===1){ends.push(j);if(c===1)break;}j++;}
   const n=ends.length;const val=k=>{const s=k?ends[k-1]+1:i,e=ends[k];return [s,e];};
   if(FORM==='strings'){const a=new Array(n);for(let k=0;k<n;k++){const [s,e]=val(k);a[k]=td.decode(b.subarray(s,e));}KEEP.push(a);}
   else if(FORM!=='base'){ // count distinct by bytes
     const m=new Map();const codes=new Uint32Array(n);const words=[];for(let k=0;k<n;k++){const [s,e]=val(k);const w=td.decode(b.subarray(s,e));let c=m.get(w);if(c===undefined){c=words.length;words.push(w);m.set(w,c);}codes[k]=c;}
     const narrow=words.length<=256?Uint8Array.from(codes):words.length<=65536?Uint16Array.from(codes):codes;
     const asBytes=(list)=>{const enc=new TextEncoder();const parts=list.map(x=>enc.encode(x));let t=0;for(const p of parts)t+=p.length;const by=new Uint8Array(t),off=new Uint32Array(list.length+1);let o=0;parts.forEach((p,q)=>{by.set(p,o);o+=p.length;off[q+1]=o;});return {by,off};};
     if(FORM==='codes')KEEP.push({words,codes:narrow});
     else if(FORM==='bytes'){const s0=i,e0=ends[n-1];const off=new Uint32Array(n+1);for(let k=0;k<n;k++){off[k+1]=ends[k]-s0+1;}KEEP.push({by:b.slice(s0,e0),off});}
     else {if(words.length<n/2)KEEP.push({w:asBytes(words),codes:narrow});else{const s0=i,e0=ends[n-1];const off=new Uint32Array(n+1);for(let k=0;k<n;k++)off[k+1]=ends[k]-s0+1;KEEP.push({by:b.slice(s0,e0),off});}}
   }
   i=j+1;}
 await new Promise(r=>setTimeout(r,1500));if(self.gc){self.gc();self.gc();}await new Promise(r=>setTimeout(r,1500));
 fetch('/ready',{method:'POST',body:JSON.stringify({form:FORM,heap:performance.memory?performance.memory.usedJSHeapSize:null,kept:KEEP.length})});})();
</script>`);}
