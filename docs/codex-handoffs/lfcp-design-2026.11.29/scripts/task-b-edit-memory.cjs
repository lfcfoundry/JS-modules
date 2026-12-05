// Copyright (c) 2026 LFC Foundry. MIT License
// Run the Task B edit-memory page in Chromium 156 or WebKitGTK 2.52.6.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const cp = require('node:child_process');
const crypto = require('node:crypto');

const repo = path.resolve(__dirname, '../../../..');
const handoff = path.join(repo, 'docs/codex-handoffs/lfcp-design-2026.11.29');
const chrome = process.env.CHROMIUM || path.join(os.homedir(), '.local/opt/lfcfoundry-js-modules/browsers/ungoogled-chromium-156.0.8078.79-1-x86_64_linux/chrome');
const wkPrefix = process.env.WEBKIT_PREFIX || path.join(os.homedir(), '.local/opt/lfcfoundry-js-modules/webkitgtk-2.52.6/prefix');
const wkDriver = path.join(wkPrefix, 'bin/WebKitWebDriver');
const packRef = '854c082452a25267d3192206e6f6c7222f5cf1f3';
const packBundle = cp.execFileSync('git', ['show', packRef + ':modules/lfc-pack/lfc-pack.js'], { cwd: repo, maxBuffer: 32 * 1024 * 1024 });
const packSha256 = crypto.createHash('sha256').update(packBundle).digest('hex');
if (packSha256 !== 'd69310b8c6fa62f85949ee5605856599b383e7fe9eff71d21d752aac2b72c732') {
  throw new Error('Pinned lfc-pack bundle checksum did not match: ' + packSha256);
}
const files = new Map([
  ['/scripts/task-b-edit-memory.html', path.join(handoff, 'scripts/task-b-edit-memory.html')],
  ['/modules/lfc-pack/lfc-pack.js', packBundle],
  ...['sba', 'ecom', 'sec_num', 'landreg'].map((name) => [
    '/docs/codex-handoffs/lfcp-design-2026.11.29/work/out/' + name + '.par.lfc',
    path.join(handoff, 'work/out/' + name + '.par.lfc')
  ])
]);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function processTree(rootPid) {
  const parents = new Map();
  for (const entry of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = fs.readFileSync('/proc/' + entry + '/stat', 'utf8');
      const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      parents.set(Number(entry), parent);
    } catch (_) { /* process ended */ }
  }
  const tree = new Set([rootPid]);
  let added = true;
  while (added) {
    added = false;
    for (const [pid, parent] of parents) if (!tree.has(pid) && tree.has(parent)) { tree.add(pid); added = true; }
  }
  let kb = 0;
  for (const pid of tree) {
    try {
      const status = fs.readFileSync('/proc/' + pid + '/status', 'utf8');
      const match = status.match(/^VmRSS:\s+(\d+)/m);
      if (match) kb += Number(match[1]);
    } catch (_) { /* process ended */ }
  }
  return kb * 1024;
}

function webkitRss() {
  let kb = 0;
  for (const entry of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const status = fs.readFileSync('/proc/' + entry + '/status', 'utf8');
      const name = (status.match(/^Name:\s+(.+)$/m) || [])[1] || '';
      if (!/^(WebKitWebDriver|MiniBrowser|WebKitWebProces|WebKitNetworkPr)/.test(name)) continue;
      const match = status.match(/^VmRSS:\s+(\d+)/m);
      if (match) kb += Number(match[1]);
    } catch (_) { /* process ended */ }
  }
  return kb * 1024;
}

function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method !== 'GET' || !files.has(url.pathname)) { res.writeHead(404); return res.end(); }
    const file = files.get(url.pathname);
    if (!Buffer.isBuffer(file) && !fs.existsSync(file)) { res.writeHead(404); return res.end('Missing test input: ' + url.pathname); }
    const ext = path.extname(url.pathname);
    res.setHeader('Content-Type', ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'text/javascript; charset=utf-8' : 'application/octet-stream');
    if (Buffer.isBuffer(file)) res.end(file);
    else fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    server, url: 'http://127.0.0.1:' + server.address().port + '/scripts/task-b-edit-memory.html'
  })));
}

