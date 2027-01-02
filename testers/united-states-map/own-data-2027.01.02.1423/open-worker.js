/* The part of "Your data" that opens files and looks for places, away from the page. Uses open-any and place-finder. Copyright (c) 2026 LFC Foundry, MIT. */
let P = null, items = [], got = {}, turn = 0;
const say = t => postMessage({ tell: t });
const title = i => [i.path, i.name].filter(Boolean).join(' ').replace(/[\\/]/g, ' ');
const look = async n => { const i = items[n]; if (got[n]) return got[n]; say('Looking for places in ' + i.name);
  if (i.csv.size > 120 << 20) return { says: 'This table is too big to match to places here (' + Math.round(i.csv.size / 1048576) + ' MB as text). Trim it to the columns you need.' };
  if (i.csv.size > 12 << 20) { const head = await i.csv.slice(0, 65536).text(), h = head.slice(0, head.indexOf('\n') + 1); let any = false; for (const at of [0, .5, .95]) { const from = Math.floor(i.csv.size * at); let x = await i.csv.slice(from, from + (1 << 20)).text(); x = at ? h + x.slice(x.indexOf('\n') + 1) : x; x = x.slice(0, x.lastIndexOf('\n')); if ((await P.table(x, { title: i.name })).ways.length) { any = true; break; } } if (!any) return { says: 'No places were found in three samples of this big table (the start, the middle and the end), so the rest was not searched.' }; }
  const mine = turn, q = await P.table(await i.csv.text(), { title: title(i) }); if (mine === turn) got[n] = q; return q; };
const does = {
  async start(d) { P = await PlaceFinder.make(d); return true; },
  async open(list) { const mine = ++turn; items = []; got = {}; const r = await OpenAny.open(list, { onProgress: p => { if (mine === turn) say('Opening ' + (p.done + 1) + ' of ' + p.of + ': ' + p.path); } }); if (mine !== turn) throw Error('Another file was opened.'); items = r.items;
    return { summary: r.summary, left: r.left, notes: r.notes, items: items.map((i, n) => ({ n, kind: i.kind, name: i.name, path: i.path, from: i.from, rows: typeof i.rows === 'number' ? i.rows : null, big: i.csv ? i.csv.size : 0, shapes: i.features ? i.features.length : 0, photos: i.photos })) }; },
  shapes: n => items[n].features,
  far: l => l.filter(([x, y]) => !P.inUS(y, x)).length,
  words: n => P.words(items[n].text.slice(0, 4e6)),
  // the cleaned table, for the panel's other choices (years, rows that did not match, saving)
  async plain(n) { const q = await look(n); return q.table ? { names: q.names, cols: q.table.cols, rows: q.rows, uneven: q.table.uneven || 0 } : null; },
  // notes about a made-up column are only shown while that column is used
  async guess(n, o) { const out = await this.guess_(n, o), w = got[n] && got[n].way; if (out.notes && w) out.notes = out.notes.filter(t => !/^(The state was taken from the end|ZIP codes were taken)/.test(t) || /(State at the end of|ZIP code in) /.test(w.label)); return out; },
  async guess_(n, o) { const q = await look(n); if (!q.table) return { says: q.says, notes: [], ways: [], columns: [] };
    o = o || {}; if (o.way !== undefined) q.use(o.way); if (o.column) q.pick(o.column);
    const k12 = q.names.slice(0, 12), out = { says: q.says, notes: q.notes, sure: q.sure, rows: q.rows, ways: q.ways.map(w => ({ label: w.label, matched: w.matched })), way: q.ways.indexOf(q.way), columns: q.columns.map(c => ({ name: c.name, label: c.label, count: !!c.count })), column: q.column && q.column.name, label: q.column && (q.column.count ? 'rows' : q.column.label), names: k12, head: Array.from({ length: Math.min(6, q.rows) }, (_, r) => k12.map(k => q.table.cols[k][r])) };
    if (!q.way || o.brief) return out;
    if (q.way.kind === 'points') { const p = q.points(); out.total = p.length; if (q.column && q.column.wide) out.notes = [...q.notes, 'The dots show the latest year, ' + q.column.years[q.column.years.length - 1] + '.']; out.points = p.length > 50000 ? Array.from({ length: 50000 }, (_, i) => p[Math.floor(i * p.length / 50000)]) : p; return out; }
    out.layer = q.way.kind; const ix = q.way.kind === 'county' ? P.counties : P.states; out.ids = Array.from(ix.id);
    if (!q.column) { const s = new Set(q.way.prop.match.rows); out.kind = 'marks'; out.times = [null]; out.outs = [out.ids.map((_, k) => s.has(k) ? 1 : null)]; return out; }
    let v, c = o.combine; try { v = q.values(undefined, c); } catch (e) { v = { need: 1, kind: 'rate' }; }
    if (v.need) { out.combines = v.kind === 'count' ? ['sum', 'mean', 'last'] : v.kind === 'category' ? ['last'] : ['mean', 'last']; c = out.combines.includes(q.how()) ? q.how() : out.combines[0]; v = q.values(undefined, c); } else if (c) out.combines = q.column.kind === 'count' ? ['sum', 'mean', 'last'] : q.column.kind === 'category' ? ['last'] : ['mean', 'last'];
    out.combine = c; out.says = q.say(c); out.kind = v.kind; out.times = v.outs ? v.years : [v.year === undefined ? null : v.year]; out.outs = (v.outs || [v.out]).map(x => Array.from(x)); return out; }
};
onmessage = async e => { const { id, name, a } = e.data; try { postMessage({ id, v: await does[name](...a) }); } catch (x) { postMessage({ id, bad: String(x && x.message || x), stack: String(x && x.stack) }); } };
postMessage({ ready: 1 });
