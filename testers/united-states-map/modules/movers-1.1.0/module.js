/* Copyright (c) 2026 LFC Foundry. MIT License.
 * films/movers 1.1.0: "change over time" template. Pick an area, dates and looks; the places that moved most are named.
 * Figures: the example county population table (US Census Bureau estimates) or the table shown under "Your data". */
gatlasModule({ api: 1, kind: 'film', id: 'movers', version: '1.1.0', name: 'Biggest movers',
  needs: ['calm-labels', 'change-film', 'place-picker'],
  async open(ctx) {
    const el = (t, a = {}, ...k) => { const e = document.createElement(t); for (const [x, v] of Object.entries(a)) if (x.startsWith('on')) e[x] = v; else e.setAttribute(x, v); e.append(...k); return e; };
    const STATES = { '01': 'Alabama', '02': 'Alaska', '04': 'Arizona', '05': 'Arkansas', '06': 'California', '08': 'Colorado', '09': 'Connecticut', 10: 'Delaware', 11: 'District of Columbia', 12: 'Florida', 13: 'Georgia', 15: 'Hawaii', 16: 'Idaho', 17: 'Illinois', 18: 'Indiana', 19: 'Iowa', 20: 'Kansas', 21: 'Kentucky', 22: 'Louisiana', 23: 'Maine', 24: 'Maryland', 25: 'Massachusetts', 26: 'Michigan', 27: 'Minnesota', 28: 'Mississippi', 29: 'Missouri', 30: 'Montana', 31: 'Nebraska', 32: 'Nevada', 33: 'New Hampshire', 34: 'New Jersey', 35: 'New Mexico', 36: 'New York', 37: 'North Carolina', 38: 'North Dakota', 39: 'Ohio', 40: 'Oklahoma', 41: 'Oregon', 42: 'Pennsylvania', 44: 'Rhode Island', 45: 'South Carolina', 46: 'South Dakota', 47: 'Tennessee', 48: 'Texas', 49: 'Utah', 50: 'Vermont', 51: 'Virginia', 53: 'Washington', 54: 'West Virginia', 55: 'Wisconsin', 56: 'Wyoming', 72: 'Puerto Rico' };
    const got = async url => { const r = await fetch(url); if (!r.ok) throw Error('could not load ' + url); return r; };
    /* outlines of counties or states, kept in longitude and latitude, flattened around the selection's own middle when drawn */
    const loaded = {};
    function shapes(unit) {
      return loaded[unit] ||= (async () => {
        const u = new Uint8Array(await (await got(ctx.file(unit === 'state' ? 'us-states.lfcg' : 'us-counties.lfcg'))).arrayBuffer());
        const G = await Geo.open({ size: u.length, get: async (a, b) => u.subarray(a, b) }, { head: u.length });
        const view = await G.view(null, 8, { keep: true }), rows = Array.from(view.place);
        const got_ = await G.rows(rows, ['GEOID', 'NAME']), ids = rows.map((_, i) => String(got_.GEOID[i]).padStart(unit === 'state' ? 2 : 5, '0'));
        const names = rows.map((_, i) => String(got_.NAME[i]).replace(/ (County|Parish|Census Area|Borough|Municipio|city)$/, ''));
        const rings = rows.map(() => []);
        const made = Geo.paths(view, Int32Array.from(view.place, (_, i) => i), { x: 0, y: 0, sx: 1, sy: 1 }, () => { const list = []; return { list, moveTo(x, y) { list.push([x, -y]); list[list.length - 1].start = true; }, lineTo(x, y) { list.push([x, -y]); } }; });
        made.fills.forEach((f, i) => { if (f) rings[i] = f.list; });
        return { unit, rows, ids, names, rings };
      })();
    }
    let S = await shapes('county');
    const example = await (await got(ctx.file('county-people.json'))).json();

    const field = (label, input) => el('label', {}, label + ' ', input);
    const pickList = (list, value) => { const s = el('select', {}, ...list.map(([v, t]) => el('option', { value: v }, t))); if (value !== undefined) s.value = value; return s; };
    const text = (value, size, hint) => { const i = el('input', { type: 'text', size: String(size), placeholder: hint || '' }); i.value = value; return i; };
    const F = {
      unit: pickList([['county', 'counties'], ['state', 'states']]),
      shape: pickList([['wide', 'wide (computer, slides)'], ['tall', 'tall (phone)']]),
      from: pickList([['example', 'Example: county population'], ['own', 'My table (Your data)']], 'example'),
      states: el('select', { multiple: '', size: '6' }, ...Object.entries(STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([v, t]) => el('option', { value: v }, t))),
      counties: el('textarea', { rows: '2', cols: '34', placeholder: 'or list counties: 48209, Hays TX, Comal TX' }),
      start: el('select'), end: el('select'),
      title: text('Texas', 24), subtitle: text('People gained or lost since 2010, by county', 40), source: text('Source: US Census Bureau population estimates', 48),
      palette: pickList([['teal-brown', 'teal up, brown down'], ['blue-red', 'blue up, red down'], ['purple-green', 'green up, purple down']]),
      steps: text('-10,-3,3,10,20,30', 20, 'leave empty to pick by itself'),
      up: text('5', 3), down: text('2', 3), minSize: text('50000', 8, 'automatic'),
      also: text('', 30, 'also name: Travis TX, 48113'),
      crowded: pickList([['bend', 'bend the lines'], ['move', 'move the names'], ['break', 'break the lines'], ['hide', 'leave names out']]),
      secondsPerDate: text('0.6', 4)
    };
    [...F.states.options].find(o => o.value === '48').selected = true;
    const say = el('div', { role: 'status' });
    const own = () => (ctx.own ? ctx.own() : window.ownSeries);
    /* the chosen source as { dates, value(dateIndex, placeIndex) } */
    function source() {
      const { rows, ids, unit } = S;
      if (F.from.value === 'example') return { dates: example.years.map(String), values: k => Float64Array.from(ids, id => { const r = (unit === 'state' ? example.states : example.people)[id]; return r && r[k] !== null ? r[k] : NaN; }) };
      const d = own();
      if (!d || d.times.length < 2) throw Error('load a table with at least two dates under Your data and show it on the map');
      if (d.layer !== unit) throw Error('set "Places are" to match your table: it is a ' + d.layer + ' table');
      if (d.labels) throw Error('this template needs numbers, not categories');
      return { dates: d.times.map(String), kind: d.kind, values: k => Float64Array.from(rows, r => { const v = d.outs[k][r]; return v === null || v === undefined || v === '' ? NaN : +v; }) };
    }
    function dates() {
      let src; try { src = source(); } catch (e) { F.start.replaceChildren(); F.end.replaceChildren(); return; }
      const was = [F.start.value, F.end.value];
      for (const s of [F.start, F.end]) s.replaceChildren(...src.dates.map((d, i) => el('option', { value: String(i) }, d)));
      const def = F.from.value === 'example' ? [0, 9] : [0, src.dates.length - 1];
      F.start.value = was[0] && +was[0] < src.dates.length ? was[0] : String(def[0]); F.end.value = was[1] && +was[1] < src.dates.length ? was[1] : String(def[1]);
    }
    /* "48209", "Hays TX" or "Hays, Texas" -> place index; names that fit nothing are reported, never guessed */
    const AB = 'AL01AK02AZ04AR05CA06CO08CT09DE10DC11FL12GA13HI15ID16IL17IN18IA19KS20KY21LA22ME23MD24MA25MI26MN27MS28MO29MT30NE31NV32NH33NJ34NM35NY36NC37ND38OH39OK40OR41PA42RI44SC45SD46TN47TX48UT49VT50VA51WA53WV54WI55WY56PR72';
    function find(list, missed) {
      const { rows, ids, names, unit } = S, out = [];
      if (unit === 'state') {   // a code, a full name or the two letters
        for (const item of list.split(/[\n;,]/).map(x => x.trim()).filter(Boolean)) {
          const two = item.length === 2 && !/\d/.test(item) ? AB.indexOf(item.toUpperCase()) : -1, code = two >= 0 && two % 4 === 0 ? AB.substr(two + 2, 2) : /^\d{1,2}$/.test(item) ? item.padStart(2, '0') : null;
          const i = code ? ids.indexOf(code) : names.findIndex(n => n.toLowerCase() === item.toLowerCase()); if (i < 0) missed.push(item); else out.push(i);
        }
        return [...new Set(out)];
      }
      const parts = [];   // "Hays, TX" stays one item: a bare state joins the name before it
      for (const x of list.split(/[\n;,]/).map(x => x.trim()).filter(Boolean)) { if (parts.length && (/^[A-Z]{2}$/.test(x) || Object.values(STATES).includes(x))) parts[parts.length - 1] += ' ' + x; else parts.push(x); }
      for (const item of parts) {
        if (/^\d{4,5}$/.test(item)) { const i = ids.indexOf(item.padStart(5, '0')); if (i < 0) missed.push(item); else out.push(i); continue; }
        const m = item.match(/^(.*?)[,\s]+([A-Za-z]{2}|[A-Z][a-z]+(?: [A-Z][a-z]+)*)$/); let st = null, name = item;
        if (m) { const two = AB.indexOf(m[2].toUpperCase()); if (m[2].length === 2 && two % 4 === 0) st = AB.substr(two + 2, 2); else st = Object.keys(STATES).find(k => STATES[k].toLowerCase() === m[2].toLowerCase()) || null; if (st) name = m[1]; }
        const hits = rows.map((_, i) => i).filter(i => names[i].toLowerCase() === name.replace(/ county$/i, '').toLowerCase() && (!st || ids[i].startsWith(st)));
        if (hits.length !== 1) missed.push(item + (hits.length ? ' (add the state)' : '')); else out.push(hits[0]);
      }
      return [...new Set(out)];
    }
    let movie = null;
    function build() {
      const { rows, ids, names, rings, unit } = S, src = source(), a = +F.start.value, b = +F.end.value, missed = [];
      if (!(b > a)) throw Error('the last date must come after the first');
      if (F.from.value === 'example' && a <= 9 && b >= 10) throw Error('the example figures changed method in 2020: stay within 2010 to 2019, or 2020 to 2025');
      let select = find(F.counties.value, missed);
      if (!F.counties.value.trim()) { const st = [...F.states.selectedOptions].map(o => o.value); select = rows.map((_, i) => i).filter(i => !st.length || st.includes(ids[i].slice(0, 2))); }
      if (!select.length) throw Error('no places are selected');
      const also = find(F.also.value, missed);
      /* a flat drawing centered on the selection, so any state or county group comes out upright and large */
      let x0 = 1e9, x1 = -1e9, y0 = 90, y1 = -90;
      const lon = x => (x > 0 ? x - 360 : x);
      select.forEach(i => rings[i].forEach(p => { const x = lon(p[0]), y = p[1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }));
      let usa = null; if (x1 - x0 > 40) { MapMovie.usa(960, 600); usa = MapMovie.usa.point; }   /* the whole country keeps the inset map */
      const k = Math.cos((y0 + y1) / 2 * Math.PI / 180);
      const paths = new Array(rows.length).fill(null), boxes = new Array(rows.length).fill(null);
      select.forEach(i => {
        const p = new Path2D(), box = [1e9, 1e9, -1e9, -1e9];
        rings[i].forEach(q => { const xy = usa ? usa(q[0], -q[1]) : [lon(q[0]) * k * 100, -q[1] * 100]; if (q.start) p.moveTo(xy[0], xy[1]); else p.lineTo(xy[0], xy[1]); box[0] = Math.min(box[0], xy[0]); box[1] = Math.min(box[1], xy[1]); box[2] = Math.max(box[2], xy[0]); box[3] = Math.max(box[3], xy[1]); });
        if (rings[i].length) { paths[i] = p; boxes[i] = box; }
      });
      const context = [];
      if (F.counties.value.trim() && !usa) { const st = new Set(select.map(i => ids[i].slice(0, 2))), chosen = new Set(select); rows.forEach((_, i) => { if (chosen.has(i) || !rings[i].length || (unit === 'county' && !st.has(ids[i].slice(0, 2)))) return; const p = new Path2D(); rings[i].forEach(q => { const x = lon(q[0]) * k * 100, y = -q[1] * 100; if (q.start) p.moveTo(x, y); else p.lineTo(x, y); }); context.push(p); }); }
      const values = [], labels = [];
      for (let t = a; t <= b; t++) { values.push(src.values(t)); labels.push(src.dates[t]); }
      const percent = !src.kind || src.kind === 'count' || src.kind === 'median';
      const nums = F.steps.value.split(',').map(x => parseFloat(x)).filter(isFinite);
      /* with more than one state on screen, every name says which state it is in */
      const many = unit === 'county' && new Set(select.map(i => ids[i].slice(0, 2))).size > 1, shownNames = many ? names.map((n, i) => { const k = AB.indexOf(ids[i].slice(0, 2)); let at = 2; while (at < AB.length && AB.substr(at, 2) !== ids[i].slice(0, 2)) at += 4; return at < AB.length ? n + ', ' + AB.substr(at - 2, 2) : n; }) : names;
      movie = ChangeFilm.create({ paths, boxes, names: shownNames, ids, select, context, labels, values, settings: {
        unit: unit === 'state' ? ['states', 'state'] : ['counties', 'county'],
        shape: F.shape.value, title: F.title.value, subtitle: F.subtitle.value, source: F.source.value, mode: percent ? 'percent' : 'value', steps: percent && nums.length ? nums : null, palette: F.palette.value,
        up: +F.up.value || 0, down: +F.down.value || 0, minSize: F.minSize.value.trim() === '' ? (F.counties.value.trim() || unit === 'state' ? 0 : null) : +F.minSize.value.replace(/[, ]/g, ''), also, people: F.from.value === 'example', crowded: F.crowded.value, secondsPerDate: +F.secondsPerDate.value || 0.6 } });
      say.textContent = (missed.length ? 'Not found: ' + missed.join('; ') + '. ' : '') + (movie.hidden ? movie.hidden + ' names left out for room. ' : '');
      return movie;
    }
    const api = {
      say, fields: F, canvas: null, onchange: null,
      build() { try { const m = build(); api.canvas = m.canvas; if (api.onchange) api.onchange(); return m; } catch (e) { movie = null; api.canvas = null; say.textContent = e.message.replace(/^./, c => c.toUpperCase()) + '.'; if (api.onchange) api.onchange(); return null; } },
      settings: () => { const o = { template: 'movers', version: 1 }; for (const [k, i] of Object.entries(F)) o[k] = k === 'states' ? [...i.selectedOptions].map(x => x.value) : i.value; return o; },
      async load(o) { if (!o || o.template !== 'movers') throw Error('that file is not a saved setting of this template'); o = Object.assign({}, start, o); F.unit.value = o.unit; await setUnit(); F.from.value = o.from; dates(); for (const [k, i] of Object.entries(F)) { if (o[k] === undefined) continue; if (k === 'states') [...i.options].forEach(x => x.selected = o[k].includes(x.value)); else i.value = o[k]; } return api.build(); },
      plan: p => movie.plan(p), draw: (a, b, f) => movie.draw(a, b, f), gif: (p, s) => movie.gif(p, s), video: (p, kind, s) => movie.video(p, kind, s), formats: () => movie.formats(), film: () => movie,
      close() { movie = null; api.form.remove(); }
    };
    const picker = PlacePicker.create({ onUse: list => { F.counties.value = list.map(i => S.ids[i]).join(', '); F.counties.dispatchEvent(new Event('change')); } });
    function openPicker() {
      const { rows, ids, rings, unit } = S, st = unit === 'county' ? [...F.states.selectedOptions].map(o => o.value) : [];
      picker.open({ ids, rings, show: rows.map((_, i) => i).filter(i => !st.length || st.includes(ids[i].slice(0, 2))), chosen: find(F.counties.value, []), zoom: st.length > 0 });
    }
    const pickButton = el('button', { type: 'button', onclick: openPicker }, 'Pick places by tapping');
    const save = el('button', { type: 'button', onclick: () => { const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(api.settings(), null, 1)], { type: 'application/json' })), download: 'film-settings.json' }); a.click(); } }, 'Save these settings');
    const open = el('input', { type: 'file', accept: '.json,application/json', onchange: async () => { try { await api.load(JSON.parse(await open.files[0].text())); } catch (e) { say.textContent = e.message; } open.value = ''; } });
    api.form = el('div', {},
      el('div', {}, field('Shape', F.shape), field('Places are', F.unit), field('Figures', F.from), field('From', F.start), field('To', F.end)),
      el('div', {}, field('States', F.states), field('Or only these places', F.counties), pickButton), picker.el,
      el('div', {}, field('Title', F.title), field('Line under it', F.subtitle), field('Source line', F.source)),
      el('div', {}, field('Colors', F.palette), field('Color steps (%)', F.steps)),
      el('div', {}, field('Name risers', F.up), field('fallers', F.down), field('only places of at least', F.minSize), field('Also name', F.also)),
      el('div', {}, field('When names are crowded', F.crowded), field('Seconds per date', F.secondsPerDate)),
      el('div', {}, save, field('Open saved settings', open)), say);
    async function setUnit() {
      S = await shapes(F.unit.value); picker.close();
      F.counties.placeholder = S.unit === 'state' ? 'or list states: TX, Ohio, 06' : 'or list counties: 48209, Hays TX, Comal TX';
    }
    for (const [k, i] of Object.entries(F)) i.addEventListener('change', async () => {
      if (k === 'unit') { await setUnit(); F.counties.value = ''; F.also.value = ''; [...F.states.options].forEach(o => o.selected = S.unit === 'county' && o.value === '48'); F.title.value = S.unit === 'state' ? 'United States' : 'Texas'; F.subtitle.value = 'People gained or lost since 2010, by ' + S.unit; F.minSize.value = ''; F.steps.value = ''; dates(); }
      if (k === 'from') dates();
      /* a new area or table must not keep the old film's title or smallest size */
      if (k === 'states') picker.close();
      if (k === 'states' || k === 'counties') { const st = [...F.states.selectedOptions]; F.title.value = !F.counties.value.trim() && st.length === 1 ? st[0].textContent : !F.counties.value.trim() && !st.length ? 'United States' : 'Selected ' + (S.unit === 'state' ? 'states' : 'counties'); F.minSize.value = ''; }
      if (k === 'from') { const d = own(); F.title.value = F.from.value === 'own' && d ? d.name : 'Texas'; F.subtitle.value = F.from.value === 'own' ? 'Change since the first date, by ' + S.unit : 'People gained or lost since 2010, by ' + S.unit; F.source.value = F.from.value === 'own' ? 'Figures: your own table' : 'Source: US Census Bureau population estimates'; F.minSize.value = ''; F.steps.value = ''; }
      if (k === 'start' && F.from.value === 'example') F.subtitle.value = 'People gained or lost since ' + F.start.selectedOptions[0].textContent + ', by ' + S.unit;
      api.build();
    });
    dates(); const start = api.settings(); api.build();   // a saved file is laid over the starting settings
    return api;
  } });
