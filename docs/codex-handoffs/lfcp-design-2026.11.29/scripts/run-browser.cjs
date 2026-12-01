// usage: node run-browser.cjs <page.html> <browser: chromium|firefox> ; prints the JSON the page posts
const http=require('http'),fs=require('fs'),cp=require('child_process'),os=require('os');
const [,,page,which]=process.argv;const H='/root/browsers/';
const prof=fs.mkdtempSync(os.tmpdir()+'/bp-');let child;
const s=http.createServer((q,r)=>{
 if(q.method==='POST'){let b='';q.on('data',d=>b+=d);q.on('end',()=>{r.end('ok');console.log(b);child.kill('SIGKILL');s.close();setTimeout(()=>process.exit(0),200);});return;}
 r.setHeader('content-type','text/html');r.end(fs.readFileSync(page));});
s.listen(8766,()=>{
 const url='http://127.0.0.1:8766/';
 if(which==='firefox') child=cp.spawn(H+'firefox/firefox',['--headless','--no-remote','-profile',prof,url],{stdio:'ignore'});
 else child=cp.spawn(H+'ungoogled-chromium-156.0.8078.79-1-x86_64_linux/chrome',['--headless=new','--no-sandbox','--user-data-dir='+prof,'--disable-gpu',url],{stdio:'ignore'});
});
setTimeout(()=>{console.log('TIMEOUT');try{child.kill('SIGKILL')}catch(e){}process.exit(1)},280000);
