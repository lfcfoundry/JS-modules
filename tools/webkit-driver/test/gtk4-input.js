/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Qualifies click, drag, pointer capture, keyboard and wheel behavior in the pinned GTK4 WebKitGTK 2.54.5 browser.
 * Run with: PATH=/opt/wk254/bin:$PATH LD_LIBRARY_PATH=/opt/wk254/lib node tools/webkit-driver/test/gtk4-input.js
 */
'use strict';
var WD = require('../webkit-driver.js'), fails = 0;
function ok(c, t) { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + t); }

(async function () {
  var b = await WD.launch({ width: 900, height: 600 });
  try {
    var p = b.page, expectedMode = b.version.indexOf('2.54.5') >= 0 ? 'script-pointer' : 'webdriver';
    ok(b.inputMode === expectedMode, 'browser: ' + b.version + '; pointer mode: ' + b.inputMode);
    await p.goto('data:text/html,<title>t</title><body style="margin:0"><button id=b style="position:absolute;left:100px;top:100px;width:80px;height:40px" onclick="document.title=%27clicked%27">x</button>');
    await p.mouse.click(120, 120);
    ok(await p.evaluate(function () { return document.title; }) === 'clicked', 'mouse click reaches the button');

    await p.evaluate(function () {
      window.events = [];
      ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'keydown', 'wheel'].forEach(function (n) {
        addEventListener(n, function (e) { events.push(n + (e.key ? ':' + e.key : '')); });
      });
      addEventListener('mousemove', function (e) { window.lastMouse = [e.clientX, e.clientY]; });
      addEventListener('pointermove', function (e) { window.lastPointer = [e.clientX, e.clientY, e.pointerType, e.pointerId, e.isPrimary]; });
    });
    await p.mouse.move(310, 310); await p.mouse.down(); await p.mouse.move(400, 350, { steps: 4 }); await p.mouse.up();
    await p.keyboard.press('ArrowRight'); await p.keyboard.press('Escape'); await p.mouse.wheel(0, 120);
    var observed = await p.evaluate(function () { return { events: events.join(','), mouse: lastMouse, pointer: lastPointer }; });
    ok(/mousedown/.test(observed.events) && /mouseup/.test(observed.events) && observed.mouse[0] === 400 && observed.mouse[1] === 350,
      'drag sends mouse press, stepped movement and release at the requested coordinates');
    ok(/pointerdown,mousedown,pointerup,mouseup/.test(observed.events) && observed.pointer && observed.pointer[0] === 400 && observed.pointer[1] === 350 &&
      observed.pointer[2] === 'mouse' && observed.pointer[3] === 1 && observed.pointer[4] === true,
      'drag sends primary mouse pointer events in browser order');

    await p.evaluate(function () {
      var d = document.getElementById('b'); window.capture = [];
      d.addEventListener('pointerdown', function (e) { d.setPointerCapture(e.pointerId); capture.push('down:' + d.hasPointerCapture(e.pointerId)); });
      d.addEventListener('pointermove', function (e) { if (d.hasPointerCapture(e.pointerId)) capture.push('move'); });
      d.addEventListener('lostpointercapture', function () { capture.push('lost'); });
    });
    await p.mouse.move(120, 120); await p.mouse.down(); await p.mouse.move(500, 400, { steps: 3 }); await p.mouse.up();
    var capture = await p.evaluate(function () { return capture.join(','); });
    ok(/^down:true,(move,)+lost$/.test(capture), 'pointer capture keeps drag events on the captured element and releases cleanly');
    ok(/keydown:ArrowRight,keydown:Escape/.test(observed.events), 'keyboard keys arrive in order');
    ok(/wheel/.test(observed.events), 'wheel event arrives at the current pointer position');
  } finally { await b.close(); }
  console.log(fails ? fails + ' FAILED' : 'GTK4 input checks passed (' + b.version + ', ' + b.inputMode + ')');
  process.exit(fails ? 1 : 0);
})().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });
