// Adapter: LFCP format 2, re-save of a table already saved once (links remembered between saves).
(function(){const L=Lfcp2Core;const plans=new WeakMap();globalThis.LFCP_CODEC={name:'lfcp2-resave',version:L.version,
 init:()=>L.init(), write:(cols)=>{let p=plans.get(cols);if(!p){p={};plans.set(cols,p);return L.packParallel(cols,{plan:p,pairs:true});}return L.packParallel(cols,{plan:p});}, open:(b)=>L.open(b),
 readOne:async(b,name)=>L.read(b,name), readAll:async(b)=>L.readAll(b)};})();
