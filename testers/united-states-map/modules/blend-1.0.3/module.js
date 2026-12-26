/* Two figures in one place: smooth blend, woven stripes, dots on color, or nine squares. */
/* Copyright (c) 2026 LFC Foundry, MIT. */
(function () {
'use strict';
const H = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp isampler2D;';
const PLACE = 'uniform vec4 M;uniform vec2 A;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}';
// two figures in one place: each county carries its standing (0 to 1) on both, and the picture is made of the two
const TWO = [H + PLACE + 'layout(location=0)in vec2 p;layout(location=2)in float who;uniform sampler2D V;uniform float k;out vec2 w;flat out vec4 s;void main(){int i=int(who);s=texelFetch(V,ivec2(i&1023,i>>10),0);w=p*k;gl_Position=vec4(at(p),0.,1.);}',
  H + 'in vec2 w;flat in vec4 s;uniform float style,line;uniform vec3 c00,c10,c01,c11,nine[9];out vec4 o;void main(){if(line>0.){o=vec4(1.,1.,1.,1.)*line;return;}float a=s.r,b=s.g;if(s.a<.5){o=vec4(.8,.8,.8,1.);return;}vec3 c;' +
    'if(style>2.5){c=nine[int(min(b*3.,2.))*3+int(min(a*3.,2.))];}else if(style<.5){c=mix(mix(c00,c10,a),mix(c01,c11,a),b);}' +
    // woven: two sets of stripes side by side, each as wide as its figure
    'else if(style<1.5){float t=fract((w.x+w.y)/11.);float da=abs(t-.25)*2.,db=abs(t-.75)*2.;float e=.12;float A=1.-smoothstep(a*.94+.03-e,a*.94+.03+e,da*2.);float B=1.-smoothstep(b*.94+.03-e,b*.94+.03+e,db*2.);c=vec3(.97,.96,.93);c=mix(c,c10,A);c=mix(c,c01,B);}' +
    // dots on color: the ground shows the first figure, the size of the dots the second
    'else{c=mix(vec3(.98,.96,.90),c10,a);vec2 g=fract(mat2(.707,-.707,.707,.707)*w/10.)-.5;float r=.08+.44*b;c=mix(c,c11,1.-smoothstep(r-.07,r+.07,length(g)));}o=vec4(c,1.);}'];
// ground, first figure alone, second alone, both
const TWOS = { 'Orange and blue': ['#f3efe6', '#e8871e', '#2f7fc1', '#3b2150'], 'Pink and teal': ['#eeeeee', '#cc4c6c', '#2a9d8f', '#2f2a4f'], 'Green and purple': ['#f1f1ec', '#3a9a46', '#8e4fb0', '#1f2b3d'] };
// three steps each: rows low to high (up), columns low to high (right)
const NINE = ['#ebebe8', '#a6d3d8', '#4ba5ba', '#f5d0a0', '#b3aa9b', '#4c7d92', '#ee9a37', '#a3684f', '#2c4356'];
gatlasModule({ api: 1, kind: 'layer', id: 'blend', version: '1.0.3', name: 'Blended',
  needs: ['common'], get jobs() { return gatlasShared.ringsJob; },
  start: { a: 'people', b: 'hispanic', how: 'smooth', look: 'Orange and blue' },
  options: (figures, now) => [['a', 'First', figures], ['b', 'Second', figures], ['how', 'Show as', [['smooth', 'Smooth blend'], ['woven', 'Woven stripes'], ['dots', 'Dots on color'], ['squares', 'Nine squares']]], ...(now.how === 'squares' ? [] : [['look', 'Colors', Object.keys(TWOS).map(x => [x, x])]])],
  // the nine squares start on rent and income
  choose: (key, value) => key === 'how' && value === 'squares' ? { how: value, a: 'rent', b: 'income' } : { [key]: value },
  async open(ctx) {
    const { rgb, KEPT } = gatlasShared, { m, gl, T, F, eachPart, kept, partOf, county, figure, bmp, vao, over, spots, lonlat, micro, holds, grown, sides, fail, draped, step2, perDegree, short, el, strip, keyBox } = gatlasShared.tools(ctx);
    T.prog('two', TWO); T.prog('kept', KEPT); let ver = 0; let shapes = null; const counties2 = () => shapes ||= ctx.run({ plug: 'rings', file: { name: 'us-counties', ...m.files['us-counties'] }, ppd: 30 }, () => 2, () => false);
    // where each place stands among all places, 0 lowest and 1 highest
    // places with the same number share one standing, the middle of their group. Standings never change, so each figure is ranked once a level
    const stood = new Map(), standing = async (k, by, level) => { const of = level + ' ' + k, had = stood.get(of); if (had) return had; const v = []; for (const [id, { d, i }] of by) { const x = F[k].value(level, d.cols, i, d.ids[i]); if (x === x && x != null) v.push([x, id]); } v.sort((a, b) => a[0] - b[0]); const out = new Map(), most = Math.max(1, v.length - 1); for (let a = 0; a < v.length;) { let z = a; while (z + 1 < v.length && v[z + 1][0] === v[a][0]) z++; const at = (a + z) / 2 / most; for (; a <= z; a++) out.set(v[a][1], at); } stood.set(of, out); return out; };
    // a mesh of places with a picture of their two standings: all counties, and close up the tracts on screen
    const mesh = R => ({ ids: R.ids, rows: Math.ceil(R.ids.length / 1024), tex: null, draws: R.sets.map(t => ({ P: partOf(t.on), roof: vao([[t.roof, [[0, 2, 12, 0], [2, 1, 12, 8]]]], t.rix), n: t.rix.length, edge: vao([[t.edge, [[0, 2, 8, 0]]]]), e: t.edge.length / 2 })).filter(t => t.P) });
    const free = M => { if (!M) return; M.draws.forEach(t => { t.roof.free(); t.edge.free(); }); gl.deleteTexture(M.tex); };
    const st = { a: 'people', b: 'hispanic', how: 'smooth', look: 'Orange and blue' }, nine = new Float32Array(NINE.flatMap(rgb)); let near = null, asking = false, dead = false, tracts = null;
    const paint = (M, A, B) => { const px = new Uint8Array(1024 * M.rows * 4); M.ids.forEach((id, i) => { const a = A.get(String(id)), b = B.get(String(id)); if (a !== undefined && b !== undefined) px.set([a * 255, b * 255, 0, 255], i * 4); }); if (M.tex) gl.deleteTexture(M.tex); M.tex = bmp(px, 1024, M.rows, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST); };
    // every tract's figures, read the first time someone comes close
    const tractFacts = () => tracts ||= m.load('tract').catch(e => { tracts = null; throw e; }).then(all => { const by = new Map(); for (const d of all) for (let i = 0; i < d.N; i++) by.set(String(d.ids[i]), { d, i }); return by; });
    const ranks = async (M, level) => { const by = level === 'tract' ? await tractFacts() : await county(); for (;;) { const { a, b } = st, A = await standing(a, by, level), C = await standing(b, by, level); if (a !== st.a || b !== st.b) continue; /* the reader chose another figure meanwhile */ paint(M, A, C); return; } };
    const all = mesh(await counties2()), S = await spots();
    const set = async q => { Object.assign(st, q); await ranks(all, 'county'); if (near) await ranks(near, 'tract'); ver++; ctx.key(key()); T.repaint(); };
    const closeUp = v => { const b = lonlat(S, v); return b && b[2] - b[0] < 7 ? b : null; };
    const follow = box => { if (!box || asking || near && holds(near.box, box)) return; const big = grown(box); asking = true;
      ctx.run({ plug: 'rings', file: { name: 'us-tracts', ...m.files['us-tracts'] }, ppd: 300, area: micro(big) }, () => 2, () => dead).then(async R => { const M = mesh(R); M.box = big; await ranks(M, 'tract'); if (dead) return free(M); free(near); near = M; asking = false; ver++; T.repaint(); }).catch(e => { asking = false; fail(e); }); };
    // what the colors and patterns mean, in words
    const key = () => { const o = keyBox(), v = st, C = TWOS[v.look], line = o.line;
      if (v.how === 'smooth') { const cv = el('canvas'); cv.width = cv.height = 48; const x = cv.getContext('2d'), hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), c = C.map(hex); for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) { const a = i / 47, b = 1 - j / 47; x.fillStyle = 'rgb(' + [0, 1, 2].map(n => (c[0][n] * (1 - a) + c[1][n] * a) * (1 - b) + (c[2][n] * (1 - a) + c[3][n] * a) * b) + ')'; x.fillRect(i, j, 1, 1); }
        const w = el('span'); w.append(el('div', '\u2191 Up: ' + short(v.b)), el('div', '\u2192 Right: ' + short(v.a)), el('div', 'Darker = more')); line(cv, w); }
      else if (v.how === 'squares') { const g = el('span', '', 'display:grid;grid-template-columns:repeat(3,16px);gap:1px'); for (let y = 2; y >= 0; y--) for (let x = 0; x < 3; x++) g.append(el('i', '', 'background:' + NINE[y * 3 + x])); const w = el('span'); w.append(el('div', '\u2191 Up: ' + short(v.b)), el('div', '\u2192 Right: ' + short(v.a)), el('div', 'Each in low, middle, high thirds')); line(g, w); }
      else if (v.how === 'woven') { line(el('i', '', 'background:' + C[1]), el('span', 'Wider stripe = more ' + short(v.a))); line(el('i', '', 'background:' + C[2]), el('span', 'Wider stripe = more ' + short(v.b))); }
      else { line(el('span', 'Darker ground = more ' + short(v.a)), strip(['#faf5e6', '#f4cb99', C[1]])); line(...[4, 8, 12].map(n => el('i', '', 'width:' + n + 'px;height:' + n + 'px;border-radius:50%;background:' + C[3])), el('span', 'Bigger dot = more ' + short(v.b))); }
      return o; };
    // while the map moves the colored places are kept as a picture, and finer tracts wait for the map to stop
    const still = kept({ grow: 1.5, res: .8, zoom: [.55, 1.8], clip: false }); let box = null;
    const picture = (view, grow, res = 1) => { gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST); eachPart((P, v) => { const M = P === T.parts[0] && box && near && holds(near.box, box) ? near : all; T.aim(v); const u = T.use('two'), C = TWOS[st.look] || TWOS['Orange and blue'], dpr = T.size[2]; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, M.tex); gl.uniform1i(u.V, 0); gl.uniform1f(u.k, v.k * T.size[0] * grow / (2 * v.w * v.k) / dpr); gl.uniform1f(u.style, { smooth: 0, woven: 1, dots: 2, squares: 3 }[st.how]); gl.uniform3fv(u.nine || u['nine[0]'], nine); [u.c00, u.c10, u.c01, u.c11].forEach((l, n) => gl.uniform3fv(l, rgb(C[n])));
          for (const t of M.draws) if (t.P === P) { gl.uniform1f(u.line, 0); gl.bindVertexArray(t.roof.v); gl.drawElements(gl.TRIANGLES, t.n, gl.UNSIGNED_INT, 0); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(u.line, .55); gl.bindVertexArray(t.edge.v); gl.drawArrays(gl.LINES, 0, t.e); gl.disable(gl.BLEND); } }, view); gl.enable(gl.BLEND); gl.bindVertexArray(null); };
    const L = { instead: true, smooth: true, st, set, draw() { box = closeUp(T.view); if (!still.moved()) follow(box); const more = still.draw([ver, box && near && holds(near.box, box) ? 1 : 0].join(), picture); return more || asking; },
      close() { dead = true; still.free(); free(all); free(near); } };
    await set(ctx.options || {}); m.add(L);
    return { set, restyle() {}, close() { m.remove(L); ctx.key(null); } };
  } });
})();
