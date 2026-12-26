/* Atlas border. A printed atlas: every area has a pale middle and a glowing inner edge in its own color, dotted border lines, shaded mountains and an ivory sea.
   Cues from a National Geographic wall map the owner sent; our own drawing and colors. Copyright (c) 2026 LFC Foundry, MIT. */
(function () {
'use strict';
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), hex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
// the inner edge: the area's own color, stronger and a little darker
const deeper = h => { const c = rgb(h), g = c[0] * .3 + c[1] * .59 + c[2] * .11; return hex(c.map(v => (g + (v - g) * 2.6) * .8)); };
gatlasModule({ api: 1, kind: 'look', id: 'atlas-border', version: '1.1.0', name: 'Atlas border',
  style: { background: '#efe9dc', land: '#f2ecd6', noData: '#d9d4c6', palette: ['#f3eed9', '#ebe2b8', '#dbdfb6', '#c5d8ba', '#b5cfca', '#bfb9d2', '#dcb3a0', '#cf8a6d'], border: '#6b5a48', borderWidth: .3, parent: '#4a3a2c', parentWidth: .8, coast: '#6f8f8c', coastWidth: .6, halo: '#b9cfca', haloStrength: .7, haloSize: 16, waterLines: false, around: '#f4efe3', aroundStrength: .95, relief: 1, reliefLow: '#4a3a28', reliefHigh: '#fffdf4', band: '#a8442e', bandWidth: 0, bandStrength: 0, nameColor: '#1f1a15', nameEdge: '#f7f2e4', nameFont: 'Alegreya', nameWeight: 700, nameSize: 12.5, ink: '#2b231b' },
  zero: '#f4f0e2',
  ui: ['#fbf6ea', '#2b231b', 'Alegreya,Georgia,serif'],
  fonts: [['Alegreya', 'alegreya-500.woff2', 500], ['Alegreya', 'alegreya-700.woff2', 700]],
  picture: { when: { kind: 'places' },
    open(ctx) {
      const m = ctx.map; if (!m.groups) return {}; const before = m.groups(); if (before) return {}; // groups the reader made come first
      const of = (level, cols, i) => { const f = ctx.figures[ctx.figure()], v = f ? f.value(level, cols, i) : NaN; if (v !== v) return -1; let k = 0; while (k < f.breaks.length && v >= f.breaks[k]) k++; return Math.round(k / f.breaks.length * 7); };
      const themes = () => ctx.ramp(8).map(c => ({ border: 'solid', soft: 1, wide: 13, line: deeper(c), lined: .85, dots: '#3a2c20', dotted: .8 }));
      m.groups({ of, themes: themes() });
      return { restyle() { const g = m.groups(); if (g && g.of === of) themes().forEach((t, i) => m.theme(i, t)); }, close() { const g = m.groups(); if (g && g.of === of) m.groups(null); } };
    } } });
})();
