// Real-browser checks for slow-note, run by tests/pieces-browser.js. Copyright (c) 2026 LFC Foundry. MIT License.
const { check, open, sleep, ok } = require('../pieces-browser.js');
check('slow-note', async (b) => {
  const p = await open(b, 'modules/slow-note/demo.html#fast');
  await p.evaluate(() => { try { localStorage.removeItem('slow-note-demo'); } catch (e) {} });
  await p.reload(); await sleep(650);
  const sup = await p.evaluate(() => note.supports);
  await p.click('#err'); await sleep(200);
  let n = await p.evaluate(() => note.count()); ok(n === 1, 'the error was not noted: ' + n);
  await sleep(400); await p.click('#rej'); await sleep(200);
  const e = await p.evaluate(() => note.entries().map(x => x[1] + ' | ' + x[2]));
  const webkit = await p.evaluate(() => /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Firefox/.test(navigator.userAgent));   // WebKit hides the text of errors on pages opened from file:// ("Script error."); over http it says "demo error"
  ok(e.length === 2 && (webkit ? /^error \| Script error/ : /^error \| .*demo error/).test(e[0]) && /\[demo\]$/.test(e[0]), JSON.stringify(e));
  ok(/^error \| promise: demo rejection/.test(e[1]), JSON.stringify(e));
  let said = 'errors and rejections noted';
  if (sup['slow tap'] || sup['slow frame']) {
    await sleep(400); await p.click('#slow'); await sleep(900);
    const kinds = await p.evaluate(() => note.entries().map(x => x[1]));
    const scripted = !!p._synth;   // GNOME Web refuses WebDriver clicks, so the driver sends clicks as script events; browsers time only real input, so no slow tap can show up
    ok(!sup['slow tap'] || scripted || kinds.includes('slow tap'), 'the slow tap was not noted: ' + kinds);
    const seen = [sup['slow tap'] && !scripted ? 'tap' : '', sup['slow frame'] ? 'frame' : ''].filter(Boolean).join(' and ');
    said += (seen ? ', slow ' + seen + ' seen' : '') + (scripted && sup['slow tap'] ? ' (slow tap not checked here: this browser only gets scripted clicks, which it does not time)' : '');
  } else said += '; this browser reports no slow taps or frames (nothing to check)';
  // 1.1.0: errors in the first moment, two different ones at once
  const early = await p.evaluate(async () => { const q = SlowNote.start({ quietMs: 4000 }); const c = document.createElement('script'); c.textContent = "[['first', 0], ['second', 1], ['second', 2]].forEach(function (x) { setTimeout(function () { throw new Error(x[0]); }, x[1]); });"; document.body.append(c); await new Promise(r => setTimeout(r, 150)); const t = q.entries().map(x => x[1] + ' | ' + x[2]); q.stop(); return t; });
  ok(webkit ? early.length >= 1 : early.length === 2 && /first/.test(early[0]) && /second/.test(early[1]), 'errors at the start: ' + JSON.stringify(early)); said += ', two different start-up errors kept';
  const before = await p.evaluate(() => note.count());
  await p.reload(); await sleep(300);
  const after = await p.evaluate(() => note.count()); ok(after === before, 'the note did not survive a reload: ' + before + ' then ' + after);
  const txt = await p.evaluate(() => note.text()); ok(/slow-note demo \|/.test(txt) && /Start-up:/.test(txt) && /demo rejection/.test(txt), txt.slice(0, 200));
  const copied = await p.evaluate(() => note.copy().then(v => typeof v));
  ok(copied === 'boolean', 'copy did not answer true or false');
  await p.evaluate(() => note.clear()); n = await p.evaluate(() => note.count()); ok(n === 0, 'clear left ' + n);
  await p.evaluate(() => localStorage.removeItem('slow-note-demo'));
  const unexpected = p.errs.filter(x => !/demo error|demo rejection|Script error|first|second/.test(x)); ok(!unexpected.length, unexpected[0]);
  return said + '; kept across a reload';
});
