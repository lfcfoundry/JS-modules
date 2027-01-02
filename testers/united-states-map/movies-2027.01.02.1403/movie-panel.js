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
      const g = Geo.paths(v, Int32Array.from(v.place, (_, i) => i), { x: 0, y: 0, sx: 1, sy: 1 }, maker), rows_ = Array.from(v.place), B = v.box, at = MapMovie.usa.point;
      let names = null; try { const N = G.about.name || 'NAME', I = G.about.id || 'GEOID', got = await G.rows(rows_, [N, I]), ST = 'AL01AK02AZ04AR05CA06CO08CT09DE10DC11FL12GA13HI15ID16IL17IN18IA19KS20KY21LA22ME23MD24MA25MI26MN27MS28MO29MT30NE31NV32NH33NJ34NM35NY36NC37ND38OH39OK40OR41PA42RI44SC45SD46TN47TX48UT49VT50VA51WA53WV54WI55WY56AS60GU66MP69PR72VI78', state = id => { const i = ST.indexOf(id.slice(0, 2)); return i < 2 ? '' : ', ' + ST.slice(i - 2, i); }; names = got[N].map((x, i) => String(x).replace(/ (County|Parish|Census Area|Borough|Municipio|city)$/, '') + (layer === 'state' ? '' : state(String(got[I][i]).padStart(5, '0')))); } catch (e) { console.warn(e); }
      const centers = rows_.map((_, i) => B && B[4 * i + 2] - B[4 * i] < 180e6 ? at((B[4 * i] + B[4 * i + 2]) / 2e6, -(B[4 * i + 1] + B[4 * i + 3]) / 2e6) : null);
      return { names, centers, rows: Array.from(v.place), paths: Array.from(v.place, (_, i) => g.fills[i] ? g.fills[i].path : null), borders: g.borders.path };
    })().catch(e => { delete shapes[layer]; throw e; });
  }
  const snaps = [];
  const from = el('select', { id: 'animfrom' }, el('option', { value: '' }, 'My table')), sheet = el('div'); let film = null;
  let movie = null, timer = 0, run = 0, busy = false;
  const msg = el('div', { role: 'status' }), stage = el('div'), snapList = el('div');
  const mode = el('select', {}, el('option', { value: 'value' }, 'values'), el('option', { value: 'change' }, 'change since the first'));
  const fade = el('input', { type: 'checkbox' }); fade.checked = true;
  const mine = el('input', { type: 'checkbox' }), named = el('input', { type: 'checkbox' }); named.checked = true; let chose = false;
  const crowd = el('select', {}, el('option', { value: 'bend' }, 'bend the lines'), el('option', { value: 'move' }, 'move the names'), el('option', { value: 'break' }, 'break the lines'), el('option', { value: 'hide' }, 'leave names out'));
  const size = el('input', { id: 'animsize', type: 'text', size: '12', placeholder: 'e.g. 6 MB' });
  const sizeSays = el('div', { id: 'animsizesays', 'aria-live': 'polite' });
  size.oninput = () => { const t = size.value.trim(), b = t && GifWriter.parseSize(t); sizeSays.textContent = !t ? '' : b ? 'The file will be ' + (b >= 1e6 ? +(b / 1e6).toFixed(2) + ' MB' : b >= 1e3 ? +(b / 1e3).toFixed(1) + ' KB' : b + ' bytes') + ' or less.' : 'That is not a size yet. Write a number and KB or MB, like 6 MB.'; };
  const play = el('button', {}, 'Stop'), snap = el('button', {}, 'Save this year as a snapshot'), clear = el('button', {}, 'Clear snapshots');
  const gif = el('button', {}, 'Save GIF'), mp4 = el('button', {}, 'Save MP4'), webm = el('button', {}, 'Save WebM');
  const need = el('button', {}, 'Open Your data');
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play'; };
  const opts = () => ({ smooth: fade.checked, fps: 25, target: size.value.trim() });
  function start() {
    stop(); if (!movie) return;
    const film = movie.plan(opts()); let i = 0, due = performance.now(); play.textContent = 'Stop';
    /* kept to the clock: a slow device leaves pictures out instead of running slow */
    (function step() { const now = performance.now(); while (i < film.length - 1 && due + film[i][3] < now) due += film[i++][3]; const f = film[i]; movie.draw(f[0], f[1], f[2], f[4]); due += f[3]; i = (i + 1) % film.length; if (!i) due = Math.max(due, performance.now()); timer = setTimeout(step, Math.max(0, due - performance.now())); })();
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
    const me = ++run; stop(); movie = null; stage.replaceChildren(); if (film) { film.close(); film = null; } sheet.replaceChildren(); const own = !from.value; for (const x of [mode, fade, named, crowd]) x.parentNode.hidden = !own; [snap, clear, need].forEach(b => b.hidden = !own); snapList.hidden = !own;
    if (!own) { mine.parentNode.hidden = true; msg.textContent = 'Opening the template\u2026'; const f = await window.mods.film(from.value); if (me !== run) return f.close(); film = movie = f; sheet.append(f.form); [play, gif, mp4, webm].forEach(b => b.disabled = false); const show = () => { if (film !== f) return; if (!f.canvas) { stop(); return stage.replaceChildren(); } f.canvas.style.cssText = 'width:100%;height:auto;display:block'; stage.replaceChildren(f.canvas); start(); }; f.onchange = show; msg.textContent = ''; const can = await f.formats(); if (me !== run) return; mp4.hidden = !can.mp4; webm.hidden = !can.webm; return show(); }
    const d = shown(), what = pick();
    snap.hidden = !d || !!d.labels; clear.hidden = !snaps.length; mine.parentNode.hidden = snaps.length < 2; need.hidden = !!what;
    snapList.textContent = snaps.length ? 'Snapshots: ' + snaps.map(s => s.label).join(', ') : '';
    [play, gif, mp4, webm].forEach(b => b.disabled = !what); mode.disabled = !what;
    if (!what) { msg.textContent = d ? 'This table has one year. Save it as a snapshot, then load another table and save that, to compare them.' : 'First load a table under Your data and show it on the map. Several years play as a movie.'; return; }
    msg.textContent = 'Drawing\u2026';
    const s = await layerShapes(what.layer); if (me !== run) return;
    const canChange = what.kind === 'count' || what.kind === 'median'; mode.options[1].disabled = !canChange; if (!canChange) mode.value = 'value'; else if (!chose) mode.value = 'change';   /* a change is easy to see, so it comes first until the person picks */
    movie = MapMovie.create({ paths: s.paths, borders: s.borders, labels: what.labels, mode: mode.value,
      values: what.lists.map(list => Float64Array.from(s.rows, r => list[r] === null || list[r] === undefined || list[r] === '' ? NaN : +list[r])),
      breaks: what.breaks, colors: what.colors, keys: what.keys, names: s.names, centers: s.centers, counted: what.kind === 'count', showNames: named.checked, crowded: crowd.value,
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
    const say = p => msg.textContent = 'Making the file\u2026 ' + (typeof p === 'string' ? p : Math.round(p * 100) + '%');
    if (size.value.trim() && !GifWriter.parseSize(size.value)) { msg.textContent = 'Write the file size like 6 MB or 200 KB, or leave it empty.'; busy = false; return; }
    try {
      say(0);
      const blob = kind === 'gif' ? await m.gif(opts(), say) : await m.video(opts(), kind, say);
      const a = el('a', { href: URL.createObjectURL(blob), download: 'map-movie.' + kind }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
      window.madeMovie = blob; msg.textContent = 'Saved (' + (blob.size < 1e6 ? (blob.size / 1000).toFixed(1) + ' KB' : (blob.size / 1e6).toFixed(2) + ' MB') + ').' + (blob.note ? ' ' + blob.note : '');
    } catch (e) { msg.textContent = 'Could not make the file: ' + e.message; }
    busy = false;
  }
  play.onclick = () => timer ? stop() : start();
  gif.onclick = () => save('gif'); mp4.onclick = () => save('mp4'); webm.onclick = () => save('webm');
  from.onchange = safe; mode.onchange = () => { chose = true; safe(); }; fade.onchange = mine.onchange = safe; named.onchange = () => { if (movie) movie.names(named.checked); crowd.disabled = !named.checked; }; crowd.onchange = safe;
  snap.onclick = () => {
    const d = shown(); if (!d) { msg.textContent = 'Show a table on the map first.'; return; } const i = d.when(), t = timeName(d.times[i]);
    if (snaps.length && (snaps[0].layer !== d.layer || snaps[0].kind !== d.kind)) { msg.textContent = 'Snapshots must be the same kind of figure at the same level. Clear them to start another set.'; return; }
    let label = t || d.name.slice(0, 22), n = 2; while (snaps.some(s => s.label === label)) label = (t || d.name.slice(0, 18)) + ' (' + n++ + ')';
    snaps.push({ label, layer: d.layer, kind: d.kind, name: snaps.length ? snaps[0].name : d.name.replace(/ \d{4}$/, ''), out: d.outs[i].slice() });
    safe();
  };
  clear.onclick = () => { snaps.length = 0; mine.checked = false; safe(); };

  const css = el('style', {}, '#animveil{position:fixed;inset:0;z-index:31;background:#0006;touch-action:none}#animveil[hidden]{display:none}#anim{position:absolute;right:8px;top:8px;width:min(640px,calc(100vw - 16px));max-height:calc(100% - 16px);overflow:auto;box-sizing:border-box;background:#fff;color:#1c2430;border-radius:12px;box-shadow:0 8px 30px #0004;padding:10px 12px;font:14px/1.4 system-ui,sans-serif}#anim div{margin:6px 0}#anim button,#anim select{font:14px system-ui;padding:7px 11px;margin:0 6px 6px 0;border-radius:8px;border:1px solid #9aa4b2;background:#fff;color:#1c2430}#anim label{margin-right:12px;display:inline-block}#anim [hidden]{display:none}#anim button:disabled{opacity:.45}');
  const close = el('button', { style: 'float:right' }, 'Close');
  const box = el('section', { id: 'anim', 'aria-label': 'Animate' }, close, el('b', {}, 'Animate'), msg, stage,
    el('div', {}, el('label', {}, 'Start from ', from)), sheet, el('div', {}, el('label', {}, 'Show ', mode), el('label', {}, fade, ' Smooth fade (off: jump date to date)'), el('label', {}, named, ' Name the biggest movers'), el('label', {}, 'When names are crowded ', crowd), el('label', {}, mine, ' Play my snapshots')),
    el('details', {}, el('summary', {}, 'Advanced'), el('div', {}, el('label', {}, 'Target file size ', size)), sizeSays, el('div', {}, 'Leave empty for the usual file. With a size (like 6 MB or 200 KB) the file is made at or under it; it takes a few tries.')),
    el('div', {}, play, gif, mp4, webm, need), el('div', {}, snap, clear), snapList);
  const veil = el('div', { id: 'animveil' }, box); veil.hidden = true;
  const shut = () => { run++; stop(); veil.hidden = true; };
  close.onclick = shut;
  need.onclick = () => { shut(); document.getElementById('ownbtn').click(); };
  document.head.append(css); document.body.append(veil);
  const ready = (async () => { await load('place.js'); await load('map-movie.js'); await load('gif-writer.js'); await load('clip-writer.js'); await load('movie-views.js'); window.animViews(box); })();
  window.animOpen = async () => { await ready; if (from.options.length < 2 && window.mods && window.mods.films) for (const q of window.mods.films()) from.append(el('option', { value: q.id }, 'Template: ' + q.name)); veil.hidden = false; await safe(); };
})();
