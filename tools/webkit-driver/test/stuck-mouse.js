#!/usr/bin/env node
/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Some builds of WebKitGTK 2.54.5 never answer a mouse action, and then answer nothing else in that session. Here a stand-in driver passes everything on to the real one but goes silent
 * the same way at the first mouse or wheel action. launch() must notice, start again and deliver clicks, drags, capture, wheel and keys; a healthy driver must keep real (trusted) input.
 *   node tools/webkit-driver/test/stuck-mouse.js        (needs the pinned WebKitGTK; click, drag and capture checks after the Codex work in pull request 1077) */
'use strict';
var fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), WD = require('../webkit-driver.js'), fails = 0;
function ok(c, t) { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + t); }
var real = cp.execFileSync('sh', ['-c', 'command -v WebKitWebDriver'], { encoding: 'utf8' }).trim(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-stuck-')), fake = dir + '/WebKitWebDriver';
fs.writeFileSync(fake, '#!' + process.execPath + '\n' + '(' + function (real) {
  var http = require('http'), port = +/--port=(\d+)/.exec(process.argv.join(' '))[1], stuck = false;
  require('child_process').spawn(real, ['--port=' + (port + 1)], { stdio: 'ignore' });
  http.createServer(function (q, a) {
    var c = []; q.on('data', function (x) { c.push(x); }); q.on('end', function () {
      var body = Buffer.concat(c); if (/\/actions$/.test(q.url) && /"type":"(pointer|wheel)"/.test(body)) stuck = true;
      if (stuck) return;   // silence
      var r = http.request({ host: '127.0.0.1', port: port + 1, method: q.method, path: q.url, headers: body.length ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {} }, function (s) { a.statusCode = s.statusCode; s.pipe(a); });
      r.on('error', function () { a.destroy(); }); r.end(body);
    });
  }).listen(port, '127.0.0.1');
} + ')(' + JSON.stringify(real) + ');\n', { mode: 493 });
async function use(p) {
  await p.goto('data:text/html,<title>t</title><body style="margin:0"><button id=b style="position:absolute;left:100px;top:100px;width:80px;height:40px">x</button>');
  await p.evaluate(function () {
    window.seen = []; window.trusted = []; var d = document.getElementById('b');
    ['pointerdown', 'mousedown', 'pointermove', 'pointerup', 'mouseup', 'click', 'wheel', 'keydown'].forEach(function (n) { addEventListener(n, function (e) { if (seen[seen.length - 1] !== n) seen.push(n); trusted.push(e.isTrusted); window.last = [e.clientX, e.clientY]; }); });
    d.addEventListener('pointerdown', function (e) { d.setPointerCapture(e.pointerId); }); d.addEventListener('pointermove', function (e) { if (d.hasPointerCapture(e.pointerId)) window.held = [e.clientX, e.clientY]; });
  });
  var early = await p.evaluate(function () { return seen.length; });
  await p.mouse.click(120, 120); var click = await p.evaluate(function () { return seen.join(); });
  await p.mouse.move(120, 120); await p.mouse.down(); await p.mouse.move(400, 350, { steps: 3 }); await p.mouse.up(); await p.mouse.wheel(0, 120); await p.keyboard.press('Escape');
  await p.waitForFunction(function () { return seen[seen.length - 1] === 'keydown'; });
  return Object.assign({ early: early, click: click }, await p.evaluate(function () { return { all: seen.join(), held: window.held, trusted: trusted.every(Boolean) }; }));
}
(async function () {
  try {
    for (var way of ['healthy', 'stuck', 'stuck again']) {
      var t = Date.now(), b = await WD.launch(way === 'healthy' ? {} : { driver: fake }), ms = Date.now() - t;
      try {
        var r = await use(b.page);
        ok(b.inputMode === (way === 'healthy' ? 'webdriver' : 'script-pointer'), way + ' driver, ' + b.version + ': input mode ' + b.inputMode + ', started in ' + ms + ' ms');
        if (way === 'healthy') ok(r.early === 0, way + ': a new page sees no input before the test sends any');
        ok(/pointerdown,mousedown,pointerup,mouseup,click$/.test(r.click), way + ': a click arrives in browser order');
        ok(r.held && r.held[0] === 400 && r.held[1] === 350, way + ': a drag keeps its captured element to the end point');
        ok(/wheel,keydown$/.test(r.all), way + ': the wheel and then a key arrive');
        ok(r.trusted === (way === 'healthy'), way + ': input is ' + (r.trusted ? 'real (trusted)' : 'made by script'));
      } finally { await b.close(); }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(fails ? fails + ' FAILED' : 'stuck-mouse checks passed'); process.exit(fails ? 1 : 0);
})().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });
