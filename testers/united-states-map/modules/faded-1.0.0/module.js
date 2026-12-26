/* Faded. Places fade where few people live, so big empty land does not shout.
   Copyright (c) 2026 LFC Foundry, MIT. */
gatlasModule({ api: 1, kind: 'look', id: 'faded', version: '1.0.0', name: 'Faded',
  style: { fade: 1, background: '#dbe3e7', land: '#f7f6f2', noData: '#f7f6f2', palette: ['#3b3f8f', '#4d6fb3', '#6aa3c0', '#a9ccb8', '#f1dc8f', '#f0ae5c', '#df7443', '#b83a3a'], border: '#ffffff', borderWidth: 0.15, parent: '#8d959b', parentWidth: 0.7, coast: '#8b98a0', coastWidth: 0.5, halo: '#dbe3e7', haloStrength: 0, haloSize: 12, waterLines: false, around: '#eceeec', aroundStrength: 1, relief: 0, reliefLow: '#000000', reliefHigh: '#ffffff', band: '#ffffff', bandWidth: 0, bandStrength: 0, nameColor: '#22303a', nameEdge: '#ffffff', nameFont: 'Inter', nameWeight: 600, ink: '#22303a' },
  ui: ['#ffffff', '#22303a', 'Inter,system-ui,sans-serif'],
  says: (f, kind) => f === 'people' && kind === 'places' ? 'The fainter the color, the fewer people live there' : '' });
