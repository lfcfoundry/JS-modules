/* A glow where people crowd together. */
/* Copyright (c) 2026 LFC Foundry, MIT. */
(function () {
'use strict';
const H = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp isampler2D;';
const PLACE = 'uniform vec4 M;uniform vec2 A;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}';
const JOB = `mapPlugs.glow = async d => { const W = d.w, H = d.h, R = Math.max(1, Math.round(d.spread / 4)); let a = Float32Array.from(d.cells), b = new Float32Array(W * H);
  const pass = (s, t, n, lines, step, line) => { for (let j = 0; j < lines; j++) { const o = j * line; let sum = 0; for (let i = 0; i < R && i < n; i++) sum += s[o + i * step]; for (let i = 0; i < n; i++) { if (i + R < n) sum += s[o + (i + R) * step]; if (i - R - 1 >= 0) sum -= s[o + (i - R - 1) * step]; t[o + i * step] = sum / (2 * R + 1); } } };
  for (let k = 0; k < 3; k++) { pass(a, b, W, H, 1, W); pass(b, a, H, W, W, 1); }
  for (let j = 0; j < H; j++) { const km2 = (d.step * 111.32) ** 2 * Math.max(.2, Math.cos((d.north - d.step * (j + .5)) * Math.PI / 180)); for (let i = 0; i < W; i++) a[j * W + i] /= km2; }
  // the hottest color is the crowding only one spot in a hundred on screen passes, set by the main country
  let top = d.top; if (!top) { const some = []; for (let i = 0; i < W * H; i += 7) if (a[i] > .5) some.push(a[i]); some.sort((p, q) => p - q); top = some[some.length * .99 | 0] || 1; }
  const px = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) px[i] = Math.min(255, 255 * Math.pow(a[i] / top, .45)); return { out: { px, top }, move: [px.buffer] }; };`;
const HEAT = [H + PLACE + 'layout(location=0)in vec2 p;layout(location=1)in vec2 t;out vec2 u;void main(){u=t;gl_Position=vec4(at(p),0.,1.);}', H + 'in vec2 u;uniform sampler2D D,R;uniform float al;out vec4 o;void main(){float v=texture(D,(u+.5)/vec2(textureSize(D,0))).r;if(v<.03)discard;vec3 c=texture(R,vec2(v,.5)).rgb;float a=al*smoothstep(.03,.45,v);o=vec4(c*a,a);}'];
const HEATS = { Fire: ['#3b0f70', '#8c2981', '#de4968', '#fe9f6d', '#fcfdbf'], Ocean: ['#08306b', '#2171b5', '#41b6c4', '#a1dab4', '#ffffcc'], Sun: ['#ffeda0', '#feb24c', '#fc4e2a', '#e31a1c', '#800026'] };
gatlasModule({ api: 1, kind: 'layer', id: 'heat', version: '1.0.2', name: 'Heat glow',
  needs: ['common', 'geo-grid'], jobs: JOB, data: { people: 'us-people-grid.lfcp' }, credit: 'People: U.S. Census Bureau, 2020',
  start: { look: 'Fire', spread: 14, strength: .85 },
  options: () => [['look', 'Colors', Object.keys(HEATS).map(x => [x, x])], ['spread', 'Spread', [[8, 'Tight'], [14, 'Medium'], [28, 'Wide']]], ['strength', 'Strength', [[.6, 'Light'], [.85, 'Medium'], [1, 'Solid']]]],
  async open(ctx) {
    const { rgb, KEPT } = gatlasShared, { m, gl, T, F, eachPart, kept, partOf, county, figure, bmp, vao, over, spots, lonlat, micro, holds, grown, sides, fail, draped, step2, perDegree, short, el, strip, keyBox } = gatlasShared.tools(ctx);
    T.prog('heat', HEAT); T.prog('kept', KEPT); const s = ctx.options || {}, E = await Geo.openGrid(ctx.data.people), S = await spots();
    const st = { look: 'Fire', spread: 14, strength: .85, ...s }; let ramp = null, top = 1000;
    // the blur and the scaling are worked in the module's helper, off the page
    const picture = async (v, P) => { const out = await ctx.run({ plug: 'glow', cells: v.cells, w: v.width, h: v.height, step: v.step, north: v.north, spread: st.spread, top: P === T.parts[0] ? 0 : top }, () => 1, () => false); if (!out) return null; if (P === T.parts[0]) top = out.top; return bmp(out.px, v.width, v.height, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR); };
    const D = draped(E, S, { picture, fine: v => step2(perDegree(v) / 5, 8, 256) });
    const redo = reread => { if (ramp) gl.deleteTexture(ramp); ramp = bmp(new Uint8Array(HEATS[st.look].flatMap(h => rgb(h).map(x => x * 255))), 5, 1, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, gl.LINEAR); if (reread) D.again(); };
    redo();
    // while the map moves the glow is kept as a picture at half the dots, which a soft glow doesn't show
    const still = kept({ res: .5 }), paint = view => { over(); eachPart((P, v) => { const t = D.get(P); if (!t) return; T.aim(v); const u = T.use('heat'); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, ramp); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(u.D, 0); gl.uniform1i(u.R, 1); gl.uniform1f(u.al, st.strength); gl.bindVertexArray(t.a.v); gl.drawElements(gl.TRIANGLES, t.n, gl.UNSIGNED_INT, 0); }, view); gl.bindVertexArray(null); };
    const L = { instead: true, smooth: true, st, redo, draw() { D.follow(T.view, still.moved()); const more = still.draw([D.stamp, st.look, st.strength].join(), paint); return more || D.busy; }, close() { still.free(); D.close(); gl.deleteTexture(ramp); } };
    const key = () => { const o = keyBox(); o.line(el('span', 'Fewer people nearby'), strip(HEATS[st.look]), el('span', 'Most crowded on screen')); return o; };
    m.add(L); ctx.key(key());
    return { set(q) { Object.assign(st, q); redo('spread' in q); ctx.key(key()); T.repaint(); }, restyle() {}, close() { m.remove(L); ctx.key(null); } };
  } });
})();
