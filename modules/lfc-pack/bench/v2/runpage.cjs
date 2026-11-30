// node runpage.cjs chromium|firefox page.html -> prints window.__res (serves this folder, isolated)
const http=require('http'),fs=require('fs'),path=require('path');const [,,which,page]=process.argv;const root=__dirname;
const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname));if(!fs.existsSync(f)){r.writeHead(404);return r.end();}
 r.writeHead(200,{'content-type':f.endsWith('.html')?'text/html':f.endsWith('.js')?'text/javascript':'application/octet-stream','cross-origin-opener-policy':'same-origin','cross-origin-embedder-policy':'require-corp'});r.end(fs.readFileSync(f));});
(async()=>{await new Promise(o=>srv.listen(0,'127.0.0.1',o));const pp=require(path.join(process.env.PPTR,'puppeteer-core'));
 const b=which==='firefox'?await pp.launch({browser:'firefox',executablePath:process.env.FIREFOX,headless:true,protocol:'webDriverBiDi'}):await pp.launch({executablePath:process.env.CHROMIUM,headless:true,args:['--no-sandbox']});
 const p=await b.newPage();await p.goto('http://127.0.0.1:'+srv.address().port+'/'+page);let res=null;const t0=Date.now();while(!res&&Date.now()-t0<300000){res=await p.evaluate(()=>window.__res||null);if(!res)await new Promise(r=>setTimeout(r,300));}
 console.log(which,(await b.version()),JSON.stringify(res));await b.close();srv.close();})();
