// Chromium CPU profile of the format 2 writer (sync pack) on one data set; prints top self-time functions
const http=require('http'),fs=require('fs'),path=require('path');const root=__dirname;const set=process.argv[2]||'sec_num';const fn=process.argv[3]||'pack';
const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname));if(!fs.existsSync(f)){r.writeHead(404);return r.end();}r.writeHead(200,{'content-type':f.endsWith('.html')?'text/html':'text/javascript'});r.end(fs.readFileSync(f));});
(async()=>{await new Promise(o=>srv.listen(0,'127.0.0.1',o));const pp=require(path.join(process.env.PPTR,'puppeteer-core'));
 const b=await pp.launch({executablePath:process.env.CHROMIUM,headless:true,args:['--no-sandbox']});const p=await b.newPage();
 await p.goto('http://127.0.0.1:'+srv.address().port+'/blank.html');
 await p.evaluate(async(set)=>{await new Promise(r=>{const s=document.createElement('script');s.src='lfcp2.js';s.onload=r;document.head.appendChild(s);});await Lfcp2Core.init();
  const ab=await (await fetch(set+'.cols')).arrayBuffer();const dv=new DataView(ab);const hl=dv.getUint32(0,true);const h=JSON.parse(new TextDecoder().decode(new Uint8Array(ab,4,hl)));const b0=(4+hl+7)&~7;const cols={};
  for(const c of h.cols){cols[c.name]=c.kind==='num'?new Float64Array(ab.slice(b0+c.off,b0+c.off+c.len)):JSON.parse(new TextDecoder().decode(new Uint8Array(ab,b0+c.off,c.len)));}window.C=cols;window.F=Lfcp2Core.pack(cols);for(let i=0;i<3;i++)Lfcp2Core.pack(cols);},set);
 const cdp=await p.target().createCDPSession();await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:100});await cdp.send('Profiler.start');
 await p.evaluate((fn)=>{for(let i=0;i<5;i++){if(fn==='pack')Lfcp2Core.pack(C);else if(fn==='base')Lfcp2Core.pack(C,{links:false});else Lfcp2Core.readAll(F);}},fn);
 const {profile}=await cdp.send('Profiler.stop');const nodes=new Map(profile.nodes.map(n=>[n.id,n]));const self=new Map();
 profile.samples.forEach((s,i)=>{const cf=nodes.get(s).callFrame;const k=cf.functionName+':'+cf.lineNumber;self.set(k,(self.get(k)||0)+profile.timeDeltas[i]);});
 const tot=[...self.values()].reduce((a,b)=>a+b,0);[...self.entries()].sort((a,b)=>b[1]-a[1]).slice(0,22).forEach(([k,v])=>console.log((v/tot*100).toFixed(1).padStart(5)+'% '+k));
 await b.close();srv.close();})();
