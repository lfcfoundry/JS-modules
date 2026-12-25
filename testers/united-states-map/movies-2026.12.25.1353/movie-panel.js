/* Copyright (c) 2026 LFC Foundry. MIT License.
 * "Animate" inside LFC-Gatlas: plays a several-year table from "Your data", or saved snapshots of it, and saves GIF or video.
 * Loaded only when the button is first tapped. Draws its own picture; the map is not touched. */
(function () {
  'use strict';
  const H = window.animHooks, OWN = window.ownHooks.base;
  const RAMP = ['#eff3ff', '#bdd7e7', '#6baed6', '#3182bd', '#08519c'];
  const load = n => new Promise((ok, no) => { const s = document.createElement('script'); s.src = H.base + n; s.onload = ok; s.onerror = () => no(Error('could not load ' + n)); document.head.append(s); });
  const el = (t, a = {}, ...k) => { const e = document.createElement(t); for (const [x, v] of Object.entries(a)) if (x.startsWith('on')) e[x] = v; else e.setAttribute(x, v); e.append(...k); return e; };
  const shapes = {};
  async function layerShapes(layer) {
    return shapes[layer] ||= (async () => {
      const r = await fetch(OWN + (layer === 'state' ? 'us-states.lfcg' : 'us-counties.lfcg')); if (!r.ok) throw Error('could not load the outlines');
      const u = new Uint8Array(await r.arrayBuffer()), G = await Geo.open({ size: u.length, get: async (a, b) => u.subarray(a, b) }, { head: u.length });
      const v = await G.view(null, 8, { keep: true }), maker = MapMovie.usa(960, 600);
      const g = Geo.paths(v, Int32Array.from(v.place, (_, i) => i), { x: 0, y: 0, sx: 1, sy: 1 }, maker);
      return { rows: Array.from(v.place), paths: Array.from(v.place, (_, i) => g.fills[i] ? g.fills[i].path : null), borders: g.borders.path };
    })().catch(e => { delete shapes[layer]; throw e; });
  }
  const snaps = [];
  let movie = null, timer = 0, run = 0, busy = false;
  const msg = el('div', { role: 'status' }), stage = el('div'), snapList = el('div');
  const mode = el('select', {}, el('option', { value: 'value' }, 'values'), el('option', { value: 'change' }, 'change since the first'));
  const fade = el('input', { type: 'checkbox' }); fade.checked = true;
  const mine = el('input', { type: 'checkbox' });
  const play = el('button', {}, 'Stop'), snap = el('button', {}, 'Save this year as a snapshot'), clear = el('button', {}, 'Clear snapshots');
  const gif = el('button', {}, 'Save GIF'), mp4 = el('button', {}, 'Save MP4'), webm = el('button', {}, 'Save WebM');
  const need = el('button', {}, 'Open Your data');
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play'; };
  const opts = () => ({ smooth: fade.checked, fps: 12 });
  function start() {
    stop(); if (!movie) return;
    const film = movie.plan(opts()); let i = 0; play.textContent = 'Stop';
    (function step() { const f = film[i]; movie.draw(f[0], f[1], f[2], f[4]); i = (i + 1) % film.length; timer = setTimeout(step, f[3]); })();
  }
  const shown = () => window.ownSeries;
  const timeName = t => t === null || t === undefined ? '' : String(t);
  /* What to animate: { layer, name, kind, labels, lists (values by table row), breaks, colors, keys } */
  function pick() {
    if (mine.checked && snaps.length > 1) {
      const all = snaps.flatMap(s => s.out).filter(x => x !== null && x !== undefined), breaks = OwnData.breaks(all);
      return { layer: snaps[0].layer, name: snaps[0].name, kind: snaps[0].kind, labels: snaps.map(s => s.label), lists: snaps.map(s => s.out), breaks, colors: RAMP.slice(0, breaks.length + 1) };
    }
    const d = shown(); if (!d || d.times.length < 2) return null;
    const lists = d.labels ? d.outs.map(o => o.map(x => x === null || x === undefined ? null : d.labels.indexOf(x))) : d.outs;
    return { layer: d.layer, name: d.name, kind: d.kind, labels: d.times.map(timeName), lists, breaks: d.breaks, colors: d.colors, keys: d.labels };
  }
  async function build() {
    const me = ++run; stop(); movie = null; stage.replaceChildren();
    const d = shown(), what = pick();
    snap.hidden = !d || !!d.labels; clear.hidden = !snaps.length; mine.parentNode.hidden = snaps.length < 2; need.hidden = !!what;
    snapList.textContent = snaps.length ? 'Snapshots: ' + snaps.map(s => s.label).join(', ') : '';
    [play, gif, mp4, webm].forEach(b => b.disabled = !what); mode.disabled = !what;
    if (!what) { msg.textContent = d ? 'This table has one year. Save it as a snapshot, then load another table and save that, to compare them.' : 'First load a table under Your data and show it on the map. Several years play as a movie.'; return; }
    msg.textContent = 'Drawing…';
    const s = await layerShapes(what.layer); if (me !== run) return;
    const canChange = what.kind === 'count' || what.kind === 'median'; mode.options[1].disabled = !canChange; if (!canChange) mode.value = 'value';
    movie = MapMovie.create({ paths: s.paths, borders: s.borders, labels: what.labels, mode: mode.value,
      values: what.lists.map(list => Float64Array.from(s.rows, r => list[r] === null || list[r] === undefined || list[r] === '' ? NaN : +list[r])),
      breaks: what.breaks, colors: what.colors, keys: what.keys,
      tags: [['Puerto Rico, Virgin Is.', 885, 425], ['Guam', 850, 495], ['N. Marianas', 920, 515], ['American Samoa', 885, 590]],
      title: (mode.value === 'change' ? 'Change in ' + what.name : what.name.replace(/^./, c => c.toUpperCase())) + ' by ' + what.layer,
      source: 'Figures: your own table. Shapes: US Census Bureau. Places with no figure show as No data.', w: 960, h: 600 });
    movie.canvas.style.cssText = 'width:100%;height:auto;display:block';
    stage.replaceChildren(movie.canvas); msg.textContent = '';
    const can = await movie.formats(); if (me !== run) return;
    mp4.hidden = !can.mp4; webm.hidden = !can.webm;
    start();
  }
  const safe = () => build().catch(e => { msg.textContent = 'Could not draw it: ' + e.message; });
  async function save(kind) {
    if (busy || !movie) return; busy = true; stop(); const m = movie;
    const say = p => msg.textContent = 'Making the file… ' + Math.round(p * 100) + '%';
    try {
      say(0);
      const blob = kind === 'gif' ? await m.gif(opts(), say) : await m.video(opts(), kind, say);
      const a = el('a', { href: URL.createObjectURL(blob), download: 'map-movie.' + kind }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
      window.madeMovie = blob; msg.textContent = 'Saved (' + (blob.size / 1048576).toFixed(1) + ' MB).';
    } catch (e) { msg.textContent = 'Could not make the file: ' + e.message; }
    busy = false;
  }
  play.onclick = () => timer ? stop() : start();
  gif.onclick = () => save('gif'); mp4.onclick = () => save('mp4'); webm.onclick = () => save('webm');
  mode.onchange = fade.onchange = mine.onchange = safe;
  snap.onclick = () => {
    const d = shown(), i = d.when(), t = timeName(d.times[i]);
    if (snaps.length && (snaps[0].layer !== d.layer || snaps[0].kind !== d.kind)) { msg.textContent = 'Snapshots must be the same kind of figure at the same level. Clear them to start another set.'; return; }
    let label = t || d.name.slice(0, 22), n = 2; while (snaps.some(s => s.label === label)) label = (t || d.name.slice(0, 18)) + ' (' + n++ + ')';
    snaps.push({ label, layer: d.layer, kind: d.kind, name: snaps.length ? snaps[0].name : d.name.replace(/ \d{4}$/, ''), out: d.outs[i].slice() });
    safe();
  };
  clear.onclick = () => { snaps.length = 0; mine.checked = false; safe(); };

  const css = el('style', {}, '#animveil{position:fixed;inset:0;z-index:31;background:#0006;touch-action:none}#animveil[hidden]{display:none}#anim{position:absolute;right:8px;top:8px;width:min(640px,calc(100vw - 16px));max-height:calc(100% - 16px);overflow:auto;box-sizing:border-box;background:#fff;color:#1c2430;border-radius:12px;box-shadow:0 8px 30px #0004;padding:10px 12px;font:14px/1.4 system-ui,sans-serif}#anim div{margin:6px 0}#anim button,#anim select{font:14px system-ui;padding:7px 11px;margin:0 6px 6px 0;border-radius:8px;border:1px solid #9aa4b2;background:#fff;color:#1c2430}#anim label{margin-right:12px;display:inline-block}#anim [hidden]{display:none}#anim button:disabled{opacity:.45}');
  const close = el('button', { style: 'float:right' }, 'Close');
  const box = el('section', { id: 'anim', 'aria-label': 'Animate' }, close, el('b', {}, 'Animate'), msg, stage,
    el('div', {}, el('label', {}, 'Show ', mode), el('label', {}, fade, ' Smooth fade (off: jump date to date)'), el('label', {}, mine, ' Play my snapshots')),
    el('div', {}, play, gif, mp4, webm, need), el('div', {}, snap, clear), snapList);
  const veil = el('div', { id: 'animveil' }, box); veil.hidden = true;
  const shut = () => { run++; stop(); veil.hidden = true; };
  close.onclick = shut;
  need.onclick = () => { shut(); document.getElementById('ownbtn').click(); };
  document.head.append(css); document.body.append(veil);
  const ready = (async () => { await load('map-movie.js'); await load('gif-writer.js'); await load('clip-writer.js'); await load('movie-views.js'); window.animViews(box); })();
  window.animOpen = async () => { await ready; veil.hidden = false; await safe(); };
})();
