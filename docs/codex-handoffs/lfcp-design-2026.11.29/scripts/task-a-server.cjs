/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Local-only static server and Firefox/Chromium runner for Task A browser timings.
 */
'use strict';
const fs=require('fs'),path=require('path'),http=require('http'),cp=require('child_process'),os=require('os');
const here=process.cwd(), repo=path.resolve(here,'../../..');
const browser=process.argv[2],root='/home/foolhardy/.local/opt/lfcfoundry-js-modules';
const bins={
 firefox: {exe:root+'/browsers/firefox/firefox',args:['--headless','--no-remote']},
 chromium:{exe:root+'/browsers/ungoogled-chromium-156.0.8078.79-1-x86_64_linux/chrome',args:['--headless=new','--no-sandbox','--disable-gpu']}
};
if(!bins[browser]) throw new Error('usage: node scripts/task-a-server.cjs firefox|chromium');
const prof=fs.mkdtempSync(path.join(os.tmpdir(),'lfcp-task-a-'));
const routes={
 '/':path.join(here,process.env.TASK_A_PAGE||'scripts/task-a-browser.html'),
 '/data/variants.json':path.join(here,'work/task-a/variants.json'),
 '/data/ppmd-variants.json':path.join(here,'work/task-a/ppmd-variants.json'),
 '/raw/wiki':path.join(here,'work/data/wikitext.bin'),
 '/raw/off':path.join(here,'work/data/openfoodfacts-ingredients.bin')
};
function staticPath(url) {
  if(routes[url]) return routes[url];
  if(url.startsWith('/assets/')) return path.join(here,'work/task-a',url.slice(1));
  if(url.startsWith('/modules/')) return path.join(repo,url.slice(1));
  return null;
}
let child; let done=false;
const server=http.createServer((req,res)=>{
  if(req.method==='POST'&&req.url==='/result'){let b='';req.on('data',d=>b+=d);req.on('end',()=>{res.end('ok');console.log(b);done=true;try{child.kill('SIGKILL')}catch(_){}server.close(()=>process.exit(0));});return;}
  const file=staticPath(decodeURIComponent(req.url.split('?')[0]));
  if(!file||!file.startsWith(here)&&!file.startsWith(repo)){res.writeHead(404);res.end('not found');return;}
  fs.readFile(file,(err,b)=>{if(err){res.writeHead(404);res.end('missing');return;}let type='application/octet-stream';if(file.endsWith('.html'))type='text/html';if(file.endsWith('.js'))type='text/javascript';if(file.endsWith('.json'))type='application/json';res.writeHead(200,{'Content-Type':type,'Access-Control-Allow-Origin':'*'});res.end(b);});
});
server.listen(8765,'127.0.0.1',()=>{
 const v=bins[browser];const args=v.args.slice();
 if(browser==='firefox')args.push('-profile',prof);
 else args.push('--user-data-dir='+prof);
 const ver=cp.spawnSync(v.exe,['--version'],{encoding:'utf8'}).stdout.trim();
 console.log('browser:',ver);
 args.push('http://127.0.0.1:8765/?dataset='+(process.argv[3]||'wiki'));
 child=cp.spawn(v.exe,args,{stdio:'ignore'});
});
setTimeout(()=>{if(!done){console.error('TIMEOUT');try{child.kill('SIGKILL')}catch(_){}process.exit(1)}},900000);
