/* Copyright (c) 2026 LFC Foundry. MIT License. One real click and one real drag, so a release check uses the mouse the way a person does. */
'use strict';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Runs in the page: turns 'css', { x, y } or { selector, dx, dy } into a point, and says what covers a selector's middle. */
function locate(t, mustHit) {
  if (typeof t !== 'string' && t.selector === undefined) return { x: t.x, y: t.y };
  const sel = typeof t === 'string' ? t : t.selector, el = document.querySelector(sel);
  if (!el) return { error: 'nothing matches ' + sel };
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return { error: sel + ' has no size' };
  const x = r.left + r.width / 2 + (t.dx || 0), y = r.top + r.height / 2 + (t.dy || 0);
  if (mustHit) {
    const hit = document.elementFromPoint(x, y);
    if (!hit) return { error: sel + ' is off screen' };
    if (!el.contains(hit)) return { error: sel + ' is covered by ' + hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') };
  }
  return { x: Math.round(x), y: Math.round(y) };
}

/** Runs in the page: notes whether the browser sent the presses itself or a script made them (webkit-driver does by default). */
function watchInput() {
  if (window.__mouseWatch) return;
  window.__mouseWatch = { real: true };
  for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup']) addEventListener(t, (e) => { if (!e.isTrusted) window.__mouseWatch.real = false; }, true);
}

async function step(page, name, spec, errors, waitMs) {
  const read = async () => JSON.stringify(await page.evaluate(spec.changes));
  const no = (why) => ({ name, ok: false, why });
  if (!spec.changes) return no('`changes` is missing: say what the mouse should change');
  const a = await page.evaluate(locate, name === 'click' ? spec.at : spec.from, true);
  if (a.error) return no(a.error);
  const before = await read();
  await sleep(100);
  if (await read() !== before) return no('the watched value changes by itself, so it proves nothing');
  const seen = errors.length;
  await page.evaluate(watchInput);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  if (name === 'drag') {
    const b = await page.evaluate(locate, spec.to, false);   // not hit-tested: the dragged thing is often under the pointer
    if (b.error) { await page.mouse.up(); return no(b.error); }
    await page.mouse.move(b.x, b.y, { steps: 8 });
  }
  await page.mouse.up();
  let changed = false;
  for (const end = Date.now() + waitMs; !changed && Date.now() < end; await sleep(50)) changed = await read() !== before;
  await sleep(100);
  const real = await page.evaluate(() => !window.__mouseWatch || window.__mouseWatch.real);
  if (errors.length > seen) return { name, ok: false, why: 'the page raised an error: ' + errors[seen], real };
  return { name, ok: changed, why: changed ? '' : 'nothing changed after the ' + name, real };
}

/**
 * mouseCheck(page, { click: { at, changes }, drag: { from, to, changes }, waitMs }) resolves to { ok, real, steps: [{ name, ok, why }] }. real is false when the events were made by script.
 * at / from / to: a CSS selector, { x, y }, or { selector, dx, dy } (offset from its middle). changes: a function run in the page whose value the gesture must change.
 * Uses page.mouse only, never element.click() or the app's own functions. Works with puppeteer, Playwright and webkit-driver pages.
 */
async function mouseCheck(page, opts) {
  const errors = [], waitMs = opts.waitMs || 3000, steps = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  for (const name of ['click', 'drag']) if (opts[name]) steps.push(await step(page, name, opts[name], errors, waitMs));
  return { ok: steps.length > 0 && steps.every((s) => s.ok), real: steps.every((s) => s.real !== false), steps };
}

module.exports = { mouseCheck, version: '1.0.0' };
