/* Counties raised as blocks: height and color from two figures. */
/* Copyright (c) 2026 LFC Foundry, MIT. */
(function () {
'use strict';
const H = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp isampler2D;';
const PLACE = 'uniform vec4 M;uniform vec2 A;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}';
// raised areas: seen from the south, so a height only moves a point up the screen
const RAISE = [H + PLACE + 'layout(location=0)in vec2 p;layout(location=1)in float top;layout(location=2)in float who;layout(location=3)in float shade;uniform sampler2D V;uniform float lift;out vec4 c;void main(){int i=int(who);vec4 s=texelFetch(V,ivec2(i&1023,i>>10),0);float h=top*s.a*lift;vec2 g=at(p);gl_Position=vec4(g.x,g.y+h,clamp((g.y-h)*.3,-.99,.99),1.);c=vec4(s.rgb*shade,1.);}',
  H + 'in vec4 c;out vec4 o;void main(){o=c;}'];
gatlasModule({ api: 1, kind: 'layer', id: 'raise', version: '1.0.1', name: '3D',
  needs: ['common'], get jobs() { return gatlasShared.ringsJob; },
  start: { height: 'people', color: 'people', tall: 1 },
  options: figures => [['height', 'Height', figures], ['color', 'Color', figures], ['tall', 'Tallness', [[.5, 'Low'], [1, 'Medium'], [2, 'High']]]],
  async open(ctx) {
    const { rgb, KEPT } = gatlasShared, { m, gl, T, F, eachPart, kept, partOf, county, figure, bmp, vao, over, spots, lonlat, micro, holds, grown, sides, fail, draped, step2, perDegree, short, el, strip, keyBox } = gatlasShared.tools(ctx);
    T.prog('raise', RAISE); T.prog('kept', KEPT); const s = ctx.options || {};
    const R = await ctx.run({ plug: 'rings', file: { name: 'us-counties', ...m.files['us-counties'] }, ppd: 16 }, () => 2, () => false), by = await county();
    const draws = R.sets.map(t => ({ P: partOf(t.on), roof: vao([[t.roof, [[0, 2, 12, 0], [2, 1, 12, 8]]]], t.rix), n: t.rix.length, wall: vao([[t.wall, [[0, 2, 20, 0], [1, 1, 20, 8], [2, 1, 20, 12], [3, 1, 20, 16]]]]), w: t.wall.length / 5 })).filter(t => t.P);
    const rows = Math.ceil(R.ids.length / 1024), px = new Uint8Array(1024 * rows * 4); let tex = null, st = { height: 'people', color: 'people', tall: 1 };
    let ver = 0; const paint = q => { ver++; Object.assign(st, q); const hv = [], cv = []; R.ids.forEach((id, i) => { const c = by.get(String(id)); hv[i] = c ? figure(st.height, c.d, c.i) : NaN; cv[i] = c ? figure(st.color, c.d, c.i) : NaN; });
      let top = 0; for (const x of hv) if (x > top) top = x; const br = F[st.color].breaks, ramp = ctx.ramp(br.length + 1); R.ids.forEach((id, i) => { let k = 0; while (k < br.length && cv[i] >= br[k]) k++; const c = rgb(cv[i] === cv[i] ? ramp[Math.min(k, ramp.length - 1)] : '#bbbbbb'); px.set([c[0] * 255, c[1] * 255, c[2] * 255, hv[i] > 0 ? 3 + 252 * Math.pow(hv[i] / top, .35) : 0], i * 4); });
      if (tex) gl.deleteTexture(tex); tex = bmp(px, 1024, rows, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST); ctx.key(key()); T.repaint(); };
    const key = () => { const o = keyBox(), f = F[st.color], br = f.breaks, ramp = ctx.ramp(br.length + 1), say = x => f.short(x); o.line(el('span', 'Taller = more: ' + short(st.height))); o.line(el('span', 'Color: ' + short(st.color) + ',  ' + say(br[0]) + ' or less'), strip(ramp), el('span', say(br[br.length - 1]) + ' or more')); return o; };
    paint(s);
    // while the map moves the blocks are kept as a picture; a block's height is a share of the screen, so it is smaller in the bigger picture
    const still = kept({ depth: true, clip: false, res: .7 }), blocks = (view, grow) => { const u = T.use('raise'); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.V, 0); gl.uniform1f(u.lift, .24 * st.tall); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
        eachPart((P, v) => { T.aim(v); const u = T.use('raise'); gl.uniform1f(u.lift, .24 * st.tall / grow); for (const t of draws) if (t.P === P) { gl.bindVertexArray(t.wall.v); gl.drawArrays(gl.TRIANGLES, 0, t.w); gl.bindVertexArray(t.roof.v); gl.vertexAttrib1f(1, 1); gl.vertexAttrib1f(3, 1); gl.drawElements(gl.TRIANGLES, t.n, gl.UNSIGNED_INT, 0); } }, view);
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.bindVertexArray(null); };
    const L = { instead: true, smooth: true, set: paint, st, draw() { return still.draw([ver, st.tall].join(), blocks); },
      close() { still.free(); draws.forEach(t => { t.roof.free(); t.wall.free(); }); gl.deleteTexture(tex); } };
    m.add(L);
    return { set: paint, restyle() { paint({}); }, close() { m.remove(L); ctx.key(null); } };
  } });
})();
