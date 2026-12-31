/* Copyright (c) 2026 LFC Foundry. MIT License.
 * "Map snapshots" for Animate: keep the map as it is now (figure and zoom), then play the kept views one after another and save GIF or video.
 * Honesty: colors of two different figures are never blended; each figure has its own color set, title, unit line and key, and they change
 * together. Only the camera glides. Values come from the page's own formulas, by county (by state for a state-only figure). */
(function () {
  'use strict';
  const RAMPS = [['#eff3ff', '#08306b'], ['#fff3e6', '#8c2d04'], ['#eef8ea', '#00441b'], ['#f5f0fa', '#3f007d']];
  const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join(''), rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const ramp = (i, n) => { const [a, b] = RAMPS[i % RAMPS.length].map(rgb); return Array.from({ length: n }, (_, k) => hex(a.map((v, j) => v + (b[j] - v) * k / Math.max(1, n - 1)))); };
  const el = (t, a = {}, ...k) => { const e = document.createElement(t); for (const [x, v] of Object.entries(a)) if (x.startsWith('on')) e[x] = v; else e.setAttribute(x, v); e.append(...k); return e; };
  const W = 960, H = 600, TOP = 84, BOT = 532, FULL = [0, TOP, W, BOT];
  const levels = {};
  async function open(S, name) {
    const f = S.map.files[name]; if (!f) throw Error('the map has no file ' + name);
    const u = new Uint8Array(await (f.blob ? f.blob.arrayBuffer() : (await fetch(f.url)).arrayBuffer()));
    return { size: u.length, get: async (a, b) => u.subarray(a, b) };
  }
  function level(S, name) {
    return levels[name] ||= (async () => {
      const file = name === 'state' ? 'us-states' : 'us-counties', src = await open(S, file);
      const G = await Geo.open(src, { head: src.size }), Y = await Geo.openYears(await open(S, name === 'state' ? 'us-survey-states' : 'us-survey-counties'), { map: G });
      const v = await G.view(null, 8, { keep: true }), maker = MapMovie.usa(W, H), at = MapMovie.usa.point, rows = Array.from(v.place), box = Int32Array.from(v.box);
      const g = Geo.paths(v, Int32Array.from(rows, (_, i) => i), { x: 0, y: 0, sx: 1, sy: 1 }, maker);
      const ids = (await G.rows(rows, ['GEOID'])).GEOID.map(x => String(x).padStart(name === 'state' ? 2 : 5, '0'));
      return { G, Y, rows, box, at, ids, paths: rows.map((_, i) => g.fills[i] ? g.fills[i].path : null), borders: g.borders.path, cols: {} };
    })().catch(e => { delete levels[name]; throw e; });
  }
  /* one column the way the page defines it: '@X' is from the survey table, ['ALAND', factor] is scaled */
  async function column(L, def) {
    const [name, k] = def, key = name + (k || '');
    if (L.cols[key]) return L.cols[key];
    let a;
    if (name[0] === '@') a = (await L.Y.rows(L.rows, [name.slice(1)]))[name.slice(1)].slice(0, L.rows.length);
    else { const all = await L.G.column(name); a = Float64Array.from(L.rows, r => all[r] * (k || 1)); }
    return L.cols[key] = a;
  }
  async function values(S, L, lv, f) {
    const cols = {};
    for (const [k, def] of Object.entries(S.cols)) if (def[0][0] !== '#') { try { cols[k] = await column(L, def); } catch (e) { cols[k] = null; } }
    return Float64Array.from(L.rows, (_, i) => { try { const v = f.value(lv, cols, i, L.ids[i]); return typeof v === 'number' ? v : NaN; } catch (e) { return NaN; } });
  }
  /* what part of the country the map shows now, as a box in the movie's own picture */
  async function camera(S, L) {
    const m = S.map, at = m.at(), r = document.getElementById('map').getBoundingClientRect(), n = L.rows.length, B = L.box;
    const ok = i => (B[4 * i + 2] - B[4 * i]) < 180e6;
    const pts = Array.from({ length: n }, (_, i) => ok(i) ? [(B[4 * i] + B[4 * i + 2]) / 2e6, (B[4 * i + 1] + B[4 * i + 3]) / 2e6] : [0, 0]);
    const xy = Array.from(await m.project(pts));
    let see = []; for (let i = 0; i < n; i++) { const x = (xy[2 * i] - at.x) * at.k + r.width / 2, y = (xy[2 * i + 1] - at.y) * at.k + r.height / 2;   /* at() is the middle of the screen */ if (ok(i) && x >= 0 && y >= 0 && x <= r.width && y <= r.height) see.push(i); }
    if (see.length > n * 0.6) return FULL.slice();
    if (!see.length) { let best = 0, d = 1e30; for (let i = 0; i < n; i++) { const x = xy[2 * i] - at.x, y = xy[2 * i + 1] - at.y, q = x * x + y * y; if (ok(i) && q < d) { d = q; best = i; } } see = [best]; }
    const box = [1e9, 1e9, -1e9, -1e9];
    for (const i of see) for (const [a, b] of [[0, 1], [2, 1], [0, 3], [2, 3]]) { const p = L.at(B[4 * i + a] / 1e6, -B[4 * i + b] / 1e6); box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); }
    return box[2] - box[0] >= 600 ? FULL.slice() : box;   /* most of the country in sight: show it all */
  }
  const snaps = [];
  async function capture() {
    const S = window.animHooks.state();
    if (S.kind !== 'places') throw Error('Map snapshots work in the Places view.');
    const f = S.F[S.key], lv = f.levels && !f.levels.includes('county') ? 'state' : 'county', L = await level(S, lv);
    const vals = await values(S, L, lv, f);
    if (!vals.some(v => v === v)) throw Error('This figure has no values by county or state.');
    const cam = await camera(S, L), label = f.title + (cam[2] - cam[0] < W - 1 ? ' (zoomed)' : '');
    snaps.push({ key: S.key, level: lv, L, vals, cam, label, title: f.title, unit: (S.UNIT[S.key] || f.name) + ', by ' + lv, breaks: f.breaks.slice(), short: f.short, survey: !!f.survey, own: S.key === 'own' });
    return snaps[snaps.length - 1];
  }
  function movie() {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d', { willReadFrequently: true });
    const figs = [...new Set(snaps.map(s => s.key))];
    const text = (t, x, y, size, color, bold) => { cx.font = (bold ? 'bold ' : '') + size + 'px system-ui, sans-serif'; cx.fillStyle = color; cx.fillText(t, x, y); };
    function draw(i, cam) {
      const s = snaps[i], colors = ramp(figs.indexOf(s.key), s.breaks.length + 1), L = s.L;
      cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H);
      const k = Math.min(940 / Math.max(20, cam[2] - cam[0]), (BOT - TOP) / Math.max(20, cam[3] - cam[1]), 40), full = cam[2] - cam[0] >= W - 1;
      cx.save(); cx.beginPath(); cx.rect(0, TOP, W, BOT - TOP); cx.clip();
      if (!full) cx.setTransform(k, 0, 0, k, W / 2 - k * (cam[0] + cam[2]) / 2, (TOP + BOT) / 2 - k * (cam[1] + cam[3]) / 2);
      for (let j = 0; j < L.paths.length; j++) { const p = L.paths[j], v = s.vals[j]; if (!p) continue; let b = 0; if (v === v) { while (b < s.breaks.length && v >= s.breaks[b]) b++; cx.fillStyle = colors[b]; } else cx.fillStyle = '#c9c4bd'; cx.fill(p, 'evenodd'); }
      cx.strokeStyle = 'rgba(60,60,60,.55)'; cx.lineWidth = (full ? 0.6 : 0.8) / (full ? 1 : k); cx.stroke(L.borders); cx.restore();
      cx.fillStyle = colors[colors.length - 1]; cx.fillRect(0, 0, 8, TOP - 6);
      text(s.title, 20, 36, 28, '#111', true); text(s.unit, 20, 64, 17, colors[colors.length - 1], true);
      if (snaps.length > 1) text((i + 1) + ' of ' + snaps.length, W - 80, 30, 14, '#666');
      const sw = 74, x = 20, y = H - 36;
      colors.forEach((c, j) => { cx.fillStyle = c; cx.fillRect(x + j * sw, y - 16, sw, 12); cx.strokeStyle = '#999'; cx.lineWidth = 1; cx.strokeRect(x + j * sw, y - 16, sw, 12); });
      cx.textAlign = 'center'; s.breaks.forEach((b, j) => text(String(s.short(b)), x + (j + 1) * sw, y + 10, 12, '#111')); cx.textAlign = 'left';
      cx.fillStyle = '#c9c4bd'; cx.fillRect(x + colors.length * sw + 14, y - 16, 14, 12); text('No figure', x + colors.length * sw + 34, y - 6, 11, '#111');
      text(s.own ? 'Figures: your own table. Shapes: US Census Bureau.' : s.survey ? 'US Census Bureau: American Community Survey 2020 to 2024 (island areas: 2020 count). Estimates.' : 'US Census Bureau: 2020 Census.', 20, H - 6, 11, '#666');
    }
    /* pictures: [snapshot, camera, ms]. Between two views only the camera moves, still wearing the first view's figure and key. */
    function plan(smooth) {
      const out = [];
      snaps.forEach((s, i) => {
        out.push([i, s.cam, 2000]);
        const n = snaps[i + 1]; if (!n || !smooth || s.cam.every((v, j) => Math.abs(v - n.cam[j]) < 1)) return;
        const mid = c => [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2, c[2] - c[0], c[3] - c[1]], a = mid(s.cam), b = mid(n.cam);
        for (let t = 1; t < 25; t++) { const e = t / 25, q = e * e * (3 - 2 * e), w = a[2] * Math.pow(b[2] / a[2], q), h = a[3] * Math.pow(b[3] / a[3], q), x = a[0] + (b[0] - a[0]) * q, y = a[1] + (b[1] - a[1]) * q; out.push([i, [x - w / 2, y - h / 2, x + w / 2, y + h / 2], 40]); }
      });
      return out;
    }
    const tick = () => new Promise(r => setTimeout(r)), data = () => cx.getImageData(0, 0, W, H).data;
    async function make(kind, smooth, progress) {
      const film = plan(smooth);
      if (kind === 'gif') {
        const keys = snaps.slice(0, 8).map((s, i) => { draw(i, s.cam); return data(); });
        const enc = GifWriter.createEncoder(W, H, GifWriter.makePalette(keys, 255), { loop: true });
        for (let i = 0; i < film.length; i++) { draw(film[i][0], film[i][1]); enc.add(data(), film[i][2]); if (i % 4 === 0) { progress(i / film.length); await tick(); } }
        return new Blob([enc.finish()], { type: 'image/gif' });
      }
      const wr = ClipWriter.createWriter({ w: W, h: H, fps: 25, format: kind, bitsPerPixel: 0.15 });
      try { for (let i = 0; i < film.length; i++) { draw(film[i][0], film[i][1]); await wr.add(data().buffer, film[i][2]); if (i % 4 === 0) { progress(i / film.length); await tick(); } } return new Blob([await wr.finish()], { type: 'video/' + kind }); }
      catch (e) { wr.cancel(); throw e; }
    }
    return { canvas: cv, draw, plan, make, formats: () => ClipWriter.support(W, H, 25) };
  }

  /* the controls, added under the table controls of the Animate panel */
  window.animViews = panel => {
    const msg = el('div', { role: 'status' }), stage = el('div'), list = el('div');
    const keep = el('button', {}, 'Save the map as it is now'), play = el('button', {}, 'Play map snapshots'), clear = el('button', {}, 'Clear map snapshots');
    const gif = el('button', {}, 'Save snapshots GIF'), mp4 = el('button', {}, 'Save snapshots MP4'), webm = el('button', {}, 'Save snapshots WebM');
    const glide = el('input', { type: 'checkbox' }); glide.checked = true;
    let timer = 0, mv = null, busy = false;
    const stop = () => { clearTimeout(timer); timer = 0; };
    const refresh = () => { list.textContent = snaps.length ? snaps.map((s, i) => (i + 1) + '. ' + s.label).join('; ') : 'None saved yet. Close this, set the map (figure and zoom), come back and save it.'; const none = !snaps.length; [play, gif, mp4, webm, clear].forEach(b => b.disabled = none); };
    function show() {
      stop(); if (!snaps.length) return; mv = movie(); mv.canvas.style.cssText = 'width:100%;height:auto;display:block'; stage.replaceChildren(mv.canvas);
      const film = mv.plan(glide.checked); let i = 0; (function step() { if (!stage.isConnected || panel.closest('[hidden]')) return; const f = film[i]; mv.draw(f[0], f[1]); i = (i + 1) % film.length; timer = setTimeout(step, f[2]); })();
      mv.formats().then(c => { mp4.hidden = !c.mp4; webm.hidden = !c.webm; });
      window.viewMovie = mv;
    }
    keep.onclick = async () => { keep.disabled = true; msg.textContent = 'Saving this view\u2026'; try { await capture(); msg.textContent = 'Saved.'; refresh(); if (snaps.length > 1) show(); } catch (e) { msg.textContent = e.message; console.error(e); } keep.disabled = false; };
    play.onclick = show; glide.onchange = () => { if (timer) show(); };
    clear.onclick = () => { snaps.length = 0; stop(); stage.replaceChildren(); refresh(); };
    const save = async kind => { if (busy || !snaps.length) return; busy = true; stop(); try { if (!mv) show(); stop(); const blob = await mv.make(kind, glide.checked, p => msg.textContent = 'Making the file\u2026 ' + Math.round(p * 100) + '%'); const a = el('a', { href: URL.createObjectURL(blob), download: 'map-snapshots.' + kind }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); window.madeViews = blob; msg.textContent = 'Saved (' + (blob.size / 1048576).toFixed(1) + ' MB).'; } catch (e) { msg.textContent = 'Could not make the file: ' + e.message; } busy = false; };
    gif.onclick = () => save('gif'); mp4.onclick = () => save('mp4'); webm.onclick = () => save('webm');
    panel.append(el('div', { id: 'animviews', style: 'border-top:1px solid #dde2ea;padding-top:8px' }, el('b', {}, 'Map snapshots (the map\'s own figures and zoom)'), el('div', {}, keep, play, clear), el('label', {}, glide, ' Glide between zooms'), msg, stage, list, el('div', {}, gif, mp4, webm)));
    refresh();
    return stop;
  };
})();
