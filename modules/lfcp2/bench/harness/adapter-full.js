// Adapter: LFCP format 2 build (lfcp2-core.js).
(function(){const L=Lfcp2Core;globalThis.LFCP_CODEC={name:'lfcp2',version:L.version,
 init:()=>L.init(), write:(cols)=>L.packParallel(cols,{fullPricing:true}), open:(b)=>L.open(b),
 readOne:async(b,name)=>L.read(b,name), readAll:async(b)=>L.readAll(b)};})();
