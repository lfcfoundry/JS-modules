// node run.cjs chromium|firefox page.html  -> waits for POST /ready, then sums RSS of the browser process tree
const http=require('http'),fs=require('fs'),cp=require('child_process'),os=require('os');const [,,which,page]=process.argv;
const prof=fs.mkdtempSync(os.tmpdir()+'/mp-');let child;
function tree(pid){const all=fs.readdirSync('/proc').filter(x=>/^\d+$/.test(x));const kids={};for(const p of all){try{const s=fs.readFileSync(`/proc/${p}/stat`,'utf8');const pp=+s.slice(s.lastIndexOf(')')+2).split(' ')[1];(kids[pp]=kids[pp]||[]).push(+p);}catch(e){}}const out=[];const q=[pid];while(q.length){const x=q.pop();out.push(x);(kids[x]||[]).forEach(k=>q.push(k));}return out;}
function rss(pids){let t=0;for(const p of pids){try{const m=fs.readFileSync(`/proc/${p}/status`,'utf8').match(/VmRSS:\s+(\d+)/);if(m)t+=+m[1];}catch(e){}}return t;}
const s=http.createServer((q,r)=>{if(q.method==='POST'){let b='';q.on('data',d=>b+=d);q.on('end',()=>{r.end('ok');setTimeout(()=>{const k=rss(tree(child.pid));const j=JSON.parse(b);j.rssMB=+(k/1024).toFixed(1);console.log(JSON.stringify(j));child.kill('SIGKILL');s.close();setTimeout(()=>process.exit(0),300);},2000);});return;}
 const f=q.url==='/blob.bin'?'blob.bin':page;r.setHeader('Cross-Origin-Opener-Policy','same-origin');r.setHeader('Cross-Origin-Embedder-Policy','require-corp');r.setHeader('Cross-Origin-Resource-Policy','same-origin');r.end(fs.readFileSync(f));});
s.listen(8771,()=>{const url='http://127.0.0.1:8771/';
 if(which==='firefox')child=cp.spawn('/root/browsers/firefox/firefox',['--headless','--no-remote','-profile',prof,url],{stdio:'ignore'});
 else child=cp.spawn('/root/browsers/ungoogled-chromium-156.0.8078.79-1-x86_64_linux/chrome',['--headless=new','--no-sandbox','--user-data-dir='+prof,'--disable-gpu','--enable-precise-memory-info','--js-flags=--expose-gc',url],{stdio:'ignore'});});
setTimeout(()=>{console.log('TIMEOUT');try{child.kill('SIGKILL')}catch(e){}process.exit(1)},200000);
