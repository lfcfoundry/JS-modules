/* Copyright (c) 2026 LFC Foundry. MIT License. mouse.js against a good page and three broken ones. Run: node tools/test-runner/test/mouse-browser.js <chromium|firefox|webkit> */
'use strict';
const T = require('../runner.js'), { mouseCheck } = require('../mouse.js');
const page = (extra) => `<!doctype html><meta charset="utf-8"><button id="b" style="position:absolute;left:20px;top:20px;width:80px;height:30px">Add</button>
<div id="d" style="position:absolute;left:20px;top:100px;width:60px;height:60px;background:teal"></div><script>
window.clicks = 0; window.moved = 0; let from = null;
b.onclick = () => { clicks++; };
d.onpointerdown = (e) => { from = e.clientX; };
function release(e) { if (from !== null) moved = e.clientX - from; from = null; }
addEventListener('pointerup', (e) => release(e));
</script>${extra || ''}`;
const opts = { click: { at: '#b', changes: () => window.clicks }, drag: { from: '#d', to: { selector: '#d', dx: 200 }, changes: () => window.moved }, waitMs: 800 };
T.main(async (b, which) => {
  const s = await T.serve({
    '/good.html': page(),
    '/shadowed.html': page('<script>function release() {}</script>'),   // a second function with the same name wins: the drop does nothing
    '/covered.html': page('<div id="veil" style="position:absolute;left:0;top:0;width:200px;height:60px"></div>'),
    '/restless.html': page('<script>setInterval(() => { clicks += 100; moved += 100; }, 20);</script>'),   // changes on its own: proves nothing
    '/missing.html': page('<script>d.remove();</script>'),
    '/throws.html': page('<script>addEventListener("pointerup", () => { null.x; });</script>')
  });
  const want = { good: ['', ''], shadowed: ['', 'nothing changed'], covered: ['covered by div#veil', ''], restless: ['changes by itself', 'changes by itself'], missing: ['', 'nothing matches #d'], throws: ['raised an error', 'raised an error'] };
  let bad = 0;
  for (const [name, why] of Object.entries(want)) {
    const p = await b.newPage(); await p.goto(s.base + '/' + name + '.html');
    const r = await mouseCheck(p, opts);
    const good = r.steps.length === 2 && r.steps.every((x, i) => why[i] ? !x.ok && x.why.includes(why[i]) : x.ok) && r.ok === (name === 'good') && (name !== 'good' || which === 'webkit' || r.real === true);
    if (!good) bad++;
    console.log((good ? 'ok   ' : 'FAIL ') + name + (good ? '' : ' ' + JSON.stringify(r.steps)));
    await p.close();
  }
  s.close();
  return !bad;
});
