/* Street Classic. The colors people know from a street map, with highways on.
   Copyright (c) 2026 LFC Foundry, MIT. */
gatlasModule({ api: 1, kind: 'look', id: 'street-classic', version: '1.0.0', name: 'Street Classic',
  style: { background: '#a3ccff', land: '#f5f3ee', noData: '#e8e8e8', palette: ['#cbe6a3', '#ddeebd', '#eef2da', '#f7f3e8', '#f3e9d2', '#ecd9b4', '#e2c08d', '#cf9b63'], border: '#ffffff', borderWidth: 0.3, parent: '#a0a3a8', parentWidth: 0.9, coast: '#8fb8e8', coastWidth: 0.5, halo: '#a3ccff', haloStrength: 0, haloSize: 12, waterLines: false, around: '#eeece6', aroundStrength: 1, relief: 0.4, reliefLow: '#5b7a4a', reliefHigh: '#ffffff', band: '#ffffff', bandWidth: 0, bandStrength: 0, nameColor: '#3c4043', nameEdge: '#ffffff', nameFont: 'Inter', nameWeight: 600, ink: '#3c4043' },
  ui: ['#ffffff', '#3c4043', 'Inter,system-ui,sans-serif'],
  roads: { inner: ['#ffce4a', '#ffe08a', '#ffffff'], edge: '#d99a1c', cased: [1, 1, 1] } });
