/* Label rules: which names look how, and which don't show. Rules run top to bottom; a later rule wins. Rules stay in this browser. Needs the engine's map.labels(fn) (host/engine-labels.py). */
(() => {
const KEY = 'gatlas-label-rules', FOR = [['any', 'All names'], ['city', 'City names'], ['state', 'State names'], ['county', 'County names'], ['tract', 'Tract names']],
  WHEN = [['always', 'always'], ['people', 'people'], ['figure', 'the figure shown'], ['name', 'name contains']], OP = [['over', 'over'], ['under', 'under']],
  SHOW = [['1', 'show'], ['0', "don't show"]], COLOR = [['', 'usual color'], ['#8b1e1e', 'dark red'], ['#0b3d91', 'dark blue'], ['#14532d', 'dark green'], ['#6b7280', 'gray'], ['#000000', 'black']],
  WEIGHT = [['', 'usual weight'], ['400', 'light'], ['800', 'bold']], SIZE = [['1', 'usual size'], ['0.8', 'smaller'], ['1.3', 'larger'], ['1.7', 'much larger']], CAPS = [['', 'usual letters'], ['1', 'CAPITALS'], ['0', 'No capitals']], SLANT = [['', 'upright'], ['1', 'italic']];
const num = v => { const t = String(v).replace(/[,$%\s]/g, '').toLowerCase(), m = /^(-?[\d.]+)([km]?)$/.exec(t); return m ? +m[1] * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1) : NaN; };
// the rules turned into the one question the map asks for each name
const asker = rules => { const list = rules.map(r => ({ ...r, n: num(r.value), t: String(r.value || '').toLowerCase() })); return q => { let out = {}, show = true; for (const r of list) {
  if (r.for !== 'any' && r.for !== q.level) continue;
  if (r.when === 'name') { if (!r.t || !String(q.name).toLowerCase().includes(r.t)) continue; }
  else if (r.when !== 'always') { const v = r.when === 'people' ? q.people : q.value; if (!(v === +v) || !(r.n === r.n) || !(r.op === 'under' ? v < r.n : v > r.n)) continue; }
  show = r.show !== '0'; if (r.color) out.color = r.color; if (r.weight) out.weight = +r.weight; if (r.size && r.size !== '1') out.size = +r.size; if (r.caps) out.caps = r.caps === '1'; if (r.slant) out.italic = true; }
  return show ? out : null; }; };
const clean = rules => Array.isArray(rules) ? rules.filter(r => r && typeof r === 'object').slice(0, 30) : null;
const saved = () => { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return null; } };
const CSS = '#lbl-rules{position:fixed;right:10px;top:10px;width:min(440px,calc(100vw - 20px));max-height:70vh;overflow:auto;box-sizing:border-box;background:#fff;color:#1c2430;border-radius:12px;box-shadow:0 8px 30px #0005;padding:10px 12px;font:14px system-ui;z-index:30}#lbl-rules h3{margin:0;font-size:15px;display:flex;justify-content:space-between;align-items:center}#lbl-rules .r{border:1px solid #d6dbe4;border-radius:10px;padding:6px 8px;margin:8px 0}#lbl-rules .l{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:4px 0}#lbl-rules b{width:40px}#lbl-rules select,#lbl-rules input,#lbl-rules button{font:inherit;color:inherit;border:1px solid #9aa4b2;border-radius:7px;background:#f7f9fc;padding:4px 6px}#lbl-rules input{width:110px}#lbl-rules p{margin:6px 0 0;color:#556}';
const panel = (rules, changed) => {
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const box = el('div', { id: 'lbl-rules' }), style = el('style', { textContent: CSS }); let folded = innerWidth < 641, timer = 0;
  const tell = () => { clearTimeout(timer); timer = setTimeout(() => changed(rules), 250); };
  const pick = (r, k, list, redraw) => { const s = el('select', { onchange: () => { r[k] = s.value; if (redraw) draw(); tell(); } }, ...list.map(([value, text]) => el('option', { value, textContent: text }))); s.value = r[k] ?? list[0][0]; s.setAttribute('aria-label', k); return s; };
  const line = (title, ...kids) => el('div', { className: 'l' }, el('b', { textContent: title }), ...kids);
  const draw = () => {
    const head = el('h3', {}, el('span', { textContent: 'Label rules' }), el('button', { textContent: folded ? 'Edit' : 'Fold', onclick: () => { folded = !folded; draw(); } }));
    if (folded) return box.replaceChildren(head);
    const cards = rules.map((r, i) => { const when = [pick(r, 'when', WHEN, true)];
      if (r.when === 'people' || r.when === 'figure') when.push(pick(r, 'op', OP));
      if (r.when && r.when !== 'always') { const f = el('input', { value: r.value || '', placeholder: r.when === 'name' ? 'San' : '50,000', oninput: () => { r.value = f.value; tell(); } }); f.setAttribute('aria-label', 'value'); when.push(f); }
      const then = [pick(r, 'show', SHOW, true)]; if (r.show !== '0') then.push(pick(r, 'color', COLOR), pick(r, 'weight', WEIGHT), pick(r, 'size', SIZE), pick(r, 'caps', CAPS), pick(r, 'slant', SLANT));
      return el('div', { className: 'r' }, line('For', pick(r, 'for', FOR), el('button', { textContent: '\u2715', title: 'Remove this rule', style: 'margin-left:auto', onclick: () => { rules.splice(i, 1); draw(); tell(); } })), line('When', ...when), line('Then', ...then)); });
    box.replaceChildren(head, ...cards, el('button', { textContent: '+ Add a rule', onclick: () => { rules.push({ for: 'city', when: 'always', show: '1' }); draw(); tell(); } }), el('p', { textContent: 'A rule lower in the list wins. Kept in this browser.' }));
  };
  draw(); document.body.append(style, box);
  return { set(next) { rules = next; draw(); }, remove() { clearTimeout(timer); box.remove(); style.remove(); } };
};
gatlasModule({ api: 1, kind: 'layer', id: 'labels', version: '1.0.0', name: 'Label rules', fade: false,
  options: () => [], start: { rules: null },
  async open(ctx) {
    if (!ctx.map.labels) throw Error('Label rules need a newer map');
    const first = [{ for: 'state', when: 'always', show: '1', color: '#8b1e1e', caps: '1' }];
    let rules = clean(ctx.options && ctx.options.rules) || saved() || first;
    const apply = next => { rules = next; try { localStorage.setItem(KEY, JSON.stringify(rules)); } catch {} ctx.map.labels(asker(rules)); };
    const ui = panel(rules, apply); ctx.map.labels(asker(rules));
    return { set(o = {}) { const r = clean(o.rules); if (r) { apply(r); ui.set(r); } }, restyle() {}, close() { ui.remove(); ctx.map.labels(null); } };
  } });
})();