async function main() {
  const browserName = process.argv[2];
  const copies = Number(process.argv[3] || 1);
  const share = Number(process.argv[4] || 0.001);
  const saves = Number(process.argv[5] || 10);
  if (!['chromium', 'webkit'].includes(browserName) || ![1, 2].includes(copies) || ![0.001, 0.01, 0.1].includes(share) || ![10, 30, 100].includes(saves)) {
    throw new Error('Usage: node scripts/task-b-edit-memory.cjs chromium|webkit 1|2 [share:0.001|0.01|0.1] [saves:10|30|100]');
  }
  const temp = path.join('/var/tmp', 'tb' + process.pid);
  fs.mkdirSync(temp, { recursive: true });
  process.env.TMPDIR = temp;
  process.env.TMP = temp;
  process.env.TEMP = temp;
  process.env.GTK_A11Y = 'none';
  process.env.WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS = '1';
  process.env.PATH = wkPrefix + '/bin:' + process.env.PATH;

  const site = await serve();
  let browser, page, rootPid, version;
  try {
    if (browserName === 'chromium') {
      const puppeteer = require('puppeteer-core');
      browser = await puppeteer.launch({
        executablePath: chrome, headless: true, userDataDir: path.join(temp, 'profile'),
        args: ['--headless=new', '--no-sandbox', '--disable-gpu', '--enable-precise-memory-info', '--js-flags=--expose-gc']
      });
      version = await browser.version();
      rootPid = browser.process().pid;
      if (!version.includes('156.0.8078.79')) throw new Error('Unexpected Chromium runtime: ' + version);
      console.log('QA browser: ungoogled Chromium ' + version.replace(/^Chrome\//, ''));
      page = await browser.newPage();
      await page.goto(site.url + '?copies=' + copies + '&share=' + share + '&saves=' + saves, { waitUntil: 'load' });
    } else {
      const WD = require(path.join(repo, 'tools/webkit-driver/webkit-driver.js'));
      browser = await WD.launch({ driver: wkDriver, width: 1280, height: 1024, timeout: 300000 });
      version = browser.version;
      if (!/2\.52\.6/.test(version)) throw new Error('Unexpected WebKitGTK runtime: ' + version);
      console.log('QA browser: WebKitGTK ' + version);
      page = browser.page;
      await page.goto(site.url + '?copies=' + copies + '&share=' + share + '&saves=' + saves);
    }

    const startRss = browserName === 'chromium' ? processTree(rootPid) : webkitRss();
    await page.evaluate(() => { window.startTaskB(); return true; });
    const samples = [];
    let lastAt = 0;
    let result;
    const started = Date.now();
    while (Date.now() - started < 300000) {
      const state = await page.evaluate(() => window.__editMemory);
      const rss = browserName === 'chromium' ? processTree(rootPid) : webkitRss();
      if (Date.now() - lastAt >= 100 || state.done) {
        samples.push({ elapsedMs: Date.now() - started, phase: state.phase, completed: state.completed, rssBytes: rss });
        lastAt = Date.now();
      }
      if (state.done) { result = state; break; }
      await delay(50);
    }
    if (!result) throw new Error('Timed out after 300000 ms; last state: ' + JSON.stringify(await page.evaluate(() => window.__editMemory)));
    if (result.error) throw new Error(result.error);
    const endRss = browserName === 'chromium' ? processTree(rootPid) : webkitRss();
    const heaps = result.steps.map((step) => step.heapBytes).filter((x) => Number.isFinite(x));
    const final = {
      browser: version, lfcPackRef: packRef, lfcPackSha256: packSha256, copies, share, saves, datasets: result.datasets,
      plan: result.plan.map((p) => ({ name: p.name, rows: p.rows, columns: p.columns, textColumnCount: p.textColumns.length, textCells: p.cells, editsPerSave: p.perSave })),
      completedSaveSteps: result.completed, totalSaveSteps: result.total, retainedFiles: result.retained,
      pageHeapMaxBytes: heaps.length ? Math.max(...heaps) : null, pageHeapFinalBytes: result.finalHeapBytes,
      processRssStartBytes: startRss, processRssMaxBytes: Math.max(...samples.map((x) => x.rssBytes)), processRssEndBytes: endRss,
      processRssGrowthMaxBytes: Math.max(...samples.map((x) => x.rssBytes)) - startRss,
      sampleCount: samples.length, samples, tempPath: temp
    };
    console.log(JSON.stringify(final));
  } finally {
    if (browser) {
      if (browserName === 'chromium') await browser.close();
      else await browser.close();
    }
    site.server.close();
  }
}

main().catch((error) => { console.error(error && error.stack || error); process.exitCode = 1; });
