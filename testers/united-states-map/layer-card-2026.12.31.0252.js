/* The "More layers" card: one switch for each layer module, and its few choices and key under it while it is on. Copyright (c) 2026 LFC Foundry, MIT.
   const card = gatlasLayerCard(host, afterElement)
   host = { list: [{ id, name }] (layers only), figures (the map's figure list), load(id) -> the module's spec, open(id, options) -> the module's handle, close(id), pad(padding or null), fade(id, { opacity: 0..1, rules: [{ figure, op: 'over'|'under', value, opacity }] } or null) }
   fade gets the rules in the order that wins: the first one that fits a county. On the card, as in Label rules, a rule lower in the list wins.
   card.key(id, element or null) is what the host's ctx.key calls for a layer. card.set(id, true | options | false) turns one on or off. */
(function (G) {
'use strict';
G.gatlasLayerCard = (host, after) => {
  document.head.append(Object.assign(document.createElement('style'), { textContent: '#more{margin:0 0 12px}#moreb{width:100%;margin-bottom:6px}#mores .r{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none}#mores .r button{flex:1 0 auto;white-space:nowrap;padding:0 8px}#mores label{display:grid;gap:1px;font-size:11px;opacity:.9}#mores .key{flex-basis:100%;display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px}#mores .key i{display:inline-block;width:16px;height:13px}#mores{color:#12363f}@media (max-width:900px){#mores{position:fixed;z-index:8;left:8px;right:8px;bottom:8px;max-height:39dvh;overflow:auto;background:#fff;border-radius:14px;padding:10px;box-shadow:0 8px 30px #0f2a3a55}#mores .dn{width:100%;margin-top:8px}}#mores [hidden]{display:none}#mores[hidden]{display:none!important}#more button,#more select,#mores button,#mores select{border:0;border-radius:8px;min-height:34px;padding:0 10px;background:color-mix(in srgb,currentColor 8%,transparent);color:inherit;font:inherit;font-size:13px}#mores button[aria-pressed=true]{background:#12363f;color:#fff}#mores .o{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px;font-size:13px}#mores .o b{min-width:64px}#mores .sw{display:grid;grid-template-columns:repeat(3,13px);gap:1px;transform:scaleY(-1)}#mores .sw i{width:13px;height:13px}' }));
  const box = Object.assign(document.createElement('div'), { id: 'more' }), row = document.createElement('div'), opts = document.createElement('div'); row.className = 'r';
  const head = Object.assign(document.createElement('button'), { textContent: host.list.length === 1 ? host.list[0].name : 'More layers', id: 'moreb' }); head.setAttribute('aria-expanded', 'false');
  const sheet = Object.assign(document.createElement('div'), { id: 'mores' }), done = Object.assign(document.createElement('button'), { textContent: 'Done', className: 'dn' }), phone = innerWidth <= 900;
  sheet.hidden = true; sheet.append(row, opts); box.append(head); after.after(box);
  // on a phone the choices sit in their own card at the bottom, so the map stays in sight
  if (phone) { sheet.append(done); document.body.append(sheet); done.onclick = () => fold(false); } else box.append(sheet);
  // while the card is open on a phone, the top panel folds away and the map takes its room
  const fold = open => { sheet.hidden = !open; head.setAttribute('aria-expanded', String(open)); if (!phone) return; const top = document.querySelector('#top'); if (top) top.style.display = open ? 'none' : ''; host.pad(open ? [14, 8, Math.min(innerHeight * .34, sheet.offsetHeight) + 14, 8] : null); };
  head.onclick = () => fold(sheet.hidden);
  const figures = () => Object.keys(host.figures).filter(k => k[0] !== '_').map(k => [k, host.figures[k].title]);
  const on = {}, state = {}, specs = {}, handles = {}, keys = {}, waits = {};
  const fail = e => { console.error(e); window.err = String(e.stack || e); };
  /* see-through: one slider for the whole layer, and "Only where" rules written like Label rules (When ... Then ...) */
  document.head.append(Object.assign(document.createElement('style'), { textContent: '#mores .see{flex-basis:100%;display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px}#mores .see input[type=range]{flex:1;min-width:90px;min-height:34px;accent-color:#12363f}#mores .see output{min-width:34px;text-align:right}#mores .rule{flex-basis:100%;display:grid;gap:4px;border:1px solid #12363f33;border-radius:8px;padding:6px}#mores .rule .l{display:flex;gap:6px;align-items:center;flex-wrap:wrap}#mores .rule b{min-width:38px}#mores .rule input{width:80px;min-height:32px;box-sizing:border-box;border:1px solid #12363f55;border-radius:8px;padding:0 8px;font:inherit;font-size:13px}' }));
  const faded = {}, num = v => { const t = String(v).replace(/[,$%\s]/g, '').toLowerCase(), m = /^(-?[\d.]+)([km]?)$/.exec(t); return m ? +m[1] * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1) : NaN; };
  const PERCENT = [0, 25, 50, 75, 90, 100].map(n => [n, n + '%']);
  const fade = id => { const f = faded[id]; if (!host.fade) return; if (!f) return; const rules = f.rules.map(r => ({ figure: r.figure, op: r.op, value: num(r.value), opacity: 1 - r.see / 100 })).filter(r => r.value === r.value).reverse();
    host.fade(id, on[id] && (f.see || rules.length) ? { opacity: 1 - f.see / 100, rules } : null); };
  const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const seeThrough = (o, id, name) => { if (!host.fade) return; const f = faded[id] ||= { see: 0, rules: [] };
    const said = make('output', { textContent: f.see + '%' }), slide = make('input', { type: 'range', min: 0, max: 100, step: 5, value: f.see }); slide.setAttribute('aria-label', name + ': see-through');
    slide.oninput = () => { f.see = +slide.value; said.textContent = f.see + '%'; fade(id); };
    o.append(make('div', { className: 'see' }, make('span', { textContent: 'See-through' }), slide, said, make('button', { textContent: '+ Only where\u2026', onclick: () => { f.rules.push({ figure: figures()[0][0], op: 'over', value: '', see: 75 }); show(); } })));
    const pick = (r, k, list, label, redraw) => { const s = make('select', { onchange: () => { r[k] = list.find(x => String(x[0]) === s.value)[0]; fade(id); if (redraw) show(); } }, ...list.map(([v, t]) => make('option', { value: String(v), textContent: t }))); s.value = String(r[k]); s.setAttribute('aria-label', name + ' rule: ' + label); return s; };
    f.rules.forEach((r, i) => { const F = host.figures[r.figure], br = F.breaks, value = make('input', { value: r.value, placeholder: br && F.short ? F.short(br[br.length >> 1]) : '50,000', inputMode: 'decimal' }); value.setAttribute('aria-label', name + ' rule: value'); value.oninput = () => { r.value = value.value; fade(id); };
      o.append(make('div', { className: 'rule' }, make('div', { className: 'l' }, make('b', { textContent: 'When' }), pick(r, 'figure', figures(), 'figure', true), pick(r, 'op', [['over', 'over'], ['under', 'under']], 'over or under'), value, make('button', { textContent: '\u2715', title: 'Remove this rule', onclick: () => { f.rules.splice(i, 1); fade(id); show(); } })),
        make('div', { className: 'l' }, make('b', { textContent: 'Then' }), make('span', { textContent: 'see-through' }), pick(r, 'see', PERCENT, 'see-through')))); });
    if (f.rules.length > 1) o.append(make('small', { textContent: 'A rule lower in the list wins.' })); };
  const show = () => { opts.textContent = ''; for (const { id, name } of host.list) { const spec = specs[id]; if (!on[id] || !spec) continue;
    const o = document.createElement('div'); o.className = 'o'; o.append(Object.assign(document.createElement('b'), { textContent: name }));
    if (spec.credit) o.title = spec.credit;
    for (const [key, label, list] of spec.options ? spec.options(figures(), state[id]) : []) { const s = document.createElement('select'); s.setAttribute('aria-label', name + ': ' + label); for (const [v, t] of list) s.add(new Option(t, String(v), false, String(state[id][key]) === String(v)));
      s.onchange = () => { const v = list.find(x => String(x[0]) === s.value)[0], change = spec.choose ? spec.choose(key, v) : { [key]: v }; Object.assign(state[id], change); step(id, () => handles[id]?.set(change)); show(); }; const l = document.createElement('label'); l.append(label, s); o.append(l); }
    if (keys[id]) o.append(keys[id]); seeThrough(o, id, name); opts.append(o); } if (!sheet.hidden) fold(true); };
  // what is asked of one layer is done in order
  const step = (id, fn) => waits[id] = (waits[id] || Promise.resolve()).then(fn).catch(e => { fail(e); on[id] = false; mark(); show(); });
  const mark = () => [...row.children].forEach(b => b.setAttribute('aria-pressed', !!on[b.dataset.k]));
  const set = window.moreSet = (id, v) => { if (v && sheet.hidden) fold(true); on[id] = !!v; mark(); show();
    return step(id, async () => { if (!v) { if (handles[id]) { handles[id] = null; keys[id] = null; fade(id); await host.close(id); } show(); return; }
      const spec = specs[id] = await host.load(id); state[id] = { ...spec.start, ...(v === true ? {} : v) }; show();
      if (handles[id]) await handles[id].set(state[id]); else handles[id] = await host.open(id, state[id]); fade(id); show(); }); };
  for (const { id, name } of host.list) { const b = Object.assign(document.createElement('button'), { textContent: name }); b.dataset.k = id; b.setAttribute('aria-pressed', 'false'); b.onclick = () => set(id, !on[id]); row.append(b); }
  window.moreKept = () => ({ on: Object.fromEntries(Object.keys(on).filter(id => on[id] && state[id]).map(id => [id, state[id]])), faded });
  window.moreRestore = async k => { Object.assign(faded, k.faded); for (const [id, v] of Object.entries(k.on)) await set(id, v); };
  return { set, open: () => fold(true), key(id, e) { keys[id] = e; show(); } };
};
})(window);
