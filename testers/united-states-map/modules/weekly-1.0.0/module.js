/* A weekly magazine's data map: sea-glass greens on white, white county lines, thin black state lines, condensed lettering.
   Studied from The Economist's public map style guide (2017); greens close to theirs, free lettering, none of their marks. Copyright (c) 2026 LFC Foundry, MIT. */
gatlasModule({ api: 1, kind: 'look', id: 'weekly', version: '1.0.0', name: 'Weekly',
  style: { background: '#ffffff', land: '#e2e4d8', noData: '#d6d9c9', palette: ['#dcefea', '#b6dedb', '#8bcac8', '#63b6b6', '#3ea4a8', '#1f9299', '#207780', '#1d525c'], border: '#ffffff', borderWidth: .4, parent: '#1c1f1e', parentWidth: .65, coast: '#7f9b9c', coastWidth: .4, halo: '#ffffff', haloStrength: 0, haloSize: 12, waterLines: false, around: '#d6d9c9', aroundStrength: 0, relief: 0, reliefLow: '#000000', reliefHigh: '#ffffff', band: '#000000', bandWidth: 0, bandStrength: 0, nameColor: '#23282a', nameEdge: '#ffffff', nameFont: 'Fira Condensed', nameWeight: 600, nameSize: 12, ink: '#23282a' },
  zero: '#eef0e6',
  ui: ['#ffffff', '#23282a', '"Fira Condensed",system-ui,sans-serif'],
  fonts: [['Fira Condensed', 'fira-500.woff2', 500], ['Fira Condensed', 'fira-600.woff2', 600]],
  roads: { inner: ['#5d7480', '#8da0a9', '#b3c0c5'], edge: '#ffffff', cased: [1, 1, 1], off: 1 } });
