/* Height of the land, in height colors or as shadows only. */
/* Copyright (c) 2026 LFC Foundry, MIT. */
(function () {
'use strict';
const H = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp isampler2D;';
const PLACE = 'uniform vec4 M;uniform vec2 A;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}';
const RELIEF = [H + PLACE + 'layout(location=0)in vec2 p;layout(location=1)in vec2 t;out vec2 u;void main(){u=t;gl_Position=vec4(at(p),0.,1.);}',
  H + 'in vec2 u;uniform isampler2D E;uniform float al,colors,boost,cell;out vec4 o;float h(vec2 p){ivec2 s=textureSize(E,0);p=clamp(p,vec2(0),vec2(s)-1.001);ivec2 i=ivec2(p);vec2 f=p-vec2(i);float a=float(texelFetch(E,i,0).r),b=float(texelFetch(E,i+ivec2(1,0),0).r),c=float(texelFetch(E,i+ivec2(0,1),0).r),d=float(texelFetch(E,i+ivec2(1),0).r);if(min(min(a,b),min(c,d))<-30000.)return -32768.;return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}' +
    'vec3 tint(float m){vec3 k[5]=vec3[](vec3(.55,.70,.50),vec3(.78,.80,.55),vec3(.82,.68,.45),vec3(.60,.47,.38),vec3(.97,.97,.97));float x=clamp(sqrt(max(m,0.)/4000.)*4.,0.,3.999);int i=int(x);return mix(k[i],k[i+1],x-float(i));}' +
    'void main(){float m=h(u);if(m<-30000.)discard;float dx=(h(u+vec2(1,0))-h(u-vec2(1,0)))/(2.*cell),dy=(h(u+vec2(0,1))-h(u-vec2(0,1)))/(2.*cell);vec3 n=normalize(vec3(-dx*boost,-dy*boost,1.));float l=dot(n,normalize(vec3(-.55,.6,.6)));float s=l-.51;vec3 c=colors>.5?tint(m)*(1.+s*.9):(s>0.?vec3(1.):vec3(.05,.08,.12));float a=colors>.5?al:al*min(abs(s)*1.6,1.);o=vec4(clamp(c,0.,1.)*a,a);}'];
gatlasModule({ api: 1, kind: 'layer', id: 'relief', version: '1.0.3', name: 'Elevation',
  needs: ['common', 'geo-grid'], data: { elevation: 'us-elevation-2m.lfcp', older: 'us-elevation.lfcp' }, credit: 'Elevation: U.S. Geological Survey',
  start: { colors: true, strength: .75 },
  options: () => [['colors', 'Style', [[true, 'Height colors'], [false, 'Shadows only']]], ['strength', 'Strength', [[.45, 'Light'], [.75, 'Medium'], [1, 'Solid']]]],
  async open(ctx) {
    const { rgb, KEPT } = gatlasShared, { m, gl, T, F, eachPart, kept, partOf, county, figure, bmp, vao, over, spots, lonlat, micro, holds, grown, sides, fail, draped, step2, perDegree, short, el, strip, keyBox } = gatlasShared.tools(ctx);
    T.prog('relief', RELIEF); T.prog('kept', KEPT); const s = ctx.options || {}, E = await Geo.openGrid(ctx.data.elevation).catch(() => Geo.openGrid(ctx.data.older)) /* heights at most 2 m off; the older file where the new one isn't there yet */, S = await spots();
    const st = { colors: true, strength: .75, boost: 12, ...s };
    const D = draped(E, S, { picture: v => bmp(v.cells, v.width, v.height, gl.R16I, gl.RED_INTEGER, gl.SHORT, gl.NEAREST), fine: v => step2(perDegree(v) * T.size[2] / 1.6, 8, 256) });
    const still = kept({ grow: 1.6, res: .45, zoom: [.55, 1.8] }), paint = view => { over(); eachPart((P, v) => { const t = D.get(P); if (!t) return; T.aim(v); const u = T.use('relief'); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(u.E, 0); gl.uniform1f(u.al, st.strength); gl.uniform1f(u.colors, st.colors ? 1 : 0); gl.uniform1f(u.boost, st.boost); gl.uniform1f(u.cell, t.cell); gl.bindVertexArray(t.a.v); gl.drawElements(gl.TRIANGLES, t.n, gl.UNSIGNED_INT, 0); }, view); gl.bindVertexArray(null); };
    const L = { instead: st.colors, smooth: true, st, draw() { D.follow(T.view, still.moved()); const more = still.draw([D.stamp, st.colors, st.strength, st.boost].join(), paint); return more || D.busy; }, close() { still.free(); D.close(); } };
    // height colors stand in for the page's key; shadows only leave it in place
    const key = () => st.colors ? el('small', 'Elevation: U.S. Geological Survey') : null;
    m.add(L); ctx.key(key());
    return { set(q) { Object.assign(st, q); L.instead = st.colors; ctx.key(key()); T.again(); }, restyle() {}, close() { m.remove(L); ctx.key(null); } };
  } });
})();
