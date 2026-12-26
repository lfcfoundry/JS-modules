/* A TV election wall: near-black navy, electric blues, and the state you tap lights up while the others go dark.
   Studied from pictures of CNN's Magic Wall in its app; our own drawing, none of their marks. Copyright (c) 2026 LFC Foundry, MIT. */
(function () {
'use strict';
const H = '#version 300 es\nprecision highp float;precision highp int;', PLACE = 'uniform vec4 M;uniform vec2 A;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}';
const DIM = [H + PLACE + 'layout(location=0)in vec2 p;void main(){gl_Position=vec4(at(p),0.,1.);}', H + 'uniform vec4 col;out vec4 o;void main(){o=vec4(col.rgb*col.a,col.a);}'];
// every piece of the outline is a small box around it; the light falls off with the distance to the piece
const GLOW = [H + PLACE + 'uniform vec2 S;uniform float R;layout(location=0)in vec2 p;layout(location=1)in vec2 q;out vec2 c;flat out vec2 a;flat out vec2 b;void main(){a=at(p)*S;b=at(q)*S;vec2 d=b-a;float l=length(d);d=l>1e-4?d/l:vec2(1.,0.);vec2 n=vec2(-d.y,d.x);float s=float(gl_VertexID&1)*2.-1.,e=float(gl_VertexID>>1);c=(e<.5?a-d*R:b+d*R)+n*s*R;gl_Position=vec4(c/S,0.,1.);}',
  H + 'in vec2 c;flat in vec2 a;flat in vec2 b;uniform float R,W,on;uniform vec3 glow;out vec4 o;void main(){vec2 d=b-a;float t=clamp(dot(c-a,d)/max(dot(d,d),1e-6),0.,1.),l=length(c-a-d*t),f=max(0.,1.-l/R);o=vec4(max(glow*f*f,vec3(clamp(W-l+.5,0.,1.)))*on,1.);}'];
const DARK = [.03, .045, .125], GONE = .62, MS = 220;
let last = null;
gatlasModule({ api: 1, kind: 'look', id: 'spotlight', version: '1.0.0', name: 'Spotlight',
  needs: ['common'], get jobs() { return gatlasShared.ringsJob; },
  style: { background: '#0b0f26', land: '#18214a', noData: '#39415f', palette: ['#1a2556', '#173a7c', '#0f55a6', '#1273cf', '#2f95ef', '#6db6f5', '#aed8fb', '#f1f8ff'], border: '#0b0f26', borderWidth: .4, parent: '#dbe7ff', parentWidth: .5, coast: '#7f97cf', coastWidth: .45, halo: '#0b0f26', haloStrength: 0, haloSize: 12, waterLines: false, around: '#141a38', aroundStrength: 1, relief: 0, reliefLow: '#000000', reliefHigh: '#ffffff', band: '#000000', bandWidth: 0, bandStrength: 0, nameColor: '#ffffff', nameEdge: '#0b0f26', nameFont: 'Inter', nameWeight: 600, ink: '#eaf0ff' },
  zero: '#141b3d',
  ui: ['#10152f', '#f2f5ff', 'Inter,system-ui,sans-serif'], dark: true,
  roads: { inner: ['#ffd166', '#c9a55a', '#8a7a5c'], edge: '#0b0f26', cased: [1, 1, 1], off: 1 },
  picture: { when: { kind: 'places' }, says: 'Tap a state to light it up',
    async open(ctx) {
      const { map: m, tools: T } = ctx, { gl } = m, { eachPart, vao, partOf } = gatlasShared.tools(ctx), cv = gl.canvas; T.prog('spotdim', DIM); T.prog('spotglow', GLOW);
      // the states twice: light for the whole country, fine for close views
      const read = async ppd => { const R = await ctx.run({ plug: 'rings', file: { name: 'us-states', ...m.files['us-states'] }, ppd }); if (!R) return null; return { ids: R.ids.map(String), sets: R.sets.map(t => { const n = t.roof.length / 3, xy = new Float32Array(n * 2), from = new Map(), box = new Map();
        for (let i = 0; i < n; i++) { const x = t.roof[i * 3], y = t.roof[i * 3 + 1], s = t.roof[i * 3 + 2]; xy[i * 2] = x; xy[i * 2 + 1] = y; const r = from.get(s), b = box.get(s); if (r) r[1] = i + 1; else from.set(s, [i, i + 1, 0, 0]); if (!b) box.set(s, [x, y, x, y]); else { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } }
        let was = -1; for (let i = 0; i < t.rix.length; i++) { const s = t.roof[t.rix[i] * 3 + 2], r = from.get(s); if (s !== was) { r[2] = i; was = s; } r[3] = i + 1; }
        const eb = gl.createBuffer(), ev = gl.createVertexArray(); gl.bindBuffer(gl.ARRAY_BUFFER, eb); gl.bufferData(gl.ARRAY_BUFFER, t.edge, gl.STATIC_DRAW);
        return { P: partOf(t.on), xy, rix: t.rix, from, box, fill: vao([[xy, [[0, 2, 8, 0]]]], t.rix), eb, ev }; }).filter(s => s.P) }; };
      const free = D => { if (D) for (const s of D.sets) { s.fill.free(); gl.deleteBuffer(s.eb); gl.deleteVertexArray(s.ev); } };
      let D = await read(40), fine = null, coming = false, dead = false, pick = -1, on = 0, then = 0; if (!D) return {}; const dim = new Float32Array(D.ids.length);
      const inside = (s, i, x, y) => { const b = s.box.get(i), r = s.from.get(i); if (!r || x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false; const p = s.xy, t = s.rix; for (let k = r[2]; k < r[3]; k += 3) { const a = t[k] * 2, c = t[k + 1] * 2, e = t[k + 2] * 2, u = (x - p[c]) * (p[a + 1] - p[c + 1]) - (p[a] - p[c]) * (y - p[c + 1]), v = (x - p[e]) * (p[c + 1] - p[e + 1]) - (p[c] - p[e]) * (y - p[e + 1]), w = (x - p[a]) * (p[e + 1] - p[a + 1]) - (p[e] - p[a]) * (y - p[a + 1]); if (!((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0))) return true; } return false; };
      const stateAt = (px, py) => { const q = cv.getBoundingClientRect(); for (const s of D.sets.slice().reverse()) { if (s.P !== T.parts[0] && s.P.on === false) continue; const v = s.P === T.parts[0] ? T.view : T.own4(s.P, T.view), c = Math.cos(v.a || 0), n = Math.sin(v.a || 0), X = v.x + ((px - q.left) / q.width * 2 - 1) * v.w, Y = v.y + ((py - q.top) / q.height * 2 - 1) * v.h, x = X * c + Y * n, y = Y * c - X * n; for (const i of s.from.keys()) if (inside(s, i, x, y)) return i; } return -1; };
      const light = i => { if (i === pick) return; if (i >= 0) on = 0; pick = i; last = i < 0 ? null : D.ids[i]; then = 0; T.repaint(); };
      // a tap is one finger, short, that did not move
      let down = null, many = 0; const press = e => { many++; down = many === 1 && !(e.button > 0) ? [e.clientX, e.clientY, e.timeStamp] : null; }, lift = e => { many = Math.max(0, many - 1); const d = down; down = null; if (e.type === 'pointerup' && d && Math.hypot(e.clientX - d[0], e.clientY - d[1]) < 7 && e.timeStamp - d[2] < 500) light(stateAt(d[0], d[1])); };
      cv.addEventListener('pointerdown', press); addEventListener('pointerup', lift, true); addEventListener('pointercancel', lift, true);
      const L = { smooth: true, draw() {
        const now = performance.now(), step = then ? Math.min(1, (now - then) / MS) : 0; then = now; let go = false; const to = (v, w) => { if (v === w) return v; const n = v < w ? Math.min(w, v + step) : Math.max(w, v - step); if (n !== w) go = true; return n; };
        for (let i = 0; i < dim.length; i++) dim[i] = to(dim[i], pick >= 0 && i !== pick ? 1 : 0); on = to(on, pick >= 0 ? 1 : 0); if (go) requestAnimationFrame(() => dead || T.repaint()); else then = 0;
        if (!go && pick < 0) return; const [w, h, r] = T.size, k = T.view.k; // k: dots for each map unit
        if (pick >= 0 && k * 1.2 / T.KM > 1 && !fine && !coming) { coming = true; read(400).then(F => { if (dead) free(F); else { fine = F; T.repaint(); } }).catch(() => {}); }
        const G = fine && k * 1.2 / T.KM > 1 ? fine : D; gl.disable(gl.STENCIL_TEST); gl.enable(gl.BLEND);
        eachPart((P, v) => { T.aim(v); for (const s of G.sets) if (s.P === P) {
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); const u = T.use('spotdim'); gl.bindVertexArray(s.fill.v); let a = 0, z = 0, d = -1; const flush = () => { if (z > a && d > 0) { gl.uniform4f(u.col, ...DARK, d * GONE); gl.drawElements(gl.TRIANGLES, z - a, gl.UNSIGNED_INT, a * 4); } };
          for (const [i, q] of s.from) { if (dim[i] !== d || q[2] !== z) { flush(); a = q[2]; d = dim[i]; } z = q[3]; } flush();
          const e = pick >= 0 && s.from.get(pick); if (e) { const g = T.use('spotglow'), wide = 9 * r; gl.uniform2f(g.S, w / 2, h / 2); gl.uniform1f(g.R, wide); gl.uniform1f(g.W, 1.05 * r); gl.uniform1f(g.on, on); gl.uniform3f(g.glow, .42, .6, .95); gl.bindVertexArray(s.ev); gl.bindBuffer(gl.ARRAY_BUFFER, s.eb); for (const [l, o] of [[0, 0], [1, 8]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 16, e[0] * 16 + o); gl.vertexAttribDivisor(l, 1); }
            gl.blendEquation(gl.MAX); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, e[1] - e[0]); gl.blendEquation(gl.FUNC_ADD); } } });
        gl.bindVertexArray(null); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } };
      m.add(L); if (last) light(D.ids.indexOf(last)); window.spotlightPick = id => light(id === null ? -1 : D.ids.indexOf(String(id)));
      return { close() { dead = true; delete window.spotlightPick; cv.removeEventListener('pointerdown', press); removeEventListener('pointerup', lift, true); removeEventListener('pointercancel', lift, true); m.remove(L); free(D); free(fine); D = { sets: [], ids: [] }; } };
    } } });
})();
