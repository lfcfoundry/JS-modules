# Format 2 speed harness

These are the fast-gate cells and adapters used to build and gate format 2 (11.29 to 11.30). They were written before format 2 moved into lfc-pack, so `adapter-lfcp2.js` expects the old `Lfcp2Core` global. For lfc-pack 1.0.0, build a candidate with `cat ../../lfc-pack.js adapter-lp10.js > lp10.js`, using this adapter:

```js
(function(){const L=LfcPack,T=L.tables;globalThis.LFCP_CODEC={name:'lfc-pack-1.0.0',version:L.version,
 init:()=>L.init(), write:(cols)=>T.packParallel(cols), open:(b)=>T.open(b),
 readOne:async(b,name)=>T.read(b,name), readAll:async(b)=>T.readAll(b)};})();
```

Then run `sh /mnt/project-files/project-rules/tools/fast-gate/gate.sh ROOT OLD.js NEW.js cells.html "save_SET,open_SET,one_SET,all_SET" 3 OUT "chromium firefox webkit"`. SET is one of sec_num, sec_pre, ecom or sba. Keys must be exact cell names, browsers are separated by spaces, and the `.cols` data files come from `prep.py`. Speed counts only in the 3 test browsers.
