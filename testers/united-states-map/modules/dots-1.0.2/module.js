/* One dot for so many people, in one color or by group. */
/* Copyright (c) 2026 LFC Foundry, MIT. */
(function () {
'use strict';
const H = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp isampler2D;';
const PLACE = 'uniform vec4 M;uniform vec2 A;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}';
const DOTS = [H + PLACE + 'layout(location=0)in vec2 p;layout(location=1)in float g;uniform float size;uniform vec3 pal[6];uniform float mono;out vec3 c;void main(){gl_Position=vec4(at(p),0.,1.);gl_PointSize=size;c=pal[mono>.5?0:int(g)];}',
  H + 'in vec3 c;uniform float al,round_;out vec4 o;void main(){vec2 d=gl_PointCoord*2.-1.;if(round_>.5&&dot(d,d)>1.)discard;o=vec4(c*al,al);}'];
const DOTC = ['#3f7fd0', '#2fa35a', '#d93a4a', '#f08c1e', '#8a5a3c', '#777777']; // White, Black, Asian, Hispanic, other or two or more, not reported
const DOTN = ['White', 'Black', 'Asian', 'Hispanic', 'Other or two or more', 'Not reported'];
gatlasModule({ api: 1, kind: 'layer', id: 'dots', version: '1.0.2', name: 'Dots',
  needs: ['common', 'geo-grid'], data: { dots: 'us-people-dots.lfcp' }, credit: 'People: U.S. Census Bureau, 2020',
  start: { per: 'auto', size: 1.2, color: 'one' },
  options: () => [['per', '1 dot =', [['auto', 'Set by zoom'], [1000, '1,000 people'], [250, '250 people'], [50, '50 people']]], ['size', 'Size', [[.8, 'Small'], [1.2, 'Medium'], [2, 'Large']]], ['color', 'Colors', [['one', 'One color'], ['group', 'By group']]]],
  async open(ctx) {
    const { rgb, KEPT } = gatlasShared, { m, gl, T, F, eachPart, kept, partOf, county, figure, bmp, vao, over, spots, lonlat, micro, holds, grown, sides, fail, draped, step2, perDegree, short, el, strip, keyBox } = gatlasShared.tools(ctx);
    T.prog('dots', DOTS); T.prog('kept', KEPT); const s = ctx.options || {}, F_ = await Geo.openDots(ctx.data.dots), S = await spots();
    const st = { per: 'auto', size: 1.2, color: 'one', ...s }, cache = new Map(); let shown = [], beside = [], have = null, asking = false, dead = false, turn = 0, each = 1000;
    // one tile of dots, placed on the map once and kept on the graphics card
    const ready = async (key, t) => { let q = cache.get(key); if (q) return q; const ll = []; for (let i = 0; i < t.xy.length; i += 2) ll.push([t.xy[i] / 1e6, t.xy[i + 1] / 1e6]); const r = await T.place0(ll), by = new Map();
      for (let i = 0; i < ll.length; i++) { const P = partOf(r.on[i]); if (!P) continue; let a = by.get(P); if (!a) by.set(P, a = []); a.push(r.points[i * 2], r.points[i * 2 + 1], t.group[i]); }
      if (dead) return []; q = [...by].map(([P, a]) => ({ P, n: a.length / 3, a: vao([[new Float32Array(a), [[0, 2, 12, 0], [1, 1, 12, 8]]]]) })); cache.set(key, q); return q; };
    const read = async (box, step) => { const v = await F_.view(micro(box), step, { parts: true }), out = []; for (const t of v.parts) out.push(await ready(step + ' ' + t.id, t)); return out.flat(); };
    const stepFor = v => st.per === 'auto' ? (perDegree(v) > 500 ? 50 : perDegree(v) > 90 ? 250 : 1000) : st.per;
    const sideStep = () => st.per === 'auto' ? 1000 : st.per;
    const sideRead = () => { const mine = turn; Promise.all(sides().map(P => read(P.is, sideStep()).then(q => q.filter(t => t.P === P)))).then(q => { if (mine === turn && !dead) { beside = q.flat(); T.repaint(); } }).catch(fail); };
    let fetched = 0; const follow = (v, moving) => { const box = lonlat(S, v); if (!box || asking) return; const inside = have && holds(have.box, box), step = moving && have ? have.step : stepFor(v); if (inside && have.step === step) return; /* finer dots wait for the map to stop; past the edge they are fetched at most twice a second */ if (moving && have && performance.now() - fetched < 500) return; fetched = performance.now(); const big = grown(box), mine = turn; asking = true;
      read(big, step).then(q => { if (mine !== turn || dead) return; asking = false; shown = q.filter(t => t.P === T.parts[0]); have = { step, box: big }; each = step; T.repaint(); }).catch(e => { asking = false; fail(e); }); };
    sideRead(); const pal = new Float32Array(DOTC.flatMap(rgb)), still = kept({ grow: 1.6, res: .55, zoom: [.55, 1.8] }); let drawn = 0;
    const paint = (view, grow, res = 1) => { over(); eachPart((P, v) => { T.aim(v); const u = T.use('dots'), dpr = T.size[2], near = Math.min(2.6, Math.max(.8, Math.sqrt(v.k / m.unitKm * 4))); const want = st.size * dpr * near * res, px = Math.max(1, want); gl.uniform1f(u.size, px); gl.uniform1f(u.al, .7 * (want / px) ** 2); /* in the smaller picture a dot can't be under one cell, so it is fainter instead */ gl.uniform1f(u.round_, st.size * near > 2 ? 1 : 0); gl.uniform1f(u.mono, st.color === 'one' ? 1 : 0); gl.uniform3fv(u.pal || u['pal[0]'], pal); for (const t of P === T.parts[0] ? shown : beside) if (t.P === P) { gl.bindVertexArray(t.a.v); gl.drawArrays(gl.POINTS, 0, t.n); } }, view); gl.bindVertexArray(null); };
    const L = { instead: true, smooth: true, st, get each() { return each; }, again() { turn++; have = null; asking = false; sideRead(); }, draw() { follow(T.view, still.moved()); const more = still.draw([turn, have && have.step + ' ' + have.box, beside.length, st.size, st.color].join(), paint); return more || asking; }, close() { dead = true; still.free(); cache.forEach(q => q.forEach(t => t.a.free())); cache.clear(); } };
    // the key: how many people a dot is (it changes with the zoom), and the colors by group
    let timer = 0;
    // the note matches the data: the file that keeps each dot in its own census block has 332,674 dots of 1,000 people
    const note = F_.dots[0] === 332674 ? 'Placed at random inside their census block. People in prisons, juvenile centers and military quarters are left out (2,398,753). 2020 Census.' : 'Dots are placed by chance near where people live. 2020 Census.';
    const key = () => { clearTimeout(timer); const o = keyBox(), many = el('b'), tell = () => { many.textContent = '1 dot = ' + (each || 1000).toLocaleString('en-US') + ' people'; if (many.isConnected) timer = setTimeout(tell, 500); }; o.append(many); o.append(el('small', note));
      if (st.color === 'group') DOTN.forEach((n, i) => { const e = el('small'), d = el('i', '', 'display:inline-block;width:8px;height:8px;border-radius:4px;margin-right:3px;background:' + DOTC[i]); e.append(d, n); o.append(e); }); setTimeout(tell); tell(); return o; };
    m.add(L); ctx.key(key());
    return { set(q) { Object.assign(st, q); if ('per' in q) L.again(); ctx.key(key()); T.repaint(); }, restyle() {}, close() { clearTimeout(timer); m.remove(L); ctx.key(null); } };
  } });
})();
