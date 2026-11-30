// Adapter: LFCP format 2 stream mode (lfcp2-stream.js): write = whole table through the stream writer, readAll = stream readAll.
(function(){const C=Lfcp2Core,S=Lfcp2Stream;globalThis.LFCP_CODEC={name:'lfcp2-stream',version:S.version,
 init:()=>C.init(), open:(b)=>C.head(b),
 write:(cols)=>{const names=Object.keys(cols),w=S.writer({columns:names.map(k=>({name:k,kind:ArrayBuffer.isView(cols[k])?'num':'text'}))});const ch=[...w.push(cols),...w.finish()];const f=new Uint8Array(ch.reduce((x,c)=>x+c.length,0));let o=0;for(const c of ch){f.set(c,o);o+=c.length;}return f;},
 readOne:async(b,name)=>S.readAll(b)[name], readAll:async(b)=>S.readAll(b)};})();
